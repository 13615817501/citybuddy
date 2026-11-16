"""合规判定相关的请求 / 响应模型（Pydantic v2）。

API 边界一律用模型，不使用裸 dict。

**判定结果里的 `available` 是这个模块最要紧的一个字段**：
它表达「语义判定这一层到底跑没跑」。把它和 `verdict` 混在一起
（「不可用」被当成「通过」）会让调用方在 AI 挂掉时**误以为内容干净**——
所以「缺席」必须能被单独表达。
"""

from __future__ import annotations

import base64
import binascii
from typing import Literal

from pydantic import BaseModel, Field, field_validator

#: 判定结论。
ModerationVerdict = Literal["pass", "reject"]

#: 违规分类 —— 与 `packages/shared` 的 `SensitiveWord.category` 同一套取值。
ModerationCategory = Literal["porn", "gamble", "drug", "traffic", "other"]

#: 封面图允许的内容类型 —— 与 `packages/shared` 的 `CoverContentType` 一致。
COVER_CONTENT_TYPES = ("image/jpeg", "image/png", "image/webp")

#: base64 图片的最大长度。
#:
#: 封面图上限是 5 MiB（`CoverUploadMaxBytes`），base64 之后约 6.7 MB，
#: 这里留一点余量。**上限的作用是防止有人直接打这个端点传超大 body**。
MAX_IMAGE_BASE64_LENGTH = 8_000_000


class TextModerationRequest(BaseModel):
    """活动文案的合规判定请求。"""

    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=5000)
    tags: list[str] = Field(default_factory=list, max_length=20)


class ImageModerationRequest(BaseModel):
    """封面图的合规判定请求（图片走 base64 内联）。"""

    #: 图片的 base64（**不含** `data:image/png;base64,` 前缀）
    image_base64: str = Field(min_length=1, max_length=MAX_IMAGE_BASE64_LENGTH)
    content_type: str = Field(default="image/jpeg", max_length=100)
    #: 对象 key —— 只用于日志与报错定位，**不参与判定**
    cover_key: str = Field(default="", max_length=300)
    #: 活动标题 —— 作为判定语境（正常标题 + 违规封面图 = 违规）
    title: str = Field(default="", max_length=200)

    @field_validator("content_type")
    @classmethod
    def _validate_content_type(cls, value: str) -> str:
        if value not in COVER_CONTENT_TYPES:
            raise ValueError(f"content_type 只支持 {COVER_CONTENT_TYPES}")
        return value

    @field_validator("image_base64")
    @classmethod
    def _validate_base64(cls, value: str) -> str:
        """base64 必须真的能解码 —— 否则等于把一张不存在的图交给模型判定。"""
        try:
            base64.b64decode(value, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("image_base64 不是合法的 base64") from exc
        return value


class ModerationResponse(BaseModel):
    """合规判定结果（文本与封面图共用一个形状）。"""

    #: `pass` / `reject`
    verdict: ModerationVerdict = "pass"
    #: 命中的违规类型（`porn` / `gamble` / `drug` / `traffic` / `other`）
    categories: list[ModerationCategory] = Field(default_factory=list)
    #: 人类可读的命中说明（给运营看，也给日志用）
    reasons: list[str] = Field(default_factory=list)
    #: 语义判定这一层**是否真的跑了**。
    #: false = 模型不可用（调用方应按「降级」处理，而不是当成「内容干净」）。
    available: bool = True
