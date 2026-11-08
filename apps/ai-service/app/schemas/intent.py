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

    `categories` 配合 `category_mode` 表达关系：默认 `all`（AND，每个类别都要满足），
    `any` 时任一类别满足即可（「吃饭或者喝咖啡」）。

    时间约束是**一天中的小时**（0-23），不是绝对时间点 —— 与 apps/api 的
    `retrieval/intent.ts` 保持一致。绝对时间点会把「未来的活动」全过滤掉，
    详见那边 `Intent.earliestHour` 的注释。
    """

    categories: list[str] = Field(default_factory=list)
    #: 类别之间的关系：all = 全部满足，any = 任一满足。
    category_mode: Literal["all", "any"] = "all"
    district: str | None = None
    #: 预算上限（分）。没有硬数字时为 None —— 不猜。
    budget_cents: int | None = Field(default=None, ge=0)
    #: 一天中的最早开始小时（含），0-23。无信息时为 None。
    earliest_hour: int | None = Field(default=None, ge=0, le=23)
    #: 一天中的最晚开始小时（含），0-23。无信息时为 None。
    latest_hour: int | None = Field(default=None, ge=0, le=23)


class IntentResponse(BaseModel):
    """意图提取响应。`source` 说明结果来自模型还是规则降级。"""

    intent: IntentResult
    source: Literal["llm", "rules"] = "llm"
    degraded: bool = False
