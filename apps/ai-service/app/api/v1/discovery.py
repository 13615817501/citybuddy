"""找局路由：只做入参校验 → 调 service → 返回 schema。"""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.deps import (
    CopywritingServiceDep,
    IntentServiceDep,
    ReasonServiceDep,
    check_api_key,
)
from app.schemas.activity import CopywritingRequest, CopywritingResponse
from app.schemas.intent import IntentRequest, IntentResponse
from app.schemas.reason import ReasonRequest, ReasonResponse

router = APIRouter(prefix="/discovery", tags=["discovery"])


@router.post(
    "/intent",
    response_model=IntentResponse,
    dependencies=[Depends(check_api_key)],
)
async def extract_intent(
    req: IntentRequest,
    service: IntentServiceDep,
) -> IntentResponse:
    """意图提取。AI 不可用时降级为规则解析。"""
    return await service.extract(req)


@router.post(
    "/reason",
    response_model=ReasonResponse,
    dependencies=[Depends(check_api_key)],
)
async def generate_reason(
    req: ReasonRequest,
    service: ReasonServiceDep,
) -> ReasonResponse:
    """为候选生成匹配理由。数值编造或信息泄露时回退规则文案。"""
    return await service.generate(req)


@router.post(
    "/copywriting",
    response_model=CopywritingResponse,
    dependencies=[Depends(check_api_key)],
)
async def copywriting(
    req: CopywritingRequest,
    service: CopywritingServiceDep,
) -> CopywritingResponse:
    """AI 帮写活动文案。"""
    return await service.write_copy(req)
