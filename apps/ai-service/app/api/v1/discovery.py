"""找局路由：只做入参校验 → 调 service → 返回 schema。"""

from fastapi import APIRouter, Depends, Header, HTTPException, status

from app.schemas.activity import (
    CopywritingRequest,
    CopywritingResponse,
    DiscoveryRequest,
    DiscoveryResponse,
)
from app.services.discovery import DiscoveryService

router = APIRouter(prefix="/discovery", tags=["discovery"])


async def check_api_key(x_api_key: str | None = Header(default=None)) -> None:
    """服务间调用鉴权。由业务后端带 AI_SERVICE_API_KEY。"""
    from app.core.config import get_settings

    settings = get_settings()
    if settings.api_key and x_api_key != settings.api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHORIZED", "message": "无效的服务间凭证"},
        )


@router.post("", response_model=DiscoveryResponse, dependencies=[Depends(check_api_key)])
async def discover(
    req: DiscoveryRequest,
    service: DiscoveryService = Depends(),
) -> DiscoveryResponse:
    """自然语言找局。AI 不可用时自动降级为规则排序。"""
    return await service.discover(req)


@router.post(
    "/copywriting",
    response_model=CopywritingResponse,
    dependencies=[Depends(check_api_key)],
)
async def copywriting(
    req: CopywritingRequest,
    service: DiscoveryService = Depends(),
) -> CopywritingResponse:
    """AI 帮写活动文案。"""
    return await service.write_copy(req)
