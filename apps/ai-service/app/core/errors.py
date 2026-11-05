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
    """上游（模型服务）不可用。"""

    code = "UPSTREAM_UNAVAILABLE"
    status_code = 503


class AIUnavailableError(AppError):
    """AI 能力不可用（用于触发降级路径）。"""

    code = "AI_UNAVAILABLE"
    status_code = 503
