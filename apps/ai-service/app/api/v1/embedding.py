"""向量化路由。"""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.deps import EmbeddingServiceDep, check_api_key
from app.schemas.embedding import EmbeddingRequest, EmbeddingResponse

router = APIRouter(prefix="/embedding", tags=["embedding"])


@router.post("", response_model=EmbeddingResponse, dependencies=[Depends(check_api_key)])
async def embed(
    req: EmbeddingRequest,
    service: EmbeddingServiceDep,
) -> EmbeddingResponse:
    """文本向量化。维度必须与数据库 `vector(N)` 列一致。"""
    return await service.embed(req.texts)
