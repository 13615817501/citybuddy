"""FastAPI 入口。"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.logging import configure_logging, get_logger

logger = get_logger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    configure_logging(settings.log_level)
    logger.info(
        "service.starting",
        env=settings.environment,
        model=settings.openai_model,
    )
    yield
    logger.info("service.stopped")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],  # TODO(spec): 生产环境改为白名单
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(api_router, prefix="/api/v1")

    @app.get("/health", tags=["health"])
    async def health() -> dict[str, str]:
        return {"status": "ok", "service": settings.app_name}

    @app.exception_handler(AppError)
    async def handle_app_error(_: object, exc: AppError) -> JSONResponse:
        # 必须返回 **Response 对象**，不能返回 (status, body) 元组 ——
        # Starlette 会把元组当响应体去调用，抛
        # `TypeError: 'tuple' object is not callable`，
        # 于是真正的业务错误被自己的异常处理器吃掉，只剩一个 500。
        return JSONResponse(status_code=exc.status_code, content=exc.to_dict())

    return app


app = create_app()
