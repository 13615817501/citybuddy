"""合规判定路由：只做入参校验 → 调 service → 返回 schema。"""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.deps import ModerationServiceDep, check_api_key
from app.schemas.moderation import (
    ImageModerationRequest,
    ModerationResponse,
    TextModerationRequest,
)

router = APIRouter(prefix="/moderation", tags=["moderation"])


@router.post(
    "/text",
    response_model=ModerationResponse,
    dependencies=[Depends(check_api_key)],
)
async def moderate_text(
    req: TextModerationRequest,
    service: ModerationServiceDep,
) -> ModerationResponse:
    """活动文案的合规语义判定。模型不可用时 `available=false`（不是 500）。"""
    return await service.moderate_text(req)


@router.post(
    "/image",
    response_model=ModerationResponse,
    dependencies=[Depends(check_api_key)],
)
async def moderate_image(
    req: ImageModerationRequest,
    service: ModerationServiceDep,
) -> ModerationResponse:
    """活动封面图的合规语义判定（多模态）。模型不可用时 `available=false`。"""
    return await service.moderate_image(req)
