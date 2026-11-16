"""LLM 客户端的错误归一与降级触发。

**为什么单独测这一层**：上游异常的类型五花八门（SDK 的 `AuthenticationError`、
`RateLimitError`、`APIStatusError`…）。如果它们原样抛出，
`except (UpstreamError, ...)` 就接不住 —— 端点会返回 500 而不是降级。

症状很隐蔽：接口能通、健康检查能过，只有当模型服务出问题时才炸，
而那正是最需要它别炸的时候。
"""

from __future__ import annotations

from typing import Any

import pytest

from app.core.config import Settings
from app.core.errors import UpstreamError, UpstreamFatalError
from app.core.llm import LLMClient


class FakeStatusError(Exception):
    """模拟 SDK 的 `APIStatusError` —— 关键在 `status_code` 属性。"""

    def __init__(self, status_code: int) -> None:
        super().__init__(f"status={status_code}")
        self.status_code = status_code


def _client() -> LLMClient:
    settings = Settings(
        openai_api_key="test-key",
        openai_base_url="http://localhost:9",
        openai_model="test-model",
    )
    return LLMClient(settings)


def _patch_create(client: LLMClient, error: Exception) -> None:
    async def _raise(**_: Any) -> None:
        raise error

    client._client.chat.completions.create = _raise  # type: ignore[method-assign]


@pytest.mark.asyncio
async def test_auth_failure_becomes_fatal_upstream_error() -> None:
    """401（key 无效）→ UpstreamFatalError：重试没意义，但要能降级。"""
    client = _client()
    _patch_create(client, FakeStatusError(401))

    with pytest.raises(UpstreamFatalError) as excinfo:
        await client.create_message(system="s", user_content="u")

    assert excinfo.value.retryable is False
    assert "401" in excinfo.value.message


@pytest.mark.asyncio
async def test_fatal_error_is_still_an_upstream_error() -> None:
    """继承关系是刻意的：现有的 `except UpstreamError` 就能接住它。"""
    client = _client()
    _patch_create(client, FakeStatusError(403))

    with pytest.raises(UpstreamError):
        await client.create_message(system="s", user_content="u")


@pytest.mark.asyncio
async def test_rate_limit_is_retryable_upstream_error() -> None:
    """429 → UpstreamError（可重试）。重试 3 次会花几秒，这里接受。"""
    client = _client()
    _patch_create(client, FakeStatusError(429))

    with pytest.raises(UpstreamError) as excinfo:
        await client.create_message(system="s", user_content="u")

    assert excinfo.value.retryable is True


@pytest.mark.asyncio
async def test_content_blocks_are_sent_as_content_array() -> None:
    """多模态调用：用户消息的 `content` 变成内容块数组。"""
    client = _client()
    captured: dict[str, Any] = {}

    async def _capture(**kwargs: Any) -> None:
        captured.update(kwargs)

    client._client.chat.completions.create = _capture  # type: ignore[method-assign]

    await client.create_message(
        system="s",
        user_content="u",
        content_blocks=[
            {"type": "text", "text": "看这张图"},
            {"type": "image_url", "image_url": {"url": "data:image/png;base64,AAA"}},
        ],
    )

    content = captured["messages"][-1]["content"]
    assert isinstance(content, list)
    assert content[0]["type"] == "text"
    assert content[1]["type"] == "image_url"


@pytest.mark.asyncio
async def test_without_content_blocks_content_stays_a_string() -> None:
    """不传内容块时行为完全不变 —— 既有调用点一个字都不用改。"""
    client = _client()
    captured: dict[str, Any] = {}

    async def _capture(**kwargs: Any) -> None:
        captured.update(kwargs)

    client._client.chat.completions.create = _capture  # type: ignore[method-assign]

    await client.create_message(system="s", user_content="u")

    assert captured["messages"][-1]["content"] == "u"
