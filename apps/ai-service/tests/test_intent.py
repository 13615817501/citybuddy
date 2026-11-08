"""意图提取测试。

重点覆盖：
- LLM 正常路径与规则降级路径
- 中文数字预算、模糊量词给 null
- AND 语义的多类别
- 相对日期不转硬区间
- 白名单外的值一律丢弃/置 null
- 模型返回非法结构时降级而不是崩溃
"""

from __future__ import annotations

from datetime import datetime

import pytest

from app.core.errors import UpstreamError
from app.schemas.intent import IntentRequest
from app.services.intent import IntentService

KNOWN_CATEGORIES = ["sports", "food", "outdoor", "culture", "boardgame", "study", "other"]
KNOWN_DISTRICTS = ["静安", "浦东", "徐汇", "黄浦", "长宁"]


class FakeLLM:
    def __init__(self, payload: dict | None = None, error: Exception | None = None) -> None:
        self.payload = payload
        self.error = error

    async def create_message(self, **_: object) -> object:
        if self.error:
            raise self.error
        return object()

    def extract_tool_input(self, response: object, tool_name: str) -> dict:
        assert tool_name == "extract_intent"
        return self.payload or {}


def _service(payload: dict | None = None, error: Exception | None = None) -> IntentService:
    return IntentService(llm=FakeLLM(payload=payload, error=error))  # type: ignore[arg-type]


def _request(query: str) -> IntentRequest:
    return IntentRequest(
        query=query,
        known_categories=KNOWN_CATEGORIES,
        known_districts=KNOWN_DISTRICTS,
    )


def _today_at_18() -> str:
    return (
        datetime.now()
        .astimezone()
        .replace(hour=18, minute=0, second=0, microsecond=0)
        .isoformat()
    )


@pytest.mark.asyncio
async def test_llm_intent_is_returned_as_is() -> None:
    service = _service(
        payload={
            "categories": ["sports"],
            "district": "浦东",
            "budget_cents": 5000,
            "earliest_at": _today_at_18(),
            "latest_at": None,
        }
    )

    result = await service.extract(_request("晚上想找浦东的羽毛球局，50元以内"))

    assert result.source == "llm"
    assert result.degraded is False
    assert result.intent.categories == ["sports"]
    assert result.intent.district == "浦东"
    assert result.intent.budget_cents == 5000
    assert result.intent.earliest_at == _today_at_18()


@pytest.mark.asyncio
async def test_degrades_to_rules_when_ai_unavailable() -> None:
    service = _service(error=UpstreamError("模型不可用"))

    result = await service.extract(_request("周末滨江羽毛球，50元以内"))

    assert result.source == "rules"
    assert result.degraded is True
    assert result.intent.categories == ["sports"]
    assert result.intent.budget_cents == 5000


@pytest.mark.asyncio
async def test_rules_extract_chinese_number_budget() -> None:
    service = _service(error=UpstreamError("模型不可用"))

    result = await service.extract(_request("想找个不超过三十的活动"))

    assert result.intent.budget_cents == 3000


@pytest.mark.asyncio
async def test_vague_quantifier_budget_is_null() -> None:
    """「便宜点」没有硬数字 → 不猜，给 null。"""
    service = _service(payload={"categories": [], "budget_cents": 5000})

    result = await service.extract(_request("想找便宜的羽毛球局"))

    assert result.intent.budget_cents is None


@pytest.mark.asyncio
async def test_and_semantics_returns_multiple_categories() -> None:
    service = _service(error=UpstreamError("模型不可用"))

    result = await service.extract(_request("既能吃饭又能玩桌游"))

    assert result.intent.categories == ["food", "boardgame"]


@pytest.mark.asyncio
async def test_relative_date_is_not_converted_to_time_window() -> None:
    """「周末」需要日历推理 → 不转成硬时间区间，模型给了也丢掉。"""
    service = _service(
        payload={
            "categories": ["sports"],
            "earliest_at": "2026-11-14T00:00:00+08:00",
            "latest_at": "2026-11-15T23:59:00+08:00",
        }
    )

    result = await service.extract(_request("周末滨江羽毛球"))

    assert result.intent.earliest_at is None
    assert result.intent.latest_at is None


@pytest.mark.asyncio
async def test_district_outside_whitelist_becomes_null() -> None:
    service = _service(payload={"categories": ["sports"], "district": "闵行"})

    result = await service.extract(_request("晚上想找闵行的羽毛球局"))

    assert result.intent.district is None


@pytest.mark.asyncio
async def test_category_outside_whitelist_is_dropped() -> None:
    service = _service(payload={"categories": ["sports", "swimming"]})

    result = await service.extract(_request("想找羽毛球局"))

    assert result.intent.categories == ["sports"]


@pytest.mark.asyncio
async def test_invalid_llm_payload_degrades_instead_of_crashing() -> None:
    """模型返回非法结构（categories 不是数组）→ 降级，不抛异常。"""
    service = _service(payload={"categories": "sports"})

    result = await service.extract(_request("想找羽毛球局"))

    assert result.source == "rules"
    assert result.degraded is True
    assert result.intent.categories == ["sports"]


@pytest.mark.asyncio
async def test_rules_extract_district_by_inclusion() -> None:
    service = _service(error=UpstreamError("模型不可用"))

    result = await service.extract(_request("周末去徐汇看展"))

    assert result.intent.district == "徐汇"
    assert result.intent.categories == ["culture"]


@pytest.mark.asyncio
async def test_evening_and_daytime_map_to_18h() -> None:
    service = _service(error=UpstreamError("模型不可用"))

    result = await service.extract(_request("晚上有活动吗"))

    assert result.intent.earliest_at is not None
    assert result.intent.earliest_at.endswith("T18:00:00") or result.intent.earliest_at.endswith(
        "T18:00:00+08:00"
    )
    assert result.intent.latest_at is None
