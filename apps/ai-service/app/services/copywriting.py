"""AI 帮写活动文案。

与找局链路无关，独立成服务：发局时的标题/描述/标签生成。
"""

from __future__ import annotations

import json

from app.core.config import Settings, get_settings
from app.core.errors import AIUnavailableError, UpstreamError
from app.core.llm import LLMClient
from app.core.logging import get_logger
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
            text = "".join(
                block.text
                for block in getattr(response, "content", []) or []
                if getattr(block, "type", None) == "text"
            )
            data = json.loads(text)
            return CopywritingResponse(
                title=str(data.get("title", req.title)),
                description=str(data.get("description", "")),
                tags=[str(tag) for tag in data.get("tags", [])][:10],
                engine="ai",
            )
        except (UpstreamError, AIUnavailableError, json.JSONDecodeError) as exc:
            logger.warning("ai.copywriting.degraded", error=str(exc))
            return CopywritingResponse(
                title=req.title,
                description=req.extra_notes or "快来一起参加吧！",
                tags=[req.category],
                engine="fallback",
            )
