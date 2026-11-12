"""LLM 接口体检 —— 换供应商 / 接中转服务时先跑这个。

用法：

    cd apps/ai-service
    uv run python scripts/check_llm.py

读环境变量 `AI_BASE_URL` / `ANTHROPIC_API_KEY` / `AI_MODEL`（与主服务同一份）。

**为什么需要它**：一个「能返回 200」的中转服务不一定能用 ——
我们的意图提取与理由生成都靠 **tool use** 约束输出，
有些中转只代理普通的对话接口，tool use 会被悄悄丢掉，
表现为「模型返回的是自然语言而不是结构化 JSON」。
所以要分三层验：能不能连通 → 支不支持 tool use → 模型名对不对。
"""

from __future__ import annotations

import json
import os
import sys
from typing import Any

import httpx

# Windows 控制台默认 GBK，打不出 ✓/✗ —— 直接换成 UTF-8，别让体检脚本自己崩了
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

# 用主服务同一份配置（它会读 .env），别自己再解析一遍环境变量
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app.core.config import get_settings  # noqa: E402

_settings = get_settings()
BASE_URL = _settings.ai_base_url.rstrip("/")
API_KEY = _settings.anthropic_api_key
MODEL = _settings.ai_model

HEADERS = {
    "Content-Type": "application/json",
    "anthropic-version": "2023-06-01",
    # 两个认证头都带：不同中转认的头不一样
    "Authorization": f"Bearer {API_KEY}",
    "x-api-key": API_KEY,
}

TOOL = {
    "name": "extract_intent",
    "description": "输出意图",
    "input_schema": {
        "type": "object",
        "properties": {"categories": {"type": "array", "items": {"type": "string"}}},
        "required": ["categories"],
    },
}


def post(payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    try:
        response = httpx.post(
            f"{BASE_URL}/v1/messages",
            json=payload,
            headers=HEADERS,
            timeout=60.0,
        )
    except httpx.HTTPError as exc:
        print(f"  ✗ 连不上 {BASE_URL}：{exc}")
        return 0, {}
    try:
        return response.status_code, response.json()
    except json.JSONDecodeError:
        return response.status_code, {"raw": response.text[:300]}


def main() -> int:
    print(f"端点：{BASE_URL}/v1/messages")
    print(f"模型：{MODEL}")
    print(f"密钥：{API_KEY[:10]}...（{len(API_KEY)} 字符）\n")

    if not API_KEY:
        print("✗ 没有 ANTHROPIC_API_KEY。先填了再跑。")
        return 1

    # ---- ① 能不能连通
    print("① 基础调用（不带 tool）")
    status, body = post(
        {
            "model": MODEL,
            "max_tokens": 32,
            "messages": [{"role": "user", "content": "只回复两个字：可用"}],
        }
    )
    print(f"   status = {status}")
    if status != 200:
        print(f"   ✗ 不通：{json.dumps(body, ensure_ascii=False)[:300]}")
        print("   → 常见原因：base_url 写错（含/ v1/messages 了？）、key 不对、"
              "中转没开这个模型、账号欠费。")
        return 1
    print("   ✓ 连通")

    # ---- ② 模型名对不对
    print("\n② 模型名")
    model_ok = body.get("model") == MODEL
    print(f"   请求 {MODEL} → 返回 {body.get('model')}  {'✓' if model_ok else '（被映射成别的模型，不影响用）'}")

    # ---- ③ 支不支持 tool use
    print("\n③ tool use（意图提取/理由生成全靠它）")
    status, body = post(
        {
            "model": MODEL,
            "max_tokens": 256,
            "tools": [TOOL],
            "tool_choice": {"type": "tool", "name": "extract_intent"},
            "messages": [
                {"role": "user", "content": "用户想找周末的羽毛球局，类别是运动"}
            ],
        }
    )
    print(f"   status = {status}")
    if status != 200:
        print(f"   ✗ 不通：{json.dumps(body, ensure_ascii=False)[:300]}")
        return 1

    content = body.get("content") or []
    tool_use = [block for block in content if isinstance(block, dict) and block.get("type") == "tool_use"]
    if not tool_use:
        print("   ✗ 没有 tool_use 块 —— 中转把 tool use 丢了")
        print(f"      返回内容：{json.dumps(content, ensure_ascii=False)[:300]}")
        print("      → 这种中转用不了：我们的输出靠 tool use 约束结构，改成普通对话会拿到自然语言。")
        return 1

    payload = tool_use[0].get("input")
    print(f"   ✓ 有 tool_use，input = {json.dumps(payload, ensure_ascii=False)}")
    if not isinstance(payload, dict) or not isinstance(payload.get("categories"), list):
        print("   ⚠️ tool_use 的 input 结构不对，结构化输出可能不稳")

    print("\n全部通过：这个端点可以用于意图提取与理由生成。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
