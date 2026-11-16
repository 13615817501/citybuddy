"""FastAPI 依赖注入。"""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Header, HTTPException, status

from app.core.config import Settings, get_settings
from app.services.copywriting import CopywritingService
from app.services.embedding import EmbeddingService
from app.services.intent import IntentService
from app.services.moderation import ModerationService
from app.services.reason import ReasonService

SettingsDep = Annotated[Settings, Depends(get_settings)]


async def check_api_key(x_api_key: str | None = Header(default=None)) -> None:
    """服务间调用鉴权。由业务后端带 AI_SERVICE_API_KEY。"""
    settings = get_settings()
    if settings.api_key and x_api_key != settings.api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHORIZED", "message": "无效的服务间凭证"},
        )


def get_intent_service() -> IntentService:
    return IntentService()


def get_reason_service() -> ReasonService:
    return ReasonService()


def get_embedding_service() -> EmbeddingService:
    return EmbeddingService()


def get_copywriting_service() -> CopywritingService:
    return CopywritingService()


def get_moderation_service() -> ModerationService:
    return ModerationService()


IntentServiceDep = Annotated[IntentService, Depends(get_intent_service)]
ReasonServiceDep = Annotated[ReasonService, Depends(get_reason_service)]
EmbeddingServiceDep = Annotated[EmbeddingService, Depends(get_embedding_service)]
CopywritingServiceDep = Annotated[CopywritingService, Depends(get_copywriting_service)]
ModerationServiceDep = Annotated[ModerationService, Depends(get_moderation_service)]
