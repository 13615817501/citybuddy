"""FastAPI 依赖注入。"""

from typing import Annotated

from fastapi import Depends

from app.core.config import Settings, get_settings
from app.services.matching import MatchingService

SettingsDep = Annotated[Settings, Depends(get_settings)]


def get_matching_service() -> MatchingService:
    return MatchingService()


MatchingServiceDep = Annotated[MatchingService, Depends(get_matching_service)]
