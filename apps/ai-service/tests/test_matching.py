"""撮合服务测试。

重点覆盖：
- 硬过滤规则（对应 spec 的 Scenario）
- AI 不可用时的降级路径
- 模型臆造候选时被丢弃
"""

import pytest

from app.core.errors import UpstreamError
from app.schemas.match import Candidate, MatchRequest
from app.services.matching import MatchingService


def _candidate(
    helper_id: str,
    *,
    status: str = "available",
    skills: list[str] | None = None,
    distance_m: int | None = 1000,
    rating: float = 4.5,
) -> Candidate:
    return Candidate(
        helper_id=helper_id,
        nickname=f"helper-{helper_id}",
        status=status,  # type: ignore[arg-type]
        skills=skills or [],
        rating=rating,
        distance_m=distance_m,
    )


class FakeLLM:
    def __init__(self, payload: dict | None = None, error: Exception | None = None) -> None:
        self.payload = payload
        self.error = error

    async def create_message(self, **_: object) -> object:
        if self.error:
            raise self.error
        return object()

    def extract_tool_input(self, response: object, tool_name: str) -> dict:
        assert tool_name == "match_result"
        return self.payload or {}


@pytest.mark.asyncio
async def test_excludes_busy_and_out_of_radius_candidates() -> None:
    llm = FakeLLM(payload={"matches": []})
    service = MatchingService(llm=llm)  # type: ignore[arg-type]

    req = MatchRequest(
        request_id="r1",
        category="moving",
        title="搬家",
        radius_m=5000,
        candidates=[
            _candidate("h1"),
            _candidate("h2", status="busy"),
            _candidate("h3", distance_m=9000),
        ],
    )

    result = await service.match(req)
    assert [m.helper_id for m in result.matches] == []


@pytest.mark.asyncio
async def test_degrades_to_rules_when_ai_unavailable() -> None:
    llm = FakeLLM(error=UpstreamError("模型不可用"))
    service = MatchingService(llm=llm)  # type: ignore[arg-type]

    req = MatchRequest(
        request_id="r1",
        category="moving",
        title="搬家",
        candidates=[_candidate("h1", skills=["moving"])],
    )

    result = await service.match(req)
    assert result.engine == "fallback"
    assert result.degraded is True
    assert result.matches[0].helper_id == "h1"


@pytest.mark.asyncio
async def test_discards_unknown_candidate_from_model() -> None:
    llm = FakeLLM(
        payload={
            "matches": [
                {"helperId": "h1", "score": 90, "reason": "搬运经验"},
                {"helperId": "ghost", "score": 99, "reason": "臆造"},
            ]
        }
    )
    service = MatchingService(llm=llm)  # type: ignore[arg-type]

    req = MatchRequest(
        request_id="r1",
        category="moving",
        title="搬家",
        candidates=[_candidate("h1", skills=["moving"])],
    )

    result = await service.match(req)
    assert [m.helper_id for m in result.matches] == ["h1"]
