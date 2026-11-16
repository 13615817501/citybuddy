"""合规判定端点测试（走真实的 FastAPI 应用）。

确认三件事：
1. 路由与出入参形状对得上；
2. `X-API-Key` 鉴权生效；
3. 模型不可用时端点仍返回 200 + `available=false`，而不是 500。
"""

from __future__ import annotations

import base64
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_moderation_service
from app.core.config import get_settings
from app.core.errors import UpstreamError
from app.main import create_app
from app.schemas.moderation import ModerationResponse
from app.services.moderation import ModerationService


class FakeLLM:
    def __init__(self, payload: str | None = None, error: Exception | None = None) -> None:
        self.payload = payload
        self.error = error

    async def create_message(self, **_: Any) -> object:
        if self.error:
            raise self.error
        return object()

    def extract_text(self, response: object) -> str:
        return self.payload or ""


@pytest.fixture
def client() -> TestClient:
    return TestClient(create_app())


def _service(payload: str | None = None, error: Exception | None = None) -> ModerationService:
    return ModerationService(llm=FakeLLM(payload=payload, error=error))  # type: ignore[arg-type]


def test_text_endpoint_returns_verdict(client: TestClient) -> None:
    client.app.dependency_overrides[get_moderation_service] = lambda: _service(
        payload='{"verdict": "reject", "categories": ["traffic"], "reasons": ["含微信号"]}'
    )

    response = client.post(
        "/api/v1/moderation/text",
        json={"title": "周六羽毛球局", "description": "加微信 abc123"},
    )

    assert response.status_code == 200
    body: dict[str, Any] = response.json()
    assert body["verdict"] == "reject"
    assert body["categories"] == ["traffic"]
    assert body["available"] is True


def test_text_endpoint_degrades_without_500(client: TestClient) -> None:
    """模型不可用 → 200 + `available=false`（降级），不是 500。"""
    client.app.dependency_overrides[get_moderation_service] = lambda: _service(
        error=UpstreamError("模型不可用")
    )

    response = client.post(
        "/api/v1/moderation/text",
        json={"title": "周六羽毛球局", "description": ""},
    )

    assert response.status_code == 200
    body: dict[str, Any] = response.json()
    assert body["available"] is False


def test_image_endpoint_accepts_base64(client: TestClient) -> None:
    client.app.dependency_overrides[get_moderation_service] = lambda: _service(
        payload='{"verdict": "pass"}'
    )
    raw = base64.b64encode(b"fake-image-bytes").decode()

    response = client.post(
        "/api/v1/moderation/image",
        json={"image_base64": raw, "content_type": "image/png", "title": "周六羽毛球局"},
    )

    assert response.status_code == 200
    body: dict[str, Any] = response.json()
    assert body["verdict"] == "pass"


def test_image_endpoint_rejects_invalid_base64(client: TestClient) -> None:
    response = client.post(
        "/api/v1/moderation/image",
        json={"image_base64": "这不是 base64 !!!", "content_type": "image/png"},
    )

    assert response.status_code == 422


def test_moderation_requires_service_api_key(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """服务间鉴权生效 —— 这个端点会花钱调模型，不能裸奔。"""
    monkeypatch.setenv("AI_SERVICE_API_KEY", "secret")
    get_settings.cache_clear()

    response = client.post(
        "/api/v1/moderation/text",
        json={"title": "周六羽毛球局", "description": ""},
        headers={"X-API-Key": "wrong"},
    )

    assert response.status_code == 401


def test_response_model_is_shared() -> None:
    """响应形状由 Pydantic 模型定义 —— schema 与实现不会各说各话。"""
    assert set(ModerationResponse.model_fields) == {
        "verdict",
        "categories",
        "reasons",
        "available",
    }
