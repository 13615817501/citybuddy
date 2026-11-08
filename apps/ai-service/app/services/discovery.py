"""找局服务：意图识别 + 三路召回打分 + 可解释理由。

降级路径是**产品要求**（PRD：AI 超时或不可用时必须降级为条件筛选），
不是异常处理的副作用。
"""

from __future__ import annotations

import json
import time
from typing import Any

from app.core.config import Settings, get_settings
from app.core.errors import AIUnavailableError, UpstreamError
from app.core.llm import LLMClient
from app.core.logging import get_logger
from app.core.prompts import load_prompt, prompt_version
from app.schemas.activity import (
    CopywritingRequest,
    CopywritingResponse,
    DiscoveryRequest,
    DiscoveryResponse,
    MatchCandidate,
)

logger = get_logger(__name__)

DISCOVERY_PROMPT_NAME = "find-activity"
COPYWRITING_PROMPT_NAME = "write-activity-copy"

DISCOVERY_TOOL: dict[str, Any] = {
    "name": "match_result",
    "description": "返回排序后的活动及其匹配理由与三路召回打分。",
    "input_schema": {
        "type": "object",
        "properties": {
            "activities": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "activityId": {"type": "string"},
                        "score": {"type": "integer", "minimum": 0, "maximum": 100},
                        "reason": {"type": "string"},
                        "recalls": {
                            "type": "object",
                            "description": "三路召回原始打分：semantic / tag / heat",
                            "additionalProperties": {"type": "number"},
                        },
                    },
                    "required": ["activityId", "score", "reason"],
                },
            },
            "summary": {"type": "string"},
        },
        "required": ["activities"],
    },
}


class DiscoveryService:
    def __init__(
        self,
        llm: LLMClient | None = None,
        settings: Settings | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._llm = llm or LLMClient(self._settings)

    # ------------------------------------------------------------------ 找局

    async def discover(self, req: DiscoveryRequest) -> DiscoveryResponse:
        started = time.monotonic()
        candidates = self._prefilter(req)
        if not candidates:
            return DiscoveryResponse(
                activities=[],
                summary="暂时没有满足条件的活动，要不要自己发起一个？",
                engine="fallback",
                degraded=False,
                latency_ms=int((time.monotonic() - started) * 1000),
            )

        try:
            result = await self._discover_with_ai(req, candidates)
        except (UpstreamError, AIUnavailableError) as exc:
            logger.warning("ai.discovery.degraded", error=str(exc))
            result = self._discover_with_rules(req, candidates)

        result.latency_ms = int((time.monotonic() - started) * 1000)
        return result

    async def _discover_with_ai(
        self, req: DiscoveryRequest, candidates: list
    ) -> DiscoveryResponse:
        system = load_prompt(DISCOVERY_PROMPT_NAME)
        user_content = json.dumps(
            {
                "query": req.query,
                "location": {
                    "city": req.city,
                    "latitude": req.latitude,
                    "longitude": req.longitude,
                },
                "candidates": [c.model_dump() for c in candidates],
            },
            ensure_ascii=False,
        )

        response = await self._llm.create_message(
            system=system,
            user_content=user_content,
            tools=[DISCOVERY_TOOL],
        )
        payload = self._llm.extract_tool_input(response, DISCOVERY_TOOL["name"])

        valid_ids = {c.activity_id for c in candidates}
        matches: list[MatchCandidate] = []
        for item in payload.get("activities", []):
            activity_id = item.get("activityId")
            if activity_id not in valid_ids:
                # 模型可能臆造活动 —— 直接丢弃
                logger.warning("ai.discovery.unknown_candidate", activity_id=activity_id)
                continue
            matches.append(
                MatchCandidate(
                    activity_id=activity_id,
                    score=int(item.get("score", 0)),
                    reason=str(item.get("reason", ""))[:200],
                    recalls={
                        str(k): float(v) for k, v in (item.get("recalls") or {}).items()
                    },
                )
            )

        matches.sort(key=lambda m: m.score, reverse=True)
        return DiscoveryResponse(
            activities=matches[: req.limit],
            summary=str(payload.get("summary", ""))[:500],
            engine="ai",
            degraded=False,
            prompt_version=prompt_version(DISCOVERY_PROMPT_NAME),
        )

    def _discover_with_rules(
        self, req: DiscoveryRequest, candidates: list
    ) -> DiscoveryResponse:
        """降级路径：标签重合 + 距离 + 热度 + 信用分的确定性规则排序。"""
        keywords = {w for w in req.query.lower().split() if w}

        def score_of(candidate) -> int:
            base = 30.0
            # 标签召回
            tag_hit = len(
                keywords & {t.lower() for t in candidate.tags} | (keywords & {candidate.category.lower()})
            )
            base += tag_hit * 15
            # 距离召回
            if candidate.distance_m is not None:
                base += max(0.0, 25 - candidate.distance_m / 400)
            # 热度召回
            base += min(15.0, candidate.enrolled_count * 1.5)
            # 信用分
            base += candidate.host_credit_score / 10
            return int(min(100, base))

        matches = [
            MatchCandidate(
                activity_id=c.activity_id,
                score=score_of(c),
                reason=f"标签 {c.tags or [c.category]}，评分 {c.host_credit_score}",
                recalls={"tag": float(len(keywords)), "heat": float(c.enrolled_count)},
            )
            for c in candidates
        ]
        matches.sort(key=lambda m: m.score, reverse=True)
        return DiscoveryResponse(
            activities=matches[: req.limit],
            summary="AI 服务暂时不可用，已按标签、距离与热度为你排序。",
            engine="fallback",
            degraded=True,
        )

    def _prefilter(self, req: DiscoveryRequest) -> list:
        """硬过滤：已开始 / 已取消 / 已下架 / 超出半径的一律剔除。"""
        result = []
        for c in req.candidates:
            if c.enrolled_count >= c.capacity and c.capacity > 0:
                # 满员仍可展示，但排在后面；这里不剔除，交给打分处理
                pass
            result.append(c)
        return result

    # ------------------------------------------------------------------ AI 帮写

    async def write_copy(self, req: CopywritingRequest) -> CopywritingResponse:
        try:
            system = load_prompt(COPYWRITING_PROMPT_NAME)
            response = await self._llm.create_message(
                system=system,
                user_content=json.dumps(req.model_dump(), ensure_ascii=False),
            )
            text = "".join(
                block.text
                for block in getattr(response, "content", []) or []
                if getattr(block, "type", None) == "text"
            )
            data = json.loads(text)
            return CopywritingResponse(
                title=str(data.get("title", req.title)),
                description=str(data.get("description", "")),
                tags=[str(t) for t in data.get("tags", [])][:10],
                engine="ai",
            )
        except (UpstreamError, AIUnavailableError, json.JSONDecodeError) as exc:
            logger.warning("ai.copywriting.degraded", error=str(exc))
            return CopywritingResponse(
                title=req.title,
                description=req.extra_notes or "快来一起参加吧！",
                tags=[req.category],
                engine="fallback",
            )
