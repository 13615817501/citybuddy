"""撮合相关的请求/响应模型（Pydantic v2）。

API 边界一律用模型，不使用裸 dict。
"""

from typing import Literal

from pydantic import BaseModel, Field

HelperStatus = Literal["available", "busy", "offline"]


class Candidate(BaseModel):
    """候选帮手。字段与 packages/shared 的 helper 契约对齐。"""

    helper_id: str
    nickname: str = Field(min_length=1, max_length=50)
    status: HelperStatus
    skills: list[str] = Field(default_factory=list)
    rating: float = Field(default=0, ge=0, le=5)
    distance_m: int | None = Field(default=None, ge=0)
    is_available: bool = True


class MatchRequest(BaseModel):
    """撮合请求。"""

    request_id: str
    category: str = Field(min_length=1, max_length=50)
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    radius_m: int = Field(default=5000, ge=100, le=50_000)
    candidates: list[Candidate] = Field(default_factory=list, max_length=200)


class MatchReason(BaseModel):
    helper_id: str
    score: int = Field(ge=0, le=100)
    reason: str = Field(min_length=1, max_length=500)


class MatchResponse(BaseModel):
    """撮合结果。engine 字段说明结果来自 AI 还是降级规则。"""

    request_id: str
    matches: list[MatchReason] = Field(default_factory=list)
    engine: Literal["ai", "fallback"] = "ai"
    summary: str | None = Field(default=None, max_length=1000)
    degraded: bool = False
    prompt_version: str | None = None


class SummarizeRequest(BaseModel):
    """需求摘要。"""

    request_id: str
    title: str
    description: str = Field(default="", max_length=4000)


class SummarizeResponse(BaseModel):
    request_id: str
    summary: str
    keywords: list[str] = Field(default_factory=list)
    engine: Literal["ai", "fallback"] = "ai"
