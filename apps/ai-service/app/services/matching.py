"""撮合服务：编排模型调用，并在失败时降级为规则排序。

降级路径是**产品要求**（见 openspec/specs/helper-matching/spec.md 的
"AI 服务不可用" Scenario），不是异常处理的副作用。
"""

from __future__ import annotations

import json
from typing import Any

from app.core.config import Settings, get_settings
from app.core.errors import AIUnavailableError, UpstreamError
from app.core.llm import LLMClient
from app.core.logging import get_logger
from app.core.prompts import load_prompt, prompt_version
from app.schemas.match import (
    Candidate,
    MatchReason,
    MatchRequest,
    MatchResponse,
    SummarizeRequest,
    SummarizeResponse,
)

logger = get_logger(__name__)

MATCH_PROMPT_NAME = "match-helper"
SUMMARY_PROMPT_NAME = "summarize-request"

MATCH_TOOL: dict[str, Any] = {
    "name": "match_result",
    "description": "返回排序后的候选帮手及其匹配理由。",
    "input_schema": {
        "type": "object",
        "properties": {
            "matches": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "helperId": {"type": "string"},
                        "score": {"type": "integer", "minimum": 0, "maximum": 100},
                        "reason": {"type": "string"},
                    },
                    "required": ["helperId", "score", "reason"],
                },
            },
            "summary": {"type": "string"},
        },
        "required": ["matches"],
    },
}


class MatchingService:
    def __init__(
        self,
        llm: LLMClient | None = None,
        settings: Settings | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._llm = llm or LLMClient(self._settings)

    # ------------------------------------------------------------------ 撮合

    async def match(self, req: MatchRequest) -> MatchResponse:
        candidates = self._prefilter(req)
        if not candidates:
            return MatchResponse(
                request_id=req.request_id,
                matches=[],
                engine="fallback",
                summary="没有满足条件的候选帮手。",
                degraded=False,
            )

        try:
            return await self._match_with_ai(req, candidates)
        except (UpstreamError, AIUnavailableError) as exc:
            logger.warning("ai.match.degraded", error=str(exc))
            return self._match_with_rules(req, candidates)

    async def _match_with_ai(
        self, req: MatchRequest, candidates: list[Candidate]
    ) -> MatchResponse:
        system = load_prompt(MATCH_PROMPT_NAME)
        user_content = json.dumps(
            {
                "request": {
                    "id": req.request_id,
                    "category": req.category,
                    "title": req.title,
                    "description": req.description,
                },
                "candidates": [c.model_dump() for c in candidates],
            },
            ensure_ascii=False,
        )

        response = await self._llm.create_message(
            system=system,
            user_content=user_content,
            tools=[MATCH_TOOL],
        )
        payload = self._llm.extract_tool_input(response, MATCH_TOOL.name)

        valid_ids = {c.helper_id for c in candidates}
        matches: list[MatchReason] = []
        for item in payload.get("matches", []):
            helper_id = item.get("helperId")
            if helper_id not in valid_ids:
                # 模型可能臆造候选 —— 直接丢弃
                logger.warning("ai.match.unknown_candidate", helper_id=helper_id)
                continue
            matches.append(
                MatchReason(
                    helper_id=helper_id,
                    score=int(item.get("score", 0)),
                    reason=str(item.get("reason", ""))[:500],
                )
            )

        matches.sort(key=lambda m: m.score, reverse=True)
        return MatchResponse(
            request_id=req.request_id,
            matches=matches,
            engine="ai",
            summary=payload.get("summary"),
            degraded=False,
            prompt_version=prompt_version(MATCH_PROMPT_NAME),
        )

    def _match_with_rules(
        self, req: MatchRequest, candidates: list[Candidate]
    ) -> MatchResponse:
        """降级路径：技能重合度 + 距离 + 评分的确定性规则排序。"""
        wanted = {s.strip() for s in req.category.lower().split(",") if s.strip()}

        def score_of(c: Candidate) -> int:
            skill_hit = len(wanted & {s.lower() for s in c.skills})
            base = 40 + skill_hit * 20
            if c.distance_m is not None:
                base += max(0, 20 - c.distance_m // max(req.radius_m, 1) * 20)
            base += int(c.rating * 4)
            return min(100, base)

        matches = [
            MatchReason(
                helper_id=c.helper_id,
                score=score_of(c),
                reason=f"技能匹配 {c.skills}，评分 {c.rating}",
            )
            for c in candidates
        ]
        matches.sort(key=lambda m: m.score, reverse=True)
        return MatchResponse(
            request_id=req.request_id,
            matches=matches,
            engine="fallback",
            summary="AI 服务不可用，已按技能与距离规则排序。",
            degraded=True,
        )

    def _prefilter(self, req: MatchRequest) -> list[Candidate]:
        """硬过滤：不可接单、超出半径的一律剔除（对应 spec 的 Scenario）。"""
        result: list[Candidate] = []
        for c in req.candidates:
            if not c.is_available or c.status in {"busy", "offline"}:
                continue
            if c.distance_m is not None and c.distance_m > req.radius_m:
                continue
            result.append(c)
        return result

    # ------------------------------------------------------------------ 摘要

    async def summarize(self, req: SummarizeRequest) -> SummarizeResponse:
        try:
            system = load_prompt(SUMMARY_PROMPT_NAME)
            response = await self._llm.create_message(
                system=system,
                user_content=json.dumps(
                    {"title": req.title, "description": req.description},
                    ensure_ascii=False,
                ),
            )
            text = "".join(
                block.text
                for block in getattr(response, "content", []) or []
                if getattr(block, "type", None) == "text"
            )
            data = json.loads(text)
            return SummarizeResponse(
                request_id=req.request_id,
                summary=str(data.get("summary", "")),
                keywords=[str(k) for k in data.get("keywords", [])][:10],
                engine="ai",
            )
        except (UpstreamError, AIUnavailableError, json.JSONDecodeError) as exc:
            logger.warning("ai.summarize.degraded", error=str(exc))
            return SummarizeResponse(
                request_id=req.request_id,
                summary=req.title,
                keywords=[],
                engine="fallback",
            )
