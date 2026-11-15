"""LLM 接口体检 —— 换供应商 / 接中转服务时先跑这个。

用法：

    cd apps/ai-service
    uv run python scripts/check_llm.py

读环境变量 `OPENAI_BASE_URL` / `OPENAI_API_KEY` / `OPENAI_MODEL`（与主服务同一份）。

**为什么需要它**：一个「能返回 200」的中转服务不一定能用 ——
我们的意图提取与理由生成都靠 **function calling** 约束输出，
有些兼容实现只代理普通的对话接口，function calling 会被悄悄丢掉，
表现为「模型返回的是自然语言而不是结构化 JSON」。
所以要分三层验：能不能连通 → 支不支持 function calling → 模型名对不对。
"""

from __future__ import annotations

import contextlib
import json
import os
import sys
from typing import Any

import httpx

# Windows 控制台默认 GBK，打不出 ✓/✗ —— 直接换成 UTF-8，别让体检脚本自己崩了
for _stream in (sys.stdout, sys.stderr):
    with contextlib.suppress(AttributeError, ValueError):
        _stream.reconfigure(encoding="utf-8", errors="replace")

# 用主服务同一份配置（它会读 .env），别自己再解析一遍环境变量
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app.core.config import get_settings  # noqa: E402

_settings = get_settings()
BASE_URL = _settings.openai_base_url.rstrip("/")
API_KEY = _settings.openai_api_key
MODEL = _settings.openai_model

HEADERS = {
    "Content-Type": "application/json",
    "Authorization": f"Bearer {API_KEY}",
}
URL = f"{BASE_URL}/chat/completions"

TOOL = {
    "type": "function",
    "function": {
        "name": "extract_intent",
        "description": "输出意图",
        "parameters": {
            "type": "object",
            "properties": {"categories": {"type": "array", "items": {"type": "string"}}},
            "required": ["categories"],
        },
    },
}


def post(payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    try:
        response = httpx.post(URL, json=payload, headers=HEADERS, timeout=60.0)
    except httpx.HTTPError as exc:
        print(f"  ✗ 连不上 {URL}：{exc}")
        return 0, {}
    try:
        return response.status_code, response.json()
    except json.JSONDecodeError:
        return response.status_code, {"raw": response.text[:300]}


def main() -> int:
    print(f"端点：{URL}")
    print(f"模型：{MODEL}")
    print(f"密钥：{API_KEY[:10]}...（{len(API_KEY)} 字符）\n")

    if not API_KEY:
        print("✗ 没有 OPENAI_API_KEY。先填了再跑。")
        return 1

    # ---- ① 能不能连通
    print("① 基础调用（system + user，不带 tools）")
    status, body = post(
        {
            "model": MODEL,
            "max_tokens": 64,
            "messages": [
                {"role": "system", "content": "你是助手。"},
                {"role": "user", "content": "只回复四个字：可用"},
            ],
        }
    )
    print(f"   status = {status}")
    if status != 200:
        print(f"   ✗ 不通：{json.dumps(body, ensure_ascii=False)[:300]}")
        print(
            "   → 常见原因：base_url 写错（多写了 /chat/completions）、key 不对、"
            "中转没开这个模型、账号欠费。"
        )
        return 1
    content = (body.get("choices") or [{}])[0].get("message", {}).get("content")
    print(f"   ✓ 连通，content = {content!r}")
    print(f"   usage = {json.dumps(body.get('usage'), ensure_ascii=False)}")

    # ---- ② 模型名对不对
    print("\n② 模型名")
    model_ok = body.get("model") == MODEL
    print(
        f"   请求 {MODEL} → 返回 {body.get('model')}  "
        f"{'✓' if model_ok else '（被映射成别的模型，不影响用）'}"
    )

    # ---- ③ 支不支持 function calling
    print("\n③ function calling（意图提取/理由生成全靠它）")
    status, body = post(
        {
            "model": MODEL,
            "max_tokens": 256,
            "tools": [TOOL],
            "tool_choice": {"type": "function", "function": {"name": "extract_intent"}},
            "messages": [{"role": "user", "content": "用户想找周末的羽毛球局，类别是运动"}],
        }
    )
    print(f"   status = {status}")
    if status != 200:
        print(f"   ✗ 不通：{json.dumps(body, ensure_ascii=False)[:300]}")
        return 1

    message = (body.get("choices") or [{}])[0].get("message", {})
    tool_calls = message.get("tool_calls") or []
    if not tool_calls:
        print("   ✗ 没有 tool_calls —— 这个端点把 function calling 丢了")
        print(f"      返回内容：{message.get('content')!r}")
        print(
            "      → 这种端点用不了：我们的输出靠 function calling 约束结构，"
            "改成普通对话会拿到自然语言。"
        )
        return 1

    arguments = tool_calls[0].get("function", {}).get("arguments")
    print(f"   ✓ 有 tool_calls，arguments = {arguments!r}")
    try:
        payload = json.loads(arguments) if isinstance(arguments, str) else arguments
    except json.JSONDecodeError:
        payload = None
        print("   ⚠️ arguments 不是合法 JSON，结构化输出会不稳")
    if isinstance(payload, dict) and not isinstance(payload.get("categories"), list):
        print("   ⚠️ 参数结构不对，结构化输出可能不稳")

    print("\n全部通过：这个端点可以用于意图提取与理由生成。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
