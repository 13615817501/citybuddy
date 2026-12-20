"""AI 帮写活动文案。

与找局链路无关，独立成服务：发局时的标题/描述/标签生成。
"""

from __future__ import annotations

import json

from app.core.config import Settings, get_settings
from app.core.errors import AIUnavailableError, UpstreamError
from app.core.llm import LLMClient
from app.core.logging import get_logger
from app.core.parsing import strip_json_fence
from app.core.prompts import load_prompt
from app.schemas.activity import CopywritingRequest, CopywritingResponse

logger = get_logger(__name__)

COPYWRITING_PROMPT_NAME = "write-activity-copy"


class CopywritingService:
    """活动文案生成服务。"""

    def __init__(
        self,
        llm: LLMClient | None = None,
        settings: Settings | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._llm = llm or LLMClient(self._settings)

    async def write_copy(self, req: CopywritingRequest) -> CopywritingResponse:
        try:
            system = load_prompt(COPYWRITING_PROMPT_NAME)
            response = await self._llm.create_message(
                system=system,
                user_content=json.dumps(req.model_dump(), ensure_ascii=False),
            )
            # 正文在 choices[0].message.content；模型常自带 ```json 围栏，先剥掉。
            text = strip_json_fence(self._llm.extract_text(response))
            data = json.loads(text)
            return CopywritingResponse(
                # 模型漏字段时**回落到用户输入**，而不是给出空标题 / 空描述
                title=str(data.get("title") or req.title),
                description=str(data.get("description") or req.description),
                tags=[str(tag) for tag in data.get("tags", [])][:10],
                engine="ai",
            )
        except (UpstreamError, AIUnavailableError, json.JSONDecodeError) as exc:
            logger.warning("ai.copywriting.degraded", error=str(exc))
            # **回显用户自己的输入，不编造**。
            # 规格要求「AI 不可用时保留用户输入」——
            # 之前这里回一句 "快来一起参加吧！"，那是**替用户编了一段他没写的文案**，
            # 用户不看 engine 字段就会直接发出去。
            # tags 同理：空数组（不猜），由调用方保留用户自己填的标签。
            return CopywritingResponse(
                title=req.title,
                description=req.description,
                tags=[],
                engine="fallback",
                # ⚠️ **明确标成降级** —— 不标的话调用方分不清
                # 「模型写的」和「回显的用户输入」。
                degraded=True,
            )
