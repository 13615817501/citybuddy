"""向量化测试。

用 `httpx.MockTransport` 伪造 HTTP —— 不打真实网络。
"""

from __future__ import annotations

from collections.abc import Callable, Iterator

import httpx
import pytest

from app.core.config import Settings
from app.core.errors import AIUnavailableError, ValidationError
from app.services.embedding import EmbeddingService

#: 用最小的合法维度，避免测试里造 1024 维向量。
DIM = 256


def _settings(**overrides: object) -> Settings:
    base: dict[str, str] = {
        "EMBEDDING_BASE_URL": "https://example.invalid/v1",
        "EMBEDDING_API_KEY": "test-key",
        "EMBEDDING_MODEL": "text-embedding-v3",
        "EMBEDDING_DIM": str(DIM),
    }
    base.update({key: str(value) for key, value in overrides.items()})
    return Settings(**base)  # type: ignore[arg-type]


@pytest.fixture
async def make_service() -> Iterator[Callable[..., EmbeddingService]]:
    """造一个走假 HTTP 的 EmbeddingService，用完关掉连接池。"""
    clients: list[httpx.AsyncClient] = []

    def _make(handler: httpx.MockTransport, **overrides: object) -> EmbeddingService:
        client = httpx.AsyncClient(transport=handler)
        clients.append(client)
        return EmbeddingService(settings=_settings(**overrides), client=client)

    yield _make

    for client in clients:
        await client.aclose()


def _ok_handler(dim: int = DIM) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/embeddings"
        assert request.headers["Authorization"] == "Bearer test-key"
        return httpx.Response(
            200,
            json={
                "data": [
                    {"embedding": [0.1 * i for i in range(dim)], "index": 0},
                    {"embedding": [0.2 * i for i in range(dim)], "index": 1},
                ]
            },
        )

    return httpx.MockTransport(handler)


@pytest.mark.asyncio
async def test_embeds_texts(make_service: Callable[..., EmbeddingService]) -> None:
    service = make_service(_ok_handler())

    result = await service.embed(["活动一", "活动二"])

    assert result.dim == DIM
    assert result.model == "text-embedding-v3"
    assert len(result.vectors) == 2
    assert len(result.vectors[0]) == DIM
    assert result.vectors[0][1] == pytest.approx(0.1)


@pytest.mark.asyncio
async def test_dim_mismatch_raises(make_service: Callable[..., EmbeddingService]) -> None:
    """维度不符必须报错 —— 写进 vector(1024) 列会让整条 dense 通道失真。"""
    service = make_service(_ok_handler(dim=DIM + 1))

    with pytest.raises(ValidationError):
        await service.embed(["活动一", "活动二"])


@pytest.mark.asyncio
async def test_upstream_500_raises_ai_unavailable(
    make_service: Callable[..., EmbeddingService],
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"error": "boom"})

    service = make_service(httpx.MockTransport(handler))

    with pytest.raises(AIUnavailableError):
        await service.embed(["活动一"])


@pytest.mark.asyncio
async def test_timeout_raises_ai_unavailable(
    make_service: Callable[..., EmbeddingService],
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timeout", request=request)

    service = make_service(httpx.MockTransport(handler))

    with pytest.raises(AIUnavailableError):
        await service.embed(["活动一"])


@pytest.mark.asyncio
async def test_empty_texts_returns_empty_without_calling_upstream(
    make_service: Callable[..., EmbeddingService],
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise AssertionError("空输入不该打上游")

    service = make_service(httpx.MockTransport(handler))

    result = await service.embed([])

    assert result.vectors == []
    assert result.dim == DIM


@pytest.mark.asyncio
async def test_vector_count_mismatch_raises(
    make_service: Callable[..., EmbeddingService],
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"data": [{"embedding": [0.1] * DIM, "index": 0}]},
        )

    service = make_service(httpx.MockTransport(handler))

    with pytest.raises(AIUnavailableError):
        await service.embed(["活动一", "活动二"])
