"""活动相关的请求/响应模型（Pydantic v2）。

API 边界一律用模型，不使用裸 dict。
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

ActivityCategory = Literal["sports", "food", "outdoor", "culture", "boardgame", "study", "other"]


class CopywritingRequest(BaseModel):
    """AI 帮写活动文案请求。"""

    title: str = Field(min_length=1, max_length=60)
    #: 用户已写的描述 —— **帮写失败时原样回显**（规格：AI 不可用时保留用户输入）
    description: str = Field(default="", max_length=2000)
    category: ActivityCategory = "other"
    city: str = Field(default="", max_length=50)
    scheduled_at: str = ""
    #: 下限 3 = **平台成局门槛**（报名满 3 人才记为成局），与 TS 契约的
    #: `MinActivityCapacity` 同口径；Python 侧没法 import 那个常量，所以这里写死 3，
    #: 改门槛时两处一起改（apps/api 的 DTO 会先拦一道）。
    capacity: int = Field(default=10, ge=3)
    fee_cents: int | None = Field(default=None, ge=0)
    extra_notes: str = Field(default="", max_length=1000)


class CopywritingResponse(BaseModel):
    title: str
    description: str
    tags: list[str] = Field(default_factory=list)
    engine: Literal["ai", "fallback"] = "ai"
    # ⚠️ **降级标记**：跨端契约里有这个字段（CopywritingResponseSchema），
    # 之前 Python 侧漏了 ⇒ 调用方（API）只能看到 engine、看不到 degraded。
    degraded: bool = False
