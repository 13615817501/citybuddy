"""统一错误类型与错误码。

错误码格式：大写下划线，与业务后端 `packages/shared` 保持一致。
"""

from typing import Any


class AppError(Exception):
    """所有业务异常的基类。"""

    code: str = "INTERNAL_ERROR"
    status_code: int = 500

    def __init__(self, message: str, details: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details or {}

    def to_dict(self) -> dict[str, Any]:
        return {
            "error": {
                "code": self.code,
                "message": self.message,
                "details": self.details,
            }
        }


class ValidationError(AppError):
    code = "VALIDATION_ERROR"
    status_code = 422


class UnauthorizedError(AppError):
    code = "UNAUTHORIZED"
    status_code = 401


class UpstreamError(AppError):
    """上游（模型服务）不可用。**重试有意义**（限流、5xx、网络抖动）。"""

    code = "UPSTREAM_UNAVAILABLE"
    status_code = 503
    #: 重试策略看这个标记：401/403 这类重试再多次也没用
    retryable: bool = True


class UpstreamFatalError(UpstreamError):
    """上游明确拒绝了请求（401/403/400…）—— **重试没有意义，但同样要能降级**。

    为什么单独一类：认证失败、模型名写错这类错误**不是**临时故障，
    重试三次只是浪费三倍时间与 token。
    但它**仍然是「AI 不可用」** —— 产品上必须走降级路径（规则版意图 + 规则文案），
    而不是 500。

    继承 `UpstreamError` 是为了让它被现有的
    `except (UpstreamError, ...)` 一并接住 —— 降级路径不需要为它多写一个分支。
    """

    retryable = False


class AIUnavailableError(AppError):
    """AI 能力不可用（用于触发降级路径）。"""

    code = "AI_UNAVAILABLE"
    status_code = 503
