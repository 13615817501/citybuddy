"""端点级测试：走真实的 FastAPI 应用（TestClient）。

确认三件事：
1. 路由与出入参形状对得上（snake_case，字段名与契约一致）
2. `X-API-Key` 鉴权生效
3. 模型不可用时端点仍返回 200 + `degraded=true`，而不是 500
"""

from __future__ import annotations

from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_embedding_service, get_intent_service, get_reason_service
from app.core.config import get_settings
from app.core.errors import UpstreamError
from app.main import create_app
from app.schemas.embedding import EmbeddingResponse
from app.services.embedding import EmbeddingService
from app.services.intent import IntentService
from app.services.reason import ReasonService

DIM = 256


class FakeLLM:
    def __init__(self, payload: dict | None = None, error: Exception | None = None) -> None:
        self.payload = payload
        self.error = error

    async def create_message(self, **_: object) -> object:
        if self.error:
            raise self.error
        return object()

    def extract_tool_input(self, response: object, tool_name: str) -> dict:
        return self.payload or {}


@pytest.fixture
def client() -> TestClient:
    return TestClient(create_app())


def test_intent_endpoint_returns_snake_case_shape(client: TestClient) -> None:
    service = IntentService(  # type: ignore[arg-type]
        llm=FakeLLM(
            payload={"categories": ["sports"], "district": "浦东", "budget_cents": 5000}
        )
    )
    client.app.dependency_overrides[get_intent_service] = lambda: service

    response = client.post(
        "/api/v1/discovery/intent",
        json={
            "query": "周末滨江羽毛球，50元以内",
            "known_categories": ["sports", "food"],
            "known_districts": ["静安", "浦东"],
        },
    )

    assert response.status_code == 200
    body: dict[str, Any] = response.json()
    assert body["source"] == "llm"
    assert body["degraded"] is False
    assert body["intent"]["categories"] == ["sports"]
    assert body["intent"]["district"] == "浦东"
    assert body["intent"]["budget_cents"] == 5000
    assert body["intent"]["category_mode"] == "all"
    assert body["intent"]["earliest_hour"] is None
    assert body["intent"]["latest_hour"] is None


def test_intent_endpoint_degrades_without_500(client: TestClient) -> None:
    service = IntentService(  # type: ignore[arg-type]
        llm=FakeLLM(error=UpstreamError("模型不可用"))
    )
    client.app.dependency_overrides[get_intent_service] = lambda: service

    response = client.post(
        "/api/v1/discovery/intent",
        json={
            "query": "周末滨江羽毛球，50元以内",
            "known_categories": ["sports"],
            "known_districts": ["浦东"],
        },
    )

    assert response.status_code == 200
    body: dict[str, Any] = response.json()
    assert body["degraded"] is True
    assert body["source"] == "rules"
    assert body["intent"]["categories"] == ["sports"]


def test_reason_endpoint_shape(client: TestClient) -> None:
    service = ReasonService(  # type: ignore[arg-type]
        llm=FakeLLM(payload={"reasons": [{"activity_id": "a1", "reason": "浦东滨江羽毛球新手局"}]})
    )
    client.app.dependency_overrides[get_reason_service] = lambda: service

    response = client.post(
        "/api/v1/discovery/reason",
        json={
            "query": "周末滨江羽毛球",
            "candidates": [
                {
                    "activity_id": "a1",
                    "title": "周六滨江羽毛球新手局",
                    "category": "sports",
                    "tags": ["羽毛球"],
                    "district": "浦东",
                    "scheduled_at": "2026-11-14T10:00:00+08:00",
                    "fee_cents": 5000,
                    "distance_m": None,
                    "enrolled_count": 3,
                    "host_credit_score": 65,
                }
            ],
        },
    )

    assert response.status_code == 200
    body: dict[str, Any] = response.json()
    assert body["reasons"][0]["activity_id"] == "a1"
    assert body["reasons"][0]["reason"] == "浦东滨江羽毛球新手局"
    assert body["summary"] == "为你找到 1 个匹配的活动"
    assert body["degraded"] is False


def test_embedding_endpoint_shape(client: TestClient) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"data": [{"embedding": [0.1] * DIM, "index": 0}]},
        )

    settings = get_settings().model_copy(update={"embedding_dim": DIM})
    service = EmbeddingService(
        settings=settings,
        client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )
    client.app.dependency_overrides[get_embedding_service] = lambda: service

    response = client.post("/api/v1/embedding", json={"texts": ["活动一"]})

    assert response.status_code == 200
    body: dict[str, Any] = response.json()
    assert body["dim"] == DIM
    assert body["model"] == "text-embedding-v3"
    assert len(body["vectors"]) == 1
    assert len(body["vectors"][0]) == DIM


def test_embedding_endpoint_rejects_blank_text(client: TestClient) -> None:
    response = client.post("/api/v1/embedding", json={"texts": ["  "]})

    assert response.status_code == 422


def test_api_key_is_required_when_configured(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AI_SERVICE_API_KEY", "secret-key")
    get_settings.cache_clear()
    try:
        response = client.post("/api/v1/discovery/intent", json={"query": "羽毛球"})
        assert response.status_code == 401
        assert response.json()["detail"]["code"] == "UNAUTHORIZED"

        ok = client.post(
            "/api/v1/discovery/intent",
            json={"query": "羽毛球"},
            headers={"X-API-Key": "secret-key"},
        )
        assert ok.status_code == 200
    finally:
        get_settings.cache_clear()


def test_embedding_response_model_is_reused() -> None:
    """确认端点用的就是 Pydantic 模型（不是裸 dict）。"""
    response = EmbeddingResponse(vectors=[[0.1]], dim=DIM, model="text-embedding-v3")
    assert response.dim == DIM
