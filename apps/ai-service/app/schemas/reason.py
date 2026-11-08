"""理由生成的请求/响应模型（Pydantic v2）。

对应端点：`POST /api/v1/discovery/reason`。
"""

from __future__ import annotations

from pydantic import BaseModel, Field


class ReasonCandidate(BaseModel):
    """候选活动。字段与 `packages/shared` 的 activity 契约对齐（仅保留理由生成用到的）。"""

    activity_id: str
    title: str = Field(min_length=1, max_length=100)
    category: str = Field(default="other", max_length=30)
    tags: list[str] = Field(default_factory=list, max_length=20)
    district: str | None = Field(default=None, max_length=50)
    scheduled_at: str = ""
    fee_cents: int | None = Field(default=None, ge=0)
    distance_m: int | None = Field(default=None, ge=0)
    enrolled_count: int = Field(default=0, ge=0)
    host_credit_score: int = Field(default=60, ge=0, le=100)


class ReasonRequest(BaseModel):
    """理由生成请求。"""

    query: str = Field(min_length=1, max_length=200)
    candidates: list[ReasonCandidate] = Field(default_factory=list, max_length=100)


class ActivityReason(BaseModel):
    """单条匹配理由。"""

    activity_id: str
    reason: str = Field(min_length=1, max_length=200)


class ReasonResponse(BaseModel):
    """理由生成响应。"""

    reasons: list[ActivityReason] = Field(default_factory=list)
    summary: str = ""
    degraded: bool = False
