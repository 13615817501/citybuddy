"""理由生成：LLM 写理由，服务端做事实校验与泄露防护。

产品硬要求（PRD「幻觉防护」）：匹配理由里的数值必须能在候选数据里找到，
否则回退规则文案。理由里也不许出现用户没提供的信息（没提预算就别报价）。
"""

from __future__ import annotations

import json
from typing import Any

from app.core.config import Settings, get_settings
from app.core.errors import AIUnavailableError, UpstreamError
from app.core.llm import LLMClient
from app.core.logging import get_logger
from app.core.parsing import (
    extract_numeric_claims,
    find_distance_tokens,
    find_price_tokens,
    mentions_budget,
    mentions_distance,
)
from app.core.prompts import load_prompt, prompt_version
from app.schemas.reason import (
    ActivityReason,
    ReasonCandidate,
    ReasonRequest,
    ReasonResponse,
)

logger = get_logger(__name__)

REASON_PROMPT_NAME = "generate-reason"

#: 理由长度上限（中文字符）。
MAX_REASON_CHARS = 40

#: 理由生成的函数名 —— 与 prompt 文件里写的「调用 `match_reasons` 工具」一致。
REASON_TOOL_NAME = "match_reasons"

#: OpenAI 兼容的 function calling 定义（形状说明见 intent.py 的同名常量）。
REASON_TOOL: dict[str, Any] = {
    "type": "function",
    "function": {
        "name": REASON_TOOL_NAME,
        "description": "为候选活动生成人类可读的匹配理由。",
        "parameters": {
            "type": "object",
            "properties": {
                "reasons": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "activity_id": {"type": "string"},
                            "reason": {"type": "string"},
                        },
                        "required": ["activity_id", "reason"],
                    },
                }
            },
            "required": ["reasons"],
        },
    },
}


def _allowed_numbers(candidate: ReasonCandidate) -> set[float]:
    """候选数据里「数得出来」的所有数值。

    包含：费用（换算成元）、距离、报名人数、信用分，以及标题/标签里出现的数字
    —— 理由复述标题里的「三十人局」不算编造。
    """
    allowed: set[float] = {float(candidate.enrolled_count), float(candidate.host_credit_score)}
    if candidate.fee_cents is not None:
        allowed.add(candidate.fee_cents / 100)
    if candidate.distance_m is not None:
        allowed.add(float(candidate.distance_m))
        allowed.add(round(candidate.distance_m / 1000, 2))
    for text in (candidate.title, *candidate.tags):
        allowed.update(extract_numeric_claims(text))
    return allowed


def _truncate(text: str, limit: int = MAX_REASON_CHARS) -> str:
    """截断到上限，但不把数字劈成两半（劈开会变成另一个数）。"""
    if len(text) <= limit:
        return text
    cut = limit
    while cut > 0 and text[cut - 1].isdigit() and text[cut].isdigit():
        cut -= 1
    return text[:cut]


def _mentions_price(text: str) -> bool:
    return bool(find_price_tokens(text)) or any(word in text for word in ("免费", "收费", "价格"))


def _mentions_distance_info(text: str) -> bool:
    return bool(find_distance_tokens(text)) or "距离" in text


class ReasonService:
    """匹配理由生成服务。"""

    def __init__(
        self,
        llm: LLMClient | None = None,
        settings: Settings | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._llm = llm or LLMClient(self._settings)

    async def generate(self, req: ReasonRequest) -> ReasonResponse:
        """生成理由。模型不可用时全部走规则文案。"""
        try:
            raw = await self._generate_with_llm(req)
        except (UpstreamError, AIUnavailableError) as exc:
            logger.warning("ai.reason.degraded", error=str(exc))
            raw = {}

        reasons: list[ActivityReason] = []
        degraded = False
        for candidate in req.candidates:
            text = raw.get(candidate.activity_id)
            checked = self._check_reason(text, candidate, req.query)
            if checked is None:
                # 模型没给、给了不合格的、或压根不可用 → 规则文案
                degraded = True
                checked = self._rule_reason(candidate, req.query)
            reasons.append(ActivityReason(activity_id=candidate.activity_id, reason=checked))

        logger.info(
            "ai.reason.generated",
            candidates=len(req.candidates),
            degraded=degraded,
            prompt_version=prompt_version(REASON_PROMPT_NAME),
        )
        return ReasonResponse(
            reasons=reasons,
            summary=self._summary(len(reasons)),
            degraded=degraded,
        )

    # ------------------------------------------------------------------ LLM

    async def _generate_with_llm(self, req: ReasonRequest) -> dict[str, str]:
        system = load_prompt(REASON_PROMPT_NAME)
        user_content = json.dumps(
            {
                "query": req.query,
                "candidates": [c.model_dump() for c in req.candidates],
            },
            ensure_ascii=False,
        )
        response = await self._llm.create_message(
            system=system,
            user_content=user_content,
            tools=[REASON_TOOL],
        )
        payload = self._llm.extract_tool_input(response, REASON_TOOL_NAME)
        return self._collect(payload, {c.activity_id for c in req.candidates})

    @staticmethod
    def _collect(payload: dict[str, Any], valid_ids: set[str]) -> dict[str, str]:
        """收集模型给出的理由；候选外的 activity_id 直接丢弃并记 warning。"""
        items = payload.get("reasons")
        if not isinstance(items, list):
            raise UpstreamError("模型未返回 reasons 数组")
        collected: dict[str, str] = {}
        for item in items:
            if not isinstance(item, dict):
                continue
            activity_id = item.get("activity_id")
            reason = item.get("reason")
            if not isinstance(activity_id, str) or not isinstance(reason, str):
                continue
            if activity_id not in valid_ids:
                logger.warning("ai.reason.unknown_candidate", activity_id=activity_id)
                continue
            collected[activity_id] = reason
        return collected

    # -------------------------------------------------------------- 事实校验

    def _check_reason(
        self,
        text: str | None,
        candidate: ReasonCandidate,
        query: str,
    ) -> str | None:
        """校验模型给出的理由；不合格返回 None（调用方回退规则文案）。"""
        if text is None:
            return None
        trimmed = text.strip()
        if not trimmed:
            return None

        trimmed = _truncate(trimmed)

        # 1) 数值必须能在候选数据里找到
        allowed = _allowed_numbers(candidate)
        for claim in extract_numeric_claims(trimmed):
            if not any(abs(claim - value) < 0.01 for value in allowed):
                logger.warning(
                    "ai.reason.fabricated_number",
                    activity_id=candidate.activity_id,
                    claim=claim,
                )
                return None

        # 2) 不得泄露用户未提供的信息
        if not mentions_budget(query) and _mentions_price(trimmed):
            logger.warning("ai.reason.price_leak", activity_id=candidate.activity_id)
            return None
        if not mentions_distance(query) and _mentions_distance_info(trimmed):
            logger.warning("ai.reason.distance_leak", activity_id=candidate.activity_id)
            return None

        return trimmed

    def _rule_reason(self, candidate: ReasonCandidate, query: str) -> str:
        """规则文案：直接用候选数据拼，不经 LLM。

        同样遵守「不泄露用户未提供的信息」：用户没提预算就不写价格，
        没提距离就不写距离。
        """
        parts: list[str] = []
        if candidate.district:
            parts.append(f"{candidate.district}的{candidate.title}")
        else:
            parts.append(candidate.title)
        if mentions_budget(query) and candidate.fee_cents is not None:
            parts.append(f"{candidate.fee_cents / 100:g}元")
        if mentions_distance(query) and candidate.distance_m is not None:
            parts.append(f"距你{candidate.distance_m}米")
        return _truncate("，".join(parts))

    @staticmethod
    def _summary(count: int) -> str:
        return f"为你找到 {count} 个匹配的活动"
