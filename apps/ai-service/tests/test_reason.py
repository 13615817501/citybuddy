"""理由生成测试。

重点覆盖产品规格里的三条硬约束：
1. 每条理由 ≤ 40 个中文字符
2. 数值必须能在候选数据里找到
3. 不得泄露用户未提供的信息

外加候选白名单（ghost id 丢弃）与 LLM 不可用降级。
"""

from __future__ import annotations

import pytest

from app.core.errors import UpstreamError
from app.schemas.reason import ReasonCandidate, ReasonRequest
from app.services.reason import ReasonService


class FakeLLM:
    def __init__(self, payload: dict | None = None, error: Exception | None = None) -> None:
        self.payload = payload
        self.error = error

    async def create_message(self, **_: object) -> object:
        if self.error:
            raise self.error
        return object()

    def extract_tool_input(self, response: object, tool_name: str) -> dict:
        assert tool_name == "match_reasons"
        return self.payload or {}


def _candidate(
    activity_id: str = "a1",
    *,
    title: str = "周六滨江羽毛球新手局",
    district: str | None = "浦东",
    fee_cents: int | None = 5000,
    distance_m: int | None = 1500,
    enrolled_count: int = 3,
) -> ReasonCandidate:
    return ReasonCandidate(
        activity_id=activity_id,
        title=title,
        category="sports",
        tags=["羽毛球", "新手"],
        district=district,
        scheduled_at="2026-11-14T10:00:00+08:00",
        fee_cents=fee_cents,
        distance_m=distance_m,
        enrolled_count=enrolled_count,
        host_credit_score=65,
    )


def _service(payload: dict | None = None, error: Exception | None = None) -> ReasonService:
    return ReasonService(llm=FakeLLM(payload=payload, error=error))  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_generates_reason_for_candidate() -> None:
    service = _service(
        payload={
            "reasons": [
                {"activity_id": "a1", "reason": "浦东滨江羽毛球新手局，50元符合预算"}
            ]
        }
    )

    result = await service.generate(
        ReasonRequest(query="周末滨江羽毛球，50元以内，新手友好", candidates=[_candidate()])
    )

    assert result.degraded is False
    assert result.reasons[0].activity_id == "a1"
    assert result.reasons[0].reason == "浦东滨江羽毛球新手局，50元符合预算"
    assert result.summary == "为你找到 1 个匹配的活动"


@pytest.mark.asyncio
async def test_discards_ghost_candidate_id() -> None:
    """候选外的 activity_id 直接丢弃，不产生额外的 reason。"""
    service = _service(
        payload={
            "reasons": [
                {"activity_id": "a1", "reason": "浦东滨江羽毛球新手局"},
                {"activity_id": "ghost", "reason": "臆造的活动"},
            ]
        }
    )

    result = await service.generate(
        ReasonRequest(query="周末滨江羽毛球", candidates=[_candidate()])
    )

    assert [r.activity_id for r in result.reasons] == ["a1"]
    assert all(r.activity_id != "ghost" for r in result.reasons)


@pytest.mark.asyncio
async def test_fabricated_price_is_replaced_by_rule_copy() -> None:
    """候选费用 50 元，模型说 68 元 → 数值对不上 → 回退规则文案。"""
    service = _service(
        payload={"reasons": [{"activity_id": "a1", "reason": "浦东羽毛球局，68元/人"}]}
    )

    result = await service.generate(
        ReasonRequest(query="周末滨江羽毛球，50元以内", candidates=[_candidate()])
    )

    assert result.reasons[0].reason != "浦东羽毛球局，68元/人"
    assert "68" not in result.reasons[0].reason
    assert "50元" in result.reasons[0].reason
    assert result.degraded is True


@pytest.mark.asyncio
async def test_reason_does_not_leak_price_when_query_has_no_budget() -> None:
    """query 没提预算 → 理由里不能出现价格。"""
    service = _service(
        payload={"reasons": [{"activity_id": "a1", "reason": "浦东滨江羽毛球新手局，50元"}]}
    )

    result = await service.generate(
        ReasonRequest(query="周末滨江羽毛球，新手友好", candidates=[_candidate()])
    )

    assert "元" not in result.reasons[0].reason
    assert result.degraded is True


@pytest.mark.asyncio
async def test_reason_does_not_leak_distance_when_query_has_no_distance() -> None:
    service = _service(
        payload={"reasons": [{"activity_id": "a1", "reason": "距你1500米的羽毛球局"}]}
    )

    result = await service.generate(
        ReasonRequest(query="周末滨江羽毛球", candidates=[_candidate()])
    )

    assert "1500" not in result.reasons[0].reason


@pytest.mark.asyncio
async def test_reason_longer_than_40_chars_is_truncated() -> None:
    long_reason = "浦东滨江羽毛球新手局非常适合新手参加场地就在滨江边上有空调还有教练"  # 32 字
    service = _service(payload={"reasons": [{"activity_id": "a1", "reason": long_reason}]})

    result = await service.generate(
        ReasonRequest(query="周末滨江羽毛球", candidates=[_candidate()])
    )

    assert len(result.reasons[0].reason) <= 40


@pytest.mark.asyncio
async def test_degrades_to_rule_copy_when_ai_unavailable() -> None:
    service = _service(error=UpstreamError("模型不可用"))

    result = await service.generate(
        ReasonRequest(query="周末滨江羽毛球，50元以内", candidates=[_candidate()])
    )

    assert result.degraded is True
    assert result.reasons[0].activity_id == "a1"
    assert "50元" in result.reasons[0].reason


@pytest.mark.asyncio
async def test_fabricated_enrolled_count_is_rejected() -> None:
    """报名人数对不上也要回退 —— 人数同样是不能编造的数值。"""
    service = _service(
        payload={"reasons": [{"activity_id": "a1", "reason": "浦东羽毛球局，已有27人报名"}]}
    )

    result = await service.generate(
        ReasonRequest(query="周末滨江羽毛球", candidates=[_candidate()])
    )

    assert "27" not in result.reasons[0].reason
    assert result.degraded is True


@pytest.mark.asyncio
async def test_empty_candidates_returns_empty_reasons() -> None:
    service = _service(payload={"reasons": []})

    result = await service.generate(ReasonRequest(query="周末滨江羽毛球", candidates=[]))

    assert result.reasons == []
    assert result.summary == "为你找到 0 个匹配的活动"
