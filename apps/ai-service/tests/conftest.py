"""pytest 全局 fixture。"""

import sys
from pathlib import Path

import pytest

from app.core.config import get_settings

# 让测试能 import app 包
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


@pytest.fixture(autouse=True)
def _isolated_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """测试期间不读开发者本地的 .env，避免互相污染。

    两个要点：
    1. **删环境变量盖不住 `.env` 文件** —— pydantic-settings 里 dotenv 的优先级
       **高于默认值、低于环境变量**。所以「删除」只是让根目录 `.env` 的值漏进来
       （端点测试全变 401），要隔离必须**用环境变量盖住它**：
       `AI_SERVICE_API_KEY` 置空，模型与 embedding 的供应商变量给成无害值 ——
       根目录 `.env` 里就是真实的中转配置，漏进来等于让测试去调真上游。
    2. 要清 `get_settings` 的缓存 —— `app/main.py` 在 import 期就调了
       `create_app()`，那时的配置已经被 lru_cache 记住了。
    """
    for key in (
        "OPENAI_API_KEY",
        "OPENAI_BASE_URL",
        "OPENAI_MODEL",
        "EMBEDDING_API_KEY",
        "EMBEDDING_BASE_URL",
        "EMBEDDING_MODEL",
        "NODE_ENV",
    ):
        monkeypatch.delenv(key, raising=False)

    # 盖住根目录 `.env` 里的真实供应商配置（见上面第 1 点）。
    # 端点给成不可达地址：万一哪天有测试真的去调上游，它会立刻失败而不是悄悄花钱。
    monkeypatch.setenv("OPENAI_API_KEY", "")
    monkeypatch.setenv("OPENAI_BASE_URL", "http://localhost:9")
    monkeypatch.setenv("OPENAI_MODEL", "test-model")
    monkeypatch.setenv("EMBEDDING_API_KEY", "")
    monkeypatch.setenv("EMBEDDING_BASE_URL", "http://localhost:9")
    monkeypatch.setenv("EMBEDDING_MODEL", "text-embedding-v3")
    monkeypatch.setenv("NODE_ENV", "test")
    monkeypatch.setenv("AI_SERVICE_API_KEY", "")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()
