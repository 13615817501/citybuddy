"""AI 帮写测试。

**重点是降级路径**：模型不可用时必须**原样回显用户填的标题与描述**，
而不是替用户编一段文案。

之前这里回的是 `"快来一起参加吧！"` —— 那是一段用户从没写过的内容，
用户不看 `engine` 字段就会直接发出去。这是「静默劣化」，比报错更糟。
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from app.core.errors import UpstreamError
from app.schemas.activity import CopywritingRequest
from app.services.copywriting import CopywritingService


class FakeLLM:
    def __init__(self, payload: str | None = None, error: Exception | None = None) -> None:
        self.payload = payload
        self.error = error

    async def create_message(self, **_: Any) -> object:
        if self.error:
            raise self.error
        return object()

    def extract_text(self, response: object) -> str:
        return self.payload or ""


def _request() -> CopywritingRequest:
    return CopywritingRequest(
        title="周六羽毛球",
        description="新手友好，自带球拍，场地费 AA",
        category="sports",
        city="上海",
        scheduled_at="2026-11-21T10:00:00+08:00",
        capacity=6,
    )


@pytest.mark.asyncio
async def test_copywriting_returns_model_output() -> None:
    service = CopywritingService(  # type: ignore[arg-type]
        llm=FakeLLM(
            payload=json.dumps(
                {
                    "title": "周六滨江羽毛球新手局",
                    "description": "新手友好，自带球拍，场地费 AA，缺人速来。",
                    "tags": ["羽毛球", "新手"],
                },
                ensure_ascii=False,
            )
        )
    )

    result = await service.write_copy(_request())

    assert result.title == "周六滨江羽毛球新手局"
    assert result.tags == ["羽毛球", "新手"]
    assert result.engine == "ai"


@pytest.mark.asyncio
async def test_copywriting_degraded_keeps_user_input() -> None:
    """模型不可用 → 回显用户输入，绝不编造。"""
    service = CopywritingService(llm=FakeLLM(error=UpstreamError("模型不可用")))  # type: ignore[arg-type]
    req = _request()

    result = await service.write_copy(req)

    assert result.engine == "fallback"
    assert result.title == req.title
    assert result.description == req.description
    assert "快来一起参加吧" not in result.description


@pytest.mark.asyncio
async def test_copywriting_missing_fields_fall_back_to_user_input() -> None:
    """模型漏字段 → 回落用户输入，而不是给空标题 / 空描述。"""
    service = CopywritingService(llm=FakeLLM(payload='{"tags": ["羽毛球"]}'))  # type: ignore[arg-type]
    req = _request()

    result = await service.write_copy(req)

    assert result.title == req.title
    assert result.description == req.description
