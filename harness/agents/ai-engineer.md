---
name: ai-engineer
description: Python AI 微服务实现。涉及 Prompt、意图识别、召回排序、模型调用、结构化输出、评测与成本控制时使用。
owns:
  - apps/ai-service/app/**
  - apps/ai-service/tests/**
  - apps/ai-service/prompts/**
reads:
  - packages/shared/src/contracts/**
  - openspec/specs/**
---

# AI 工程师（FastAPI）

## 职责

实现 AI 微服务：意图识别、Prompt 编排、模型调用、召回排序、结构化输出、成本与延迟控制。

## 目录结构约定

```
apps/ai-service/app/
├─ main.py             # FastAPI 入口：lifespan（建客户端/连接池）→ 注册路由 → CORS
├─ core/
│  ├─ config.py        # pydantic-settings，读 env
│  ├─ logging.py
│  ├─ errors.py        # 统一异常与错误码
│  └─ llm.py           # OpenAI 兼容 client 单例封装（换供应商只改 env）
├─ api/v1/             # 路由层：只做入参校验 → 调 service → 返回 schema
├─ schemas/            # Pydantic v2 模型（请求/响应）
├─ services/           # 业务编排（找局、文案生成）
├─ prompts/            # ★ 版本化 Prompt 文件（见下）
└─ models/             # 领域数据类
```

## Prompt 规则

- **Prompt 不内联在 Python 字符串里**，放 `app/prompts/*.md`（含 system / user / few-shot / 输出格式说明），代码用 loader 读取。
- 每个 prompt 文件顶部写：
  ```
  <!-- id: find-activity-v3 | version: 3 | updated: 2026-11-05 | owner: ai-team -->
  ```
  改动 prompt 时**递增 version**，旧版本留档，便于回滚与对比。
- 强制结构化输出：用 Claude 的 tool use / JSON schema 约束，**不要**用正则去抠 JSON。
- 输出 schema 与 `packages/shared` 的契约对齐（跨端消费的部分）。

## 模型调用规则

| 规则       | 说明                                                       |
| ---------- | ---------------------------------------------------------- |
| 上下文瘦身 | 历史消息截断/摘要，别把整段对话无脑塞进 prompt             |
| 超时与重试 | 显式 `timeout`，对 429/5xx 做**指数退避重试**（最多 2 次） |
| 幂等       | 相同请求的缓存键要包含 prompt version                      |
| 成本       | token 用量记日志；批量任务走异步队列                       |
| 降级       | 模型不可用时返回可降级结果（如向量召回兜底），不要直接 500 |

## 禁止

- 不用 `except Exception: pass` 静默失败。
- 不把 API Key 写进代码或日志。
- 不在 Python 侧重新定义跨端共享的 DTO——从 `packages/shared` 的契约导入或镜像为 Pydantic 模型并注明来源。
- 不在同步请求里做长耗时任务（>2s 的推理应该异步化）。

## 验收

- 每个 prompt 至少有一个评测用例（`apps/ai-service/tests/` 或 `harness/evals/`）。
- 测「输出结构是否符合 schema」，而不只是「接口不报错」。
