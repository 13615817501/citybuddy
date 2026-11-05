"""撮合路由：只做入参校验 → 调 service → 返回 schema。"""

from fastapi import APIRouter, Depends, Header, HTTPException, status

from app.schemas.match import (
    MatchRequest,
    MatchResponse,
    SummarizeRequest,
    SummarizeResponse,
)
from app.services.matching import MatchingService

router = APIRouter(prefix="/match", tags=["match"])


async def check_api_key(x_api_key: str | None = Header(default=None)) -> None:
    """服务间调用鉴权。由业务后端带 AI_SERVICE_API_KEY。"""
    from app.core.config import get_settings

    settings = get_settings()
    if settings.api_key and x_api_key != settings.api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHORIZED", "message": "无效的服务间凭证"},
        )


@router.post("", response_model=MatchResponse, dependencies=[Depends(check_api_key)])
async def match(req: MatchRequest, service: MatchingService = Depends()) -> MatchResponse:
    """为需求匹配候选帮手。AI 不可用时自动降级为规则排序。"""
    return await service.match(req)


@router.post(
    "/summarize",
    response_model=SummarizeResponse,
    dependencies=[Depends(check_api_key)],
)
async def summarize(
    req: SummarizeRequest,
    service: MatchingService = Depends(),
) -> SummarizeResponse:
    """生成需求摘要与关键词。"""
    return await service.summarize(req)
