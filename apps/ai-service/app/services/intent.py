"""意图提取：LLM（tool use 约束输出）为主，规则降级兜底。

两条路径产出**同一个** `Intent` 形状 —— 线上跑 LLM 版，评测跑规则版，
形状不一致就没法做对比（见 openspec/changes/0003）。

刻意不做的事：把「周末」「国庆」这类相对日期换算成硬时间区间。
那需要日历推理，规则做不可靠，且会让结果随运行日期漂移。
"""

from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ValidationError

from app.core.config import Settings, get_settings
from app.core.errors import AIUnavailableError, UpstreamError
from app.core.llm import LLMClient
from app.core.logging import get_logger
from app.core.parsing import extract_budget_cents
from app.core.prompts import load_prompt, prompt_version
from app.schemas.intent import IntentRequest, IntentResponse, IntentResult

logger = get_logger(__name__)

INTENT_PROMPT_NAME = "extract-intent"

#: 类别白名单缺省值（产品定义的 7 类）。
DEFAULT_CATEGORIES: tuple[str, ...] = (
    "sports",
    "food",
    "outdoor",
    "culture",
    "boardgame",
    "study",
    "other",
)

#: 类别关键词表 —— 规则版的知识库。
#:
#: 刻意与 apps/api 的 `retrieval/intent.ts` 逐条对齐：评测器跑规则版、线上跑 LLM 版，
#: 两边关键词表不一致，对比表就失去意义（测的不是同一条链路）。
CATEGORY_KEYWORDS: dict[str, tuple[str, ...]] = {
    "sports": ("羽毛球", "羽球", "篮球", "飞盘", "骑行", "单车", "夜跑", "跑步", "晨跑"),
    "culture": ("看展", "展览", "美术馆"),
    "outdoor": ("露营", "徒步", "爬山", "citywalk", "散步", "漫游", "老建筑"),
    "food": ("手冲", "咖啡", "火锅", "烧烤", "探店", "小酒馆", "饭局", "聚餐", "一起吃", "吃饭"),
    "boardgame": ("剧本杀", "桌游"),
    "study": ("自习", "考研", "学习"),
}

#: 「晚上」类词 —— earliest_at = 当天 18:00。
EVENING_MARKERS = ("晚上", "夜里", "傍晚", "下班后", "晚点")
#: 「白天」类词 —— latest_at = 当天 18:00。
DAYTIME_MARKERS = ("白天", "下午", "上午", "中午")
#: 相对日期词 —— **不能**换算成硬时间区间。
RELATIVE_DATE_MARKERS = (
    "周末",
    "周天",
    "周六",
    "周五",
    "周四",
    "周三",
    "周二",
    "周一",
    "国庆",
    "元旦",
    "春节",
    "五一",
    "十一",
    "下周",
    "下个月",
    "节假日",
    "假期",
)

INTENT_TOOL: dict[str, Any] = {
    "name": "extract_intent",
    "description": "输出用户找局意图的结构化字段：类别、区域、预算上限、时间窗。",
    "input_schema": {
        "type": "object",
        "properties": {
            "categories": {
                "type": "array",
                "items": {"type": "string"},
                "description": "活动类别，AND 语义；只能取 known_categories 里的值。",
            },
            "district": {
                "type": ["string", "null"],
                "description": "区域；只能取 known_districts 里的值，识别不到填 null。",
            },
            "budget_cents": {
                "type": ["integer", "null"],
                "description": "预算上限（分）；没有硬数字填 null。",
            },
            "earliest_at": {
                "type": ["string", "null"],
                "description": "最早开始时间（ISO8601）；无信息填 null。",
            },
            "latest_at": {
                "type": ["string", "null"],
                "description": "最晚开始时间（ISO8601）；无信息填 null。",
            },
        },
        "required": ["categories"],
    },
}


class IntentToolOutput(BaseModel):
    """LLM tool use 的结构化输出。字段类型不对就是非法结构 —— 降级，不接受。"""

    categories: list[str]
    district: str | None = None
    budget_cents: int | None = None
    earliest_at: str | None = None
    latest_at: str | None = None


class InvalidIntentOutput(ValueError):
    """模型返回的结构不符合约定。"""


def local_now() -> datetime:
    """当前本地时间（带时区）。"""
    return datetime.now().astimezone()


def at_local_hour(hour: int, now: datetime | None = None) -> str:
    """当天该小时的 ISO8601 字符串。"""
    moment = (now or local_now()).replace(hour=hour, minute=0, second=0, microsecond=0)
    return moment.isoformat()


def has_evening_marker(query: str) -> bool:
    return any(marker in query for marker in EVENING_MARKERS)


def has_daytime_marker(query: str) -> bool:
    return any(marker in query for marker in DAYTIME_MARKERS)


def has_relative_date(query: str) -> bool:
    return any(marker in query for marker in RELATIVE_DATE_MARKERS)


def _parse_iso(value: str) -> datetime | None:
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def _is_today(value: str, now: datetime) -> bool:
    parsed = _parse_iso(value)
    if parsed is None:
        return False
    local = parsed.astimezone(now.tzinfo) if parsed.tzinfo else parsed
    return local.date() == now.date()


class IntentService:
    """意图提取服务。"""

    def __init__(
        self,
        llm: LLMClient | None = None,
        settings: Settings | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._llm = llm or LLMClient(self._settings)

    async def extract(self, req: IntentRequest) -> IntentResponse:
        """提取意图。模型不可用或输出非法结构时降级到规则。"""
        try:
            result = await self._extract_with_llm(req)
            return IntentResponse(intent=result, source="llm", degraded=False)
        except (UpstreamError, AIUnavailableError, InvalidIntentOutput) as exc:
            logger.warning("ai.intent.degraded", error=str(exc))
            return IntentResponse(
                intent=self._extract_with_rules(req),
                source="rules",
                degraded=True,
            )

    # ------------------------------------------------------------------ LLM

    async def _extract_with_llm(self, req: IntentRequest) -> IntentResult:
        now = local_now()
        system = load_prompt(INTENT_PROMPT_NAME)
        user_content = json.dumps(
            {
                "query": req.query,
                "known_categories": self._known_categories(req),
                "known_districts": list(req.known_districts),
                "now": now.isoformat(),
            },
            ensure_ascii=False,
        )
        response = await self._llm.create_message(
            system=system,
            user_content=user_content,
            tools=[INTENT_TOOL],
        )
        payload = self._llm.extract_tool_input(response, INTENT_TOOL["name"])
        output = self._parse_tool_output(payload)
        return self._sanitize(output, req, now=now)

    @staticmethod
    def _parse_tool_output(payload: dict[str, Any]) -> IntentToolOutput:
        """解析 tool use 输出；结构非法就抛错（上层降级）。"""
        try:
            return IntentToolOutput.model_validate(payload)
        except ValidationError as exc:
            raise InvalidIntentOutput(f"模型返回的意图结构非法: {exc}") from exc

    # -------------------------------------------------------------- 规则降级

    def _extract_with_rules(self, req: IntentRequest) -> IntentResult:
        """规则降级路径：关键词映射 + 数字解析。"""
        categories = self._rule_categories(req)
        district = self._rule_district(req)
        budget_cents = extract_budget_cents(req.query)
        earliest_at, latest_at = self._resolve_times(req.query, None, None, now=local_now())
        logger.info(
            "ai.intent.rules",
            categories=categories,
            district=district,
            budget_cents=budget_cents,
        )
        return IntentResult(
            categories=categories,
            district=district,
            budget_cents=budget_cents,
            earliest_at=earliest_at,
            latest_at=latest_at,
        )

    def _rule_categories(self, req: IntentRequest) -> list[str]:
        query = req.query.lower()
        known = self._known_categories(req)
        matched: list[str] = []
        for category in known:
            keywords = CATEGORY_KEYWORDS.get(category, ())
            if any(keyword.lower() in query for keyword in keywords):
                matched.append(category)
        return matched

    @staticmethod
    def _rule_district(req: IntentRequest) -> str | None:
        """区域名直接包含匹配（白名单内才算）。"""
        best: tuple[int, str] | None = None
        for district in req.known_districts:
            index = req.query.find(district)
            if index < 0:
                continue
            if best is None or index < best[0]:
                best = (index, district)
        return best[1] if best else None

    # -------------------------------------------------------------- 清洗/仲裁

    @staticmethod
    def _known_categories(req: IntentRequest) -> list[str]:
        """类别白名单；调用方没给就用产品默认的 7 类。"""
        return list(req.known_categories) if req.known_categories else list(DEFAULT_CATEGORIES)

    def _sanitize(
        self,
        output: IntentToolOutput,
        req: IntentRequest,
        now: datetime,
    ) -> IntentResult:
        """把模型输出落到可用的取值上。

        - 类别：白名单外的丢掉；
        - 区域：白名单外的置 null；
        - 预算：优先取模型值，但必须是「原文里数得出来的数」，否则用规则解析值；
        - 时间：见 `_resolve_times`。
        """
        known = self._known_categories(req)
        categories: list[str] = []
        for category in output.categories:
            if category not in known:
                logger.warning("ai.intent.unknown_category", category=category)
                continue
            if category not in categories:
                categories.append(category)

        district = output.district
        if district is not None and district not in req.known_districts:
            logger.warning("ai.intent.unknown_district", district=district)
            district = None

        budget_cents = self._resolve_budget(output.budget_cents, req.query)

        earliest_at, latest_at = self._resolve_times(
            req.query,
            output.earliest_at,
            output.latest_at,
            now=now,
        )

        logger.info(
            "ai.intent.extracted",
            categories=categories,
            district=district,
            budget_cents=budget_cents,
            prompt_version=prompt_version(INTENT_PROMPT_NAME),
        )
        return IntentResult(
            categories=categories,
            district=district,
            budget_cents=budget_cents,
            earliest_at=earliest_at,
            latest_at=latest_at,
        )

    @staticmethod
    def _resolve_budget(llm_budget: int | None, query: str) -> int | None:
        """预算仲裁。

        规则解析出的值是「原文里数得出来的数」，可信度更高，优先用它；
        模型只在规则完全没抓到数字、而原文确实有硬数字时补位。
        """
        parsed = extract_budget_cents(query)
        if parsed is not None:
            return parsed
        if llm_budget is not None and llm_budget > 0 and re.search(r"\d", query):
            return llm_budget
        return None

    @staticmethod
    def _resolve_times(
        query: str,
        llm_earliest: str | None,
        llm_latest: str | None,
        now: datetime,
    ) -> tuple[str | None, str | None]:
        """时间窗仲裁。

        规则：
        1. 相对日期（周末/国庆…）**不产出**硬时间区间 —— 哪怕模型给了也丢掉；
        2. 模型给的时间必须是「当天」，否则丢掉（防止模型自行推算日历）；
        3. 「晚上」→ 当天 18:00；「白天」→ 当天 18:00。
        """
        if has_relative_date(query):
            llm_earliest = None
            llm_latest = None

        earliest = llm_earliest if llm_earliest and _is_today(llm_earliest, now) else None
        latest = llm_latest if llm_latest and _is_today(llm_latest, now) else None

        if earliest is None and has_evening_marker(query):
            earliest = at_local_hour(18, now)
        if latest is None and has_daytime_marker(query):
            latest = at_local_hour(18, now)
        return earliest, latest
