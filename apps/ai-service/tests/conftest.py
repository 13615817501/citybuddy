"""pytest 全局 fixture。"""

import sys
from pathlib import Path

import pytest

# 让测试能 import app 包
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


@pytest.fixture(autouse=True)
def _isolated_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """测试期间不读开发者本地的 .env，避免互相污染。"""
    for key in (
        "ANTHROPIC_API_KEY",
        "AI_SERVICE_API_KEY",
        "NODE_ENV",
    ):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("NODE_ENV", "test")
