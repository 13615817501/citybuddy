"""意图提取的请求/响应模型（Pydantic v2）。

对应端点：`POST /api/v1/discovery/intent`。
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class IntentRequest(BaseModel):
    """意图提取请求。"""

    query: str = Field(min_length=1, max_length=200)
    #: 允许的类别取值（模型只能从中选），由调用方（apps/api）给出。
    known_categories: list[str] = Field(default_factory=list, max_length=50)
    #: 允许的区域取值。
    known_districts: list[str] = Field(default_factory=list, max_length=100)


class IntentResult(BaseModel):
    """提取出的结构化意图。

    `categories` 是 **AND** 语义 —— 数组里的每个类别都要满足。
    """

    categories: list[str] = Field(default_factory=list)
    district: str | None = None
    #: 预算上限（分）。没有硬数字时为 None —— 不猜。
    budget_cents: int | None = Field(default=None, ge=0)
    #: ISO8601 时间。无信息时为 None。
    earliest_at: str | None = None
    latest_at: str | None = None


class IntentResponse(BaseModel):
    """意图提取响应。`source` 说明结果来自模型还是规则降级。"""

    intent: IntentResult
    source: Literal["llm", "rules"] = "llm"
    degraded: bool = False
