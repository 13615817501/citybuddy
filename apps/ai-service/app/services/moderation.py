"""合规判定服务（语义层）。

**这个服务只回答「这段内容 / 这张图违规吗」，不决定「拦不拦」**——
拦截口径（词库、错误码、降级时放不放行）在业务后端 `apps/api`。
这样切分的原因见 change 的 design.md D1：规则层必须在业务后端，
才有「AI 挂了也拦得住」的确定性。

**降级的表达方式**：模型不可用时返回 `available=False`（而不是把失败伪装成 `pass`）。
调用方据此知道「语义层缺席」，可以按自己的口径降级 ——
业务后端的口径是「规则层命中仍拒绝，未命中放行并记录降级」。
"""

from __future__ import annotations

import json
from typing import Any

from app.core.config import Settings, get_settings
from app.core.errors import AIUnavailableError, UpstreamError
from app.core.llm import LLMClient
from app.core.logging import get_logger
from app.core.parsing import strip_json_fence
from app.core.prompts import load_prompt
from app.schemas.moderation import (
    ImageModerationRequest,
    ModerationResponse,
    TextModerationRequest,
)

logger = get_logger(__name__)

TEXT_MODERATION_PROMPT_NAME = "moderate-activity-text"
COVER_MODERATION_PROMPT_NAME = "moderate-cover-image"

#: 模型给出的违规分类里，只认这些 —— 其余一律归到 `other`。
ALLOWED_CATEGORIES = frozenset({"porn", "gamble", "drug", "traffic", "other"})


class ModerationService:
    """文本与封面图的合规语义判定。"""

    def __init__(
        self,
        llm: LLMClient | None = None,
        settings: Settings | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._llm = llm or LLMClient(self._settings)

    async def moderate_text(self, req: TextModerationRequest) -> ModerationResponse:
        """判定活动文案。"""
        try:
            system = load_prompt(TEXT_MODERATION_PROMPT_NAME)
            response = await self._llm.create_message(
                system=system,
                user_content=json.dumps(req.model_dump(), ensure_ascii=False),
            )
            return self._parse(self._llm.extract_text(response))
        except (UpstreamError, AIUnavailableError, json.JSONDecodeError) as exc:
            logger.warning("ai.moderation.text-degraded", error=str(exc))
            return self._degraded()

    async def moderate_image(self, req: ImageModerationRequest) -> ModerationResponse:
        """判定封面图。图片以 base64 内联，走多模态内容块。"""
        data_url = f"data:{req.content_type};base64,{req.image_base64}"
        blocks: list[dict[str, Any]] = [
            {
                "type": "text",
                "text": (
                    "这是用户发起的活动的封面图。\n"
                    f"活动标题：{req.title or '(未提供)'}\n"
                    "请判定下面这张封面图是否违规。"
                ),
            },
            {"type": "image_url", "image_url": {"url": data_url}},
        ]
        try:
            system = load_prompt(COVER_MODERATION_PROMPT_NAME)
            response = await self._llm.create_message(
                system=system,
                content_blocks=blocks,
            )
            return self._parse(self._llm.extract_text(response))
        except (UpstreamError, AIUnavailableError, json.JSONDecodeError) as exc:
            logger.warning("ai.moderation.image-degraded", error=str(exc))
            return self._degraded()

    # ------------------------------------------------------------ 解析

    def _parse(self, text: str) -> ModerationResponse:
        """解析模型返回的 JSON。

        模型被要求「只输出 JSON」，但经常自带 ```json 围栏 —— 先剥围栏再解析。
        解析不了就当降级（`available=False`），**不猜**。
        """
        data = json.loads(strip_json_fence(text))
        if not isinstance(data, dict):
            raise json.JSONDecodeError("模型返回的不是 JSON 对象", text, 0)

        verdict = str(data.get("verdict", "pass")).lower()
        if verdict not in ("pass", "reject"):
            raise json.JSONDecodeError(f"verdict 取值不合法: {verdict}", text, 0)

        categories = [
            category if category in ALLOWED_CATEGORIES else "other"
            for category in (str(c) for c in data.get("categories", []))
        ]
        reasons = [str(reason) for reason in data.get("reasons", [])]
        return ModerationResponse(
            verdict=verdict,
            categories=categories,
            reasons=reasons,
            available=True,
        )

    def _degraded(self) -> ModerationResponse:
        """语义层缺席时的结论。

        **`verdict` 是 `pass` 但 `available` 是 `False`** ——
        「没查出来」不等于「查过了没问题」，这两件事必须能被分别表达。
        """
        return ModerationResponse(
            verdict="pass",
            categories=[],
            reasons=["语义判定不可用，本次未做判定"],
            available=False,
        )
