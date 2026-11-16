"""v1 路由聚合。"""

from __future__ import annotations

from fastapi import APIRouter

from app.api.v1 import discovery, embedding, moderation

api_router = APIRouter()
api_router.include_router(discovery.router)
api_router.include_router(embedding.router)
api_router.include_router(moderation.router)
