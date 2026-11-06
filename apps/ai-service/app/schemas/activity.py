"""找局相关的请求/响应模型（Pydantic v2）。

API 边界一律用模型，不使用裸 dict。
"""

from typing import Literal

from pydantic import BaseModel, Field

ActivityCategory = Literal[
    "sports", "food", "outdoor", "culture", "boardgame", "study", "other"
]


class CandidateActivity(BaseModel):
    """候选活动。字段与 packages/shared 的 activity 契约对齐。"""

    activity_id: str
    title: str = Field(min_length=1, max_length=60)
    description: str = Field(default="", max_length=2000)
    category: ActivityCategory = "other"
    tags: list[str] = Field(default_factory=list)
    city: str = Field(default="", max_length=50)
    district: str | None = Field(default=None, max_length=50)
    scheduled_at: str = ""
    duration_minutes: int = Field(default=120, ge=15, le=1440)
    capacity: int = Field(default=10, ge=2)
    enrolled_count: int = Field(default=0, ge=0)
    fee_cents: int | None = Field(default=None, ge=0)
    is_official: bool = False
    host_credit_score: int = Field(default=60, ge=0, le=100)
    distance_m: int | None = Field(default=None, ge=0)


class DiscoveryRequest(BaseModel):
    """自然语言找局请求。"""

    query: str = Field(min_length=1, max_length=200)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    city: str | None = Field(default=None, max_length=50)
    limit: int = Field(default=10, ge=1, le=50)
    candidates: list[CandidateActivity] = Field(default_factory=list, max_length=500)


class MatchCandidate(BaseModel):
    """单个匹配结果。"""

    activity_id: str
    score: int = Field(ge=0, le=100)
    reason: str = Field(min_length=1, max_length=200)
    #: 三路召回的原始打分，供 B 端 AI 调试台查看
    recalls: dict[str, float] = Field(default_factory=dict)


class DiscoveryResponse(BaseModel):
    """找局结果。engine 字段说明结果来自 AI 还是降级规则。"""

    activities: list[MatchCandidate] = Field(default_factory=list)
    summary: str = ""
    engine: Literal["ai", "fallback"] = "ai"
    degraded: bool = False
    prompt_version: str | None = None
    latency_ms: int = Field(default=0, ge=0)


class CopywritingRequest(BaseModel):
    """AI 帮写活动文案。"""

    title: str = Field(min_length=1, max_length=60)
    category: ActivityCategory = "other"
    city: str = Field(default="", max_length=50)
    scheduled_at: str = ""
    capacity: int = Field(default=10, ge=2)
    fee_cents: int | None = Field(default=None, ge=0)
    extra_notes: str = Field(default="", max_length=1000)


class CopywritingResponse(BaseModel):
    title: str
    description: str
    tags: list[str] = Field(default_factory=list)
    engine: Literal["ai", "fallback"] = "ai"
