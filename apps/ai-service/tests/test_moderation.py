"""合规判定服务测试。

覆盖三件必须成立的事：
1. 模型判违规 → `verdict="reject"`，分类与说明原样带出来；
2. **模型不可用 → `available=False`**（不是把失败伪装成「内容干净」）；
3. 封面图判定真的走了多模态（请求里带 `image_url` 内容块）。

第 2 条是这一层最要紧的性质：「没查出来」和「查过了没问题」必须能被分别表达，
否则调用方在 AI 挂掉时会误以为内容干净。
"""

from __future__ import annotations

import base64
import json
from typing import Any

import pytest

from app.core.errors import UpstreamError
from app.schemas.moderation import ImageModerationRequest, TextModerationRequest
from app.services.moderation import ModerationService


class FakeLLM:
    """记录调用参数的假 LLM。"""

    def __init__(self, payload: str | None = None, error: Exception | None = None) -> None:
        self.payload = payload
        self.error = error
        self.calls: list[dict[str, Any]] = []

    async def create_message(self, **kwargs: Any) -> object:
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        return object()

    def extract_text(self, response: object) -> str:
        return self.payload or ""


def _service(payload: str | None = None, error: Exception | None = None) -> ModerationService:
    return ModerationService(llm=FakeLLM(payload=payload, error=error))  # type: ignore[arg-type]


# ------------------------------------------------------------ 文本判定


@pytest.mark.asyncio
async def test_text_reject_keeps_categories_and_reasons() -> None:
    service = _service(
        payload=json.dumps(
            {
                "verdict": "reject",
                "categories": ["traffic"],
                "reasons": ["描述里留了微信号，属引流"],
            },
            ensure_ascii=False,
        )
    )

    result = await service.moderate_text(
        TextModerationRequest(title="周六羽毛球局", description="加微信 abc123 报名")
    )

    assert result.verdict == "reject"
    assert result.categories == ["traffic"]
    assert result.reasons == ["描述里留了微信号，属引流"]
    assert result.available is True


@pytest.mark.asyncio
async def test_text_pass_when_model_says_pass() -> None:
    service = _service(payload='{"verdict": "pass", "categories": [], "reasons": []}')

    result = await service.moderate_text(
        TextModerationRequest(title="周六羽毛球局", description="新手友好，带球拍")
    )

    assert result.verdict == "pass"
    assert result.available is True


@pytest.mark.asyncio
async def test_text_degrades_when_model_unavailable() -> None:
    """模型不可用 → `available=False`，**不是**「内容干净」。"""
    service = _service(error=UpstreamError("模型不可用"))

    result = await service.moderate_text(
        TextModerationRequest(title="周六羽毛球局", description="")
    )

    assert result.available is False
    assert result.verdict == "pass"


@pytest.mark.asyncio
async def test_text_parses_fenced_json() -> None:
    """模型常自带 ```json 围栏 —— 不剥围栏就解析不了。"""
    service = _service(payload='```json\n{"verdict": "reject", "categories": ["gamble"]}\n```')

    result = await service.moderate_text(
        TextModerationRequest(title="赌一局", description="")
    )

    assert result.verdict == "reject"
    assert result.categories == ["gamble"]


@pytest.mark.asyncio
async def test_text_invalid_verdict_degrades_instead_of_guessing() -> None:
    """verdict 取值不合法 → 降级，而不是当成 pass 就完事。"""
    service = _service(payload='{"verdict": "maybe"}')

    result = await service.moderate_text(
        TextModerationRequest(title="周六羽毛球局", description="")
    )

    assert result.available is False


@pytest.mark.asyncio
async def test_unknown_category_falls_back_to_other() -> None:
    service = _service(payload='{"verdict": "reject", "categories": ["wildcard"]}')

    result = await service.moderate_text(
        TextModerationRequest(title="周六羽毛球局", description="")
    )

    assert result.categories == ["other"]


# ------------------------------------------------------------ 封面图判定


@pytest.mark.asyncio
async def test_image_call_uses_multimodal_content_blocks() -> None:
    """封面图判定必须真的把图片发出去（`image_url` 内容块）。"""
    llm = FakeLLM(payload='{"verdict": "reject", "categories": ["traffic"]}')
    service = ModerationService(llm=llm)  # type: ignore[arg-type]
    raw = base64.b64encode(b"fake-image-bytes").decode()

    result = await service.moderate_image(
        ImageModerationRequest(
            image_base64=raw,
            content_type="image/png",
            cover_key="activities/2026/11/x.png",
            title="周六羽毛球局",
        )
    )

    assert result.verdict == "reject"
    blocks = llm.calls[0]["content_blocks"]
    assert any(block["type"] == "image_url" for block in blocks)
    url = next(block["image_url"]["url"] for block in blocks if block["type"] == "image_url")
    assert url.startswith("data:image/png;base64,")


@pytest.mark.asyncio
async def test_image_degrades_when_model_unavailable() -> None:
    service = _service(error=UpstreamError("模型不可用"))
    raw = base64.b64encode(b"fake-image-bytes").decode()

    result = await service.moderate_image(
        ImageModerationRequest(image_base64=raw, content_type="image/jpeg")
    )

    assert result.available is False


def test_image_request_rejects_invalid_base64() -> None:
    with pytest.raises(ValueError):
        ImageModerationRequest(image_base64="这不是 base64 !!!", content_type="image/png")


def test_image_request_rejects_unknown_content_type() -> None:
    raw = base64.b64encode(b"x").decode()
    with pytest.raises(ValueError):
        ImageModerationRequest(image_base64=raw, content_type="application/pdf")
