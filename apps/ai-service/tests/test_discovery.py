"""找局服务测试。

重点覆盖：
- 降级路径（AI 不可用）
- 模型臆造候选时被丢弃
- 三路召回打分透传
"""

import pytest

from app.core.errors import UpstreamError
from app.schemas.activity import CandidateActivity, DiscoveryRequest
from app.services.discovery import DiscoveryService


def _candidate(
    activity_id: str,
    *,
    category: str = "sports",
    tags: list[str] | None = None,
    distance_m: int | None = 1000,
    enrolled_count: int = 2,
) -> CandidateActivity:
    return CandidateActivity(
        activity_id=activity_id,
        title=f"活动 {activity_id}",
        category=category,  # type: ignore[arg-type]
        tags=tags or [],
        distance_m=distance_m,
        enrolled_count=enrolled_count,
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
async def test_degrades_to_rules_when_ai_unavailable() -> None:
    llm = FakeLLM(error=UpstreamError("模型不可用"))
    service = DiscoveryService(llm=llm)  # type: ignore[arg-type]

    req = DiscoveryRequest(
        query="周末滨江羽毛球",
        candidates=[_candidate("a1", tags=["羽毛球"])],
    )

    result = await service.discover(req)
    assert result.engine == "fallback"
    assert result.degraded is True
    assert result.activities[0].activity_id == "a1"


@pytest.mark.asyncio
async def test_discards_unknown_candidate_from_model() -> None:
    llm = FakeLLM(
        payload={
            "activities": [
                {"activityId": "a1", "score": 90, "reason": "类别匹配"},
                {"activityId": "ghost", "score": 99, "reason": "臆造"},
            ],
            "summary": "找到 1 个活动",
        }
    )
    service = DiscoveryService(llm=llm)  # type: ignore[arg-type]

    req = DiscoveryRequest(
        query="羽毛球",
        candidates=[_candidate("a1", tags=["羽毛球"])],
    )

    result = await service.discover(req)
    assert [a.activity_id for a in result.activities] == ["a1"]
    assert result.engine == "ai"


@pytest.mark.asyncio
async def test_passes_through_recall_scores() -> None:
    llm = FakeLLM(
        payload={
            "activities": [
                {
                    "activityId": "a1",
                    "score": 88,
                    "reason": "时间地点都符合",
                    "recalls": {"semantic": 90, "tag": 80, "heat": 60},
                }
            ]
        }
    )
    service = DiscoveryService(llm=llm)  # type: ignore[arg-type]

    req = DiscoveryRequest(query="周末", candidates=[_candidate("a1")])
    result = await service.discover(req)

    assert result.activities[0].recalls == {"semantic": 90.0, "tag": 80.0, "heat": 60.0}


@pytest.mark.asyncio
async def test_empty_candidates_returns_guidance() -> None:
    llm = FakeLLM(payload={"activities": []})
    service = DiscoveryService(llm=llm)  # type: ignore[arg-type]

    result = await service.discover(DiscoveryRequest(query="周末", candidates=[]))
    assert result.activities == []
    assert "自己发起一个" in result.summary
