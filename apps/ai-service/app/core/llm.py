"""OpenAI 兼容客户端封装。

职责：
- 单例客户端（连接复用）
- 统一超时与重试（429/5xx 指数退避）
- 统一结构化输出解析（function calling）

**为什么是 OpenAI 兼容而不是某一家**：意图提取与理由生成都靠**结构化输出**，
而「结构化输出」这件事在 OpenAI 兼容协议里有**标准形状**（function calling），
各家（中转、国产模型、私有部署）都照它实现 —— 于是换供应商只改三个环境变量，
代码一行不动。反过来，绑定某家的私有协议（Anthropic 的 tool use 块、
`x-api-key` 头）就等于把每一家都写进代码里。
"""

from __future__ import annotations

import json
from typing import Any, cast

from openai import AsyncOpenAI
from tenacity import (
    retry,
    retry_if_exception,
    stop_after_attempt,
    wait_exponential,
)

from app.core.config import Settings
from app.core.errors import UpstreamError, UpstreamFatalError
from app.core.logging import get_logger
from app.core.parsing import strip_json_fence

logger = get_logger(__name__)

# 需要重试的错误：限流与上游服务错误
RETRYABLE_STATUS = {429, 500, 502, 503, 504}


def _get(obj: Any, key: str, default: Any = None) -> Any:
    """同时支持 SDK 的 pydantic 对象与 dict（测试里的假响应常是 dict）。"""
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


class LLMClient:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        # 三个连接参数都**显式传**：SDK 虽然也会读 OPENAI_API_KEY / OPENAI_BASE_URL
        # 环境变量，但显式传进去才能保证「谁的 shell 里跑就调谁的网关」不会发生。
        #
        # **key 为空时给占位值**：OpenAI SDK 在**构造时**就要求 key 非空，
        # 缺了直接抛 `OpenAIError`。那会让「没配模型 key」从
        # 「请求时降级到规则版」（我们设计的降级路径）变成「**服务起不来**」——
        # 连 embedding 端点也一起没了。所以这里给个占位 key：
        # 请求照样发出去、被上游 401，然后照常转成可降级的错误。
        self._client = AsyncOpenAI(
            api_key=settings.openai_api_key or "not-configured",
            base_url=settings.openai_base_url,
            timeout=settings.ai_timeout_seconds,
            max_retries=settings.ai_max_retries,
        )

    @retry(
        # 只重试「重试有意义」的上游错误：429/5xx/网络抖动。
        # 401/403（key 无效、模型名写错）重试只是浪费三倍时间与 token。
        retry=retry_if_exception(lambda exc: isinstance(exc, UpstreamError) and exc.retryable),
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=1, min=1, max=8),
        reraise=True,
    )
    async def create_message(
        self,
        *,
        system: str,
        user_content: str = "",
        content_blocks: list[dict[str, Any]] | None = None,
        tools: list[dict[str, Any]] | None = None,
        max_tokens: int | None = None,
    ) -> Any:
        """发起一次模型调用。失败抛 UpstreamError，由上层决定降级。

        **system 提示词是 messages 里的第一条**（OpenAI 兼容协议没有独立的
        `system` 参数 —— Anthropic 那种「顶层 system 字段」是它自己家的形状）。

        `content_blocks` 传**内容块数组**时，用户消息的 `content` 变成数组
        （OpenAI 兼容协议的标准形状：`[{"type":"text"}, {"type":"image_url"}]`），
        用来做多模态调用（封面图合规判定）；此时 `user_content` 被它整体取代。
        **不传时 `content` 仍是字符串**，既有调用点行为完全不变。
        """
        messages: list[dict[str, Any]] = []
        if system:
            messages.append({"role": "system", "content": system})
        user_message_content: str | list[dict[str, Any]] = (
            content_blocks if content_blocks is not None else user_content
        )
        messages.append({"role": "user", "content": user_message_content})

        try:
            response = await self._client.chat.completions.create(
                model=self._settings.openai_model,
                max_tokens=max_tokens or self._settings.ai_max_tokens,
                messages=cast(Any, messages),
                # tools / tool_choice 的类型是 SDK 的 TypedDict 家族，
                # 我们用普通 dict 描述函数（换供应商时更容易改）—— 交给 SDK 前 cast 一下。
                tools=cast(Any, tools or None),
                # 只给一个工具时**强制**调用它 —— 结构化输出不能靠模型自愿。
                # （OpenAI 兼容协议的强制形状是 {"type":"function","function":{"name":...}}）
                tool_choice=cast(
                    Any,
                    (
                        {
                            "type": "function",
                            "function": {"name": tools[0]["function"]["name"]},
                        }
                        if tools and len(tools) == 1
                        else None
                    ),
                ),
            )
        except Exception as exc:  # 上游异常类型多样，统一转换
            status = getattr(exc, "status_code", None)
            if status is None or status in RETRYABLE_STATUS:
                raise UpstreamError("模型服务暂时不可用") from exc
            # 上游明确拒绝（401 认证失败 / 403 无权限 / 400 请求不合法 …）：
            # 重试没有意义，但**它仍然是「AI 不可用」** ——
            # 必须走降级路径（规则版意图 + 规则文案），不能变成 500。
            raise UpstreamFatalError(f"模型服务拒绝了请求（status={status}）") from exc

        usage = _get(response, "usage")
        logger.info(
            "llm.completed",
            model=self._settings.openai_model,
            input_tokens=_get(usage, "prompt_tokens", 0),
            output_tokens=_get(usage, "completion_tokens", 0),
        )
        return response

    @staticmethod
    def extract_text(response: Any) -> str:
        """取出模型返回的正文：`choices[0].message.content`。"""
        choices = _get(response, "choices") or []
        if not choices:
            raise UpstreamError("模型返回为空")
        content = _get(_get(choices[0], "message"), "content")
        if content is None:
            return ""
        return content if isinstance(content, str) else str(content)

    @staticmethod
    def extract_tool_input(response: Any, tool_name: str) -> dict[str, Any]:
        """从 function calling 结果里取出结构化输出。

        OpenAI 兼容形状：`choices[0].message.tool_calls[i].function.arguments`
        —— **arguments 是 JSON 字符串**，不是对象。

        兜底：有些兼容实现不返回 `tool_calls`，只把 JSON 写在正文里
        （我们强制了 tool_choice，但仍不排除供应商不实现 function calling）。
        这时从正文里捞 JSON —— 捞不到就抛错，由上层降级。
        """
        choices = _get(response, "choices") or []
        if not choices:
            raise UpstreamError("模型返回为空")
        message = _get(choices[0], "message")

        for call in _get(message, "tool_calls") or []:
            function = _get(call, "function")
            if _get(function, "name") != tool_name:
                continue
            arguments = _get(function, "arguments")
            if isinstance(arguments, dict):
                return arguments
            if isinstance(arguments, str):
                try:
                    parsed = json.loads(arguments)
                except json.JSONDecodeError as exc:
                    raise UpstreamError(f"模型返回的 {tool_name} 参数不是合法 JSON") from exc
                if isinstance(parsed, dict):
                    return parsed

        text = strip_json_fence(LLMClient.extract_text(response))
        if text.startswith("{"):
            try:
                parsed = json.loads(text)
            except json.JSONDecodeError:
                parsed = None
            if isinstance(parsed, dict):
                logger.warning("llm.tool-call-fallback-to-content", tool=tool_name)
                return parsed

        raise UpstreamError(f"模型未返回 {tool_name} 结构化结果")
