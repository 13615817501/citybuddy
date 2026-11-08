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
    1. `AI_SERVICE_API_KEY` 要**置空**而不是删除 —— pydantic-settings 里
       dotenv 文件的优先级低于环境变量，删掉环境变量的话根目录 `.env`
       里的值会漏进来，端点测试就全变 401。
    2. 要清 `get_settings` 的缓存 —— `app/main.py` 在 import 期就调了
       `create_app()`，那时的配置已经被 lru_cache 记住了。
    """
    for key in (
        "ANTHROPIC_API_KEY",
        "NODE_ENV",
    ):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("NODE_ENV", "test")
    monkeypatch.setenv("AI_SERVICE_API_KEY", "")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()
