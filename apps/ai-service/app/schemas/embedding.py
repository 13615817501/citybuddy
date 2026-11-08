"""向量化请求/响应模型（Pydantic v2）。

对应端点：`POST /api/v1/embedding`。
"""

from __future__ import annotations

from pydantic import BaseModel, Field, field_validator


class EmbeddingRequest(BaseModel):
    """向量化请求。"""

    texts: list[str] = Field(default_factory=list, max_length=256)

    @field_validator("texts")
    @classmethod
    def _reject_blank(cls, value: list[str]) -> list[str]:
        """空文本会让上游直接报错，给出更明确的提示。"""
        if any(not text.strip() for text in value):
            raise ValueError("texts 不能包含空字符串")
        return value


class EmbeddingResponse(BaseModel):
    """向量化响应。`dim` 必须与数据库 `vector(N)` 列一致。"""

    vectors: list[list[float]] = Field(default_factory=list)
    dim: int
    model: str
