"""向量化：走 OpenAI 兼容接口（`POST {base_url}/embeddings`）。

换供应商只改环境变量（`EMBEDDING_BASE_URL` / `EMBEDDING_API_KEY` / `EMBEDDING_MODEL`）。

维度是硬约束：返回的向量维度必须等于 `EMBEDDING_DIM`，
否则数据库 `vector(N)` 列会存进错维度的向量，余弦距离彻底失真。
"""

from __future__ import annotations

import json
from typing import Any

import httpx

from app.core.config import Settings, get_settings
from app.core.errors import AIUnavailableError, ValidationError
from app.core.logging import get_logger
from app.schemas.embedding import EmbeddingResponse

logger = get_logger(__name__)


class EmbeddingService:
    """文本向量化服务。"""

    def __init__(
        self,
        settings: Settings | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._client = client
        self._owns_client = client is None

    async def embed(self, texts: list[str]) -> EmbeddingResponse:
        """把文本转成向量。

        空输入直接返回空结果，不打上游。
        上游超时/网络错误/非 2xx → 抛 AIUnavailableError（让调用方能降级）。

        **按 `embedding_batch_size` 切片**：单次请求的条数上限是**供应商**的限制
        （通义系 text-embedding-v3 一次最多 10 条，超了上游 400），
        服务内部切片，调用方不必知道每个供应商的上限。
        """
        if not texts:
            return EmbeddingResponse(
                vectors=[],
                dim=self._settings.embedding_dim,
                model=self._settings.embedding_model,
            )

        client = self._client or httpx.AsyncClient(timeout=self._settings.embedding_timeout_seconds)
        vectors: list[list[float]] = []
        try:
            batch_size = max(1, self._settings.embedding_batch_size)
            for start in range(0, len(texts), batch_size):
                chunk = texts[start : start + batch_size]
                payload = await self._post(client, chunk)
                vectors.extend(self._parse_vectors(payload, len(chunk)))
        finally:
            if self._owns_client:
                await client.aclose()

        self._validate_dim(vectors)
        return EmbeddingResponse(
            vectors=vectors,
            dim=self._settings.embedding_dim,
            model=self._settings.embedding_model,
        )

    async def _post(self, client: httpx.AsyncClient, texts: list[str]) -> dict[str, Any]:
        url = f"{self._settings.embedding_base_url}/embeddings"
        headers = {"Content-Type": "application/json"}
        if self._settings.embedding_api_key:
            headers["Authorization"] = f"Bearer {self._settings.embedding_api_key}"

        try:
            response = await client.post(
                url,
                json={"model": self._settings.embedding_model, "input": texts},
                headers=headers,
            )
        except httpx.TimeoutException as exc:
            logger.warning("ai.embedding.timeout", model=self._settings.embedding_model)
            raise AIUnavailableError("向量化服务超时") from exc
        except httpx.HTTPError as exc:
            logger.warning("ai.embedding.network_error", error=str(exc))
            raise AIUnavailableError("向量化服务不可用") from exc

        if response.status_code >= 400:
            # 把上游的响应体也记下来 —— 上游的 400 往往带着原因
            # （「最多 10 条」这类限制就藏在 body 里），
            # 只记状态码的话，这个错误在现场是查不出来的。
            logger.warning(
                "ai.embedding.upstream_error",
                status=response.status_code,
                body=response.text[:300],
            )
            raise AIUnavailableError(f"向量化服务返回错误状态 {response.status_code}")

        try:
            data = response.json()
        except json.JSONDecodeError as exc:
            logger.warning("ai.embedding.invalid_json")
            raise AIUnavailableError("向量化服务返回了非法响应") from exc

        if not isinstance(data, dict):
            raise AIUnavailableError("向量化服务返回了非法响应")
        return data

    @staticmethod
    def _parse_vectors(payload: dict[str, Any], expected: int) -> list[list[float]]:
        """取向量列表，并按 `index` 排回输入顺序。"""
        data = payload.get("data")
        if not isinstance(data, list) or len(data) != expected:
            raise AIUnavailableError("向量化服务返回的向量数量与输入不符")

        ordered: list[list[float] | None] = [None] * expected
        for item in data:
            if not isinstance(item, dict):
                raise AIUnavailableError("向量化服务返回了非法响应")
            embedding = item.get("embedding")
            index = item.get("index", 0)
            if not isinstance(embedding, list) or not isinstance(index, int):
                raise AIUnavailableError("向量化服务返回了非法响应")
            if not 0 <= index < expected:
                raise AIUnavailableError("向量化服务返回了越界的 index")
            ordered[index] = [float(value) for value in embedding]

        if any(vector is None for vector in ordered):
            raise AIUnavailableError("向量化服务返回的向量缺少 index")
        return [vector for vector in ordered if vector is not None]

    def _validate_dim(self, vectors: list[list[float]]) -> None:
        """维度必须与配置一致 —— 错了整条 dense 通道就废了。"""
        expected = self._settings.embedding_dim
        for index, vector in enumerate(vectors):
            if len(vector) != expected:
                logger.error(
                    "ai.embedding.dim_mismatch",
                    expected=expected,
                    actual=len(vector),
                    index=index,
                )
                raise ValidationError(
                    f"向量化维度不符：期望 {expected}，实际 {len(vector)}"
                )
