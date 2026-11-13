"""Anthropic 客户端封装。

职责：
- 单例客户端（连接复用）
- 统一超时与重试（429/5xx 指数退避）
- 统一结构化输出解析（tool use）
"""

from typing import Any, cast

from anthropic import AsyncAnthropic
from tenacity import (
    retry,
    retry_if_exception,
    stop_after_attempt,
    wait_exponential,
)

from app.core.config import Settings
from app.core.errors import UpstreamError, UpstreamFatalError
from app.core.logging import get_logger

logger = get_logger(__name__)

# 需要重试的错误：限流与上游服务错误
RETRYABLE_STATUS = {429, 500, 502, 503, 504}


class LLMClient:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client = AsyncAnthropic(
            api_key=settings.anthropic_api_key,
            # 必须显式给 base_url —— SDK 会自动读环境变量 `ANTHROPIC_BASE_URL`，
            # 那是**进程的环境**，不是我们的配置。谁的 shell 里跑就调谁的网关。
            base_url=settings.ai_base_url,
            timeout=settings.ai_timeout_seconds,
            max_retries=settings.ai_max_retries,
            # 两个认证头都带 ——
            # SDK 2.x 把 api_key 发成 `Authorization: Bearer <key>`，
            # 而中转服务（以及 Anthropic 的经典用法）认的是 `x-api-key`。
            # 同一个 key 带两个头，对哪类中转都兼容。
            **(
                {"default_headers": {"x-api-key": settings.anthropic_api_key}}
                if settings.anthropic_api_key
                else {}
            ),
        )

    @retry(
        # 只重试「重试有意义」的上游错误：429/5xx/网络抖动。
        # 401/403（key 无效、模型名写错）重试只是浪费三倍时间与 token。
        retry=retry_if_exception(
            lambda exc: isinstance(exc, UpstreamError) and exc.retryable
        ),
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=1, min=1, max=8),
        reraise=True,
    )
    async def create_message(
        self,
        *,
        system: str,
        user_content: str,
        tools: list[dict[str, Any]] | None = None,
        max_tokens: int | None = None,
    ) -> Any:
        """发起一次模型调用。失败抛 UpstreamError，由上层决定降级。"""
        try:
            response = await self._client.messages.create(
                model=self._settings.ai_model,
                max_tokens=max_tokens or self._settings.ai_max_tokens,
                system=system,
                messages=[{"role": "user", "content": user_content}],
                tools=cast(Any, tools or []),
            )
        except Exception as exc:  # 上游异常类型多样，统一转换
            status = getattr(exc, "status_code", None)
            if status is None or status in RETRYABLE_STATUS:
                raise UpstreamError("模型服务暂时不可用") from exc
            # 上游明确拒绝（401 认证失败 / 403 无权限 / 400 请求不合法 …）：
            # 重试没有意义，但**它仍然是「AI 不可用」** ——
            # 必须走降级路径（规则版意图 + 规则文案），不能变成 500。
            raise UpstreamFatalError(
                f"模型服务拒绝了请求（status={status}）"
            ) from exc

        logger.info(
            "llm.completed",
            model=self._settings.ai_model,
            input_tokens=getattr(getattr(response, "usage", None), "input_tokens", 0),
            output_tokens=getattr(getattr(response, "usage", None), "output_tokens", 0),
        )
        return response

    @staticmethod
    def extract_tool_input(response: Any, tool_name: str) -> dict[str, Any]:
        """从 tool use 块里取出结构化输出。"""
        for block in getattr(response, "content", []) or []:
            if getattr(block, "type", None) == "tool_use" and block.name == tool_name:
                return dict(block.input)
        raise UpstreamError(f"模型未返回 {tool_name} 结构化结果")
