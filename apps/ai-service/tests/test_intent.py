"""意图提取测试。

重点覆盖：
- LLM 正常路径与规则降级路径
- 中文数字预算、模糊量词给 null（预算只认**硬上限**）
- AND / OR 两种类别语义
- 时间约束是「一天中的小时」而不是绝对时间点
- 相对日期不转硬区间
- 白名单外的值一律丢弃/置 null
- 模型返回非法结构时降级而不是崩溃
"""

from __future__ import annotations

import pytest

from app.core.errors import UpstreamError, UpstreamFatalError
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


@pytest.mark.asyncio
async def test_llm_intent_is_returned_as_is() -> None:
    service = _service(
        payload={
            "categories": ["sports"],
            "category_mode": "all",
            "district": "浦东",
            "budget_cents": 5000,
            "earliest_hour": 18,
            "latest_hour": None,
        }
    )

    result = await service.extract(_request("晚上想找浦东的羽毛球局，50元以内"))

    assert result.source == "llm"
    assert result.degraded is False
    assert result.intent.categories == ["sports"]
    assert result.intent.category_mode == "all"
    assert result.intent.district == "浦东"
    assert result.intent.budget_cents == 5000
    assert result.intent.earliest_hour == 18
    assert result.intent.latest_hour is None


@pytest.mark.asyncio
async def test_degrades_to_rules_when_ai_unavailable() -> None:
    service = _service(error=UpstreamError("模型不可用"))

    result = await service.extract(_request("周末滨江羽毛球，50元以内"))

    assert result.source == "rules"
    assert result.degraded is True
    assert result.intent.categories == ["sports"]
    assert result.intent.budget_cents == 5000


@pytest.mark.asyncio
async def test_degrades_to_rules_when_upstream_rejects_request() -> None:
    """上游**明确拒绝**（401 认证失败 / 403 无权限）也必须降级 —— 不能变成 500。

    这类错误之前会原样抛出：它不在 `except (UpstreamError, ...)` 的名单里，
    于是端点 500 —— 而「AI 不可用就降级」恰恰是它最该生效的时刻。
    """
    service = _service(error=UpstreamFatalError("模型服务拒绝了请求（status=401）"))

    result = await service.extract(_request("周末滨江羽毛球，50元以内"))

    assert result.source == "rules"
    assert result.degraded is True
    assert result.intent.categories == ["sports"]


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
async def test_soft_quantifier_budget_is_null_even_if_model_gives_one() -> None:
    """「人均一百左右」是软期望，不是硬上限 —— 模型给了也不采纳。

    与 apps/api 的规则版一致，否则同一句 query 线上会多一条硬过滤。
    """
    service = _service(payload={"categories": ["food"], "budget_cents": 10000})

    result = await service.extract(_request("想找人一起吃饭，人均一百左右"))

    assert result.intent.budget_cents is None


@pytest.mark.asyncio
async def test_hard_cap_budget_is_kept() -> None:
    """「50元以内」是硬上限 —— 规则版与模型版都要给 5000。"""
    service = _service(payload={"categories": ["food"], "budget_cents": 8000})

    result = await service.extract(_request("想找人一起吃饭，50元以内"))

    assert result.intent.budget_cents == 5000


@pytest.mark.asyncio
async def test_and_semantics_returns_multiple_categories() -> None:
    service = _service(error=UpstreamError("模型不可用"))

    result = await service.extract(_request("既能吃饭又能玩桌游"))

    assert result.intent.categories == ["food", "boardgame"]
    assert result.intent.category_mode == "all"


@pytest.mark.asyncio
async def test_or_semantics_sets_category_mode_any() -> None:
    """「或者」→ 任一满足。否则 AND 语义会把两类活动都过滤掉。"""
    service = _service(error=UpstreamError("模型不可用"))

    result = await service.extract(_request("吃饭或者喝咖啡都行"))

    assert result.intent.category_mode == "any"


@pytest.mark.asyncio
async def test_or_marker_overrides_model_all() -> None:
    """原文里的连接词是硬证据，比模型判断可靠。"""
    service = _service(payload={"categories": ["food"], "category_mode": "all"})

    result = await service.extract(_request("吃饭或者喝咖啡"))

    assert result.intent.category_mode == "any"


@pytest.mark.asyncio
async def test_relative_date_is_not_converted_to_time_window() -> None:
    """「周末」需要日历推理 → 不转成硬时间区间，模型给了也丢掉。"""
    service = _service(
        payload={
            "categories": ["sports"],
            "earliest_hour": 9,
            "latest_hour": 21,
        }
    )

    result = await service.extract(_request("周末滨江羽毛球"))

    assert result.intent.earliest_hour is None
    assert result.intent.latest_hour is None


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
async def test_hour_out_of_range_degrades_instead_of_crashing() -> None:
    """小时越界（25 点）→ 结构非法 → 降级到规则，不把坏值透传出去。"""
    service = _service(payload={"categories": ["sports"], "earliest_hour": 25})

    result = await service.extract(_request("晚上想找羽毛球局"))

    assert result.source == "rules"
    assert result.degraded is True
    assert result.intent.earliest_hour == 18


@pytest.mark.asyncio
async def test_rules_extract_district_by_inclusion() -> None:
    service = _service(error=UpstreamError("模型不可用"))

    result = await service.extract(_request("周末去徐汇看展"))

    assert result.intent.district == "徐汇"
    assert result.intent.categories == ["culture"]


@pytest.mark.asyncio
async def test_evening_maps_to_earliest_hour_18() -> None:
    """「晚上」→ 最早 18 点。与 apps/api 的 EVENING_START_HOUR 对齐。"""
    service = _service(error=UpstreamError("模型不可用"))

    result = await service.extract(_request("晚上有活动吗"))

    assert result.intent.earliest_hour == 18
    assert result.intent.latest_hour is None


@pytest.mark.asyncio
async def test_daytime_maps_to_latest_hour_17() -> None:
    """「白天」→ 最晚 17 点。与 apps/api 的 EVENING_START_HOUR - 1 对齐。"""
    service = _service(error=UpstreamError("模型不可用"))

    result = await service.extract(_request("白天有空吗"))

    assert result.intent.latest_hour == 17
    assert result.intent.earliest_hour is None
