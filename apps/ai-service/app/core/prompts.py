"""Prompt 加载器。

Prompt 一律来自 `app/prompts/*.md` 文件，不内联在 Python 代码里。
文件头部带版本元信息，缓存键必须包含它（见 services/matching.py）。
"""

from functools import lru_cache
from pathlib import Path

from app.core.errors import ValidationError

PROMPT_DIR = Path(__file__).resolve().parent.parent / "prompts"


@lru_cache(maxsize=64)
def load_prompt(name: str) -> str:
    """读取 prompt 文件内容（带缓存）。"""
    path = PROMPT_DIR / f"{name}.md"
    if not path.is_file():
        raise ValidationError(f"prompt 文件不存在: {name}")
    return path.read_text(encoding="utf-8")


@lru_cache(maxsize=64)
def prompt_version(name: str) -> str:
    """读取 prompt 版本，用于缓存键与日志。"""
    text = load_prompt(name)
    for line in text.splitlines()[:5]:
        if "version:" in line:
            return line.split("version:")[1].strip().split("|")[0].strip()
    return "unknown"
