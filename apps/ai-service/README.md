# @citybuddy/ai-service — AI 微服务

Python + FastAPI。**所有 LLM 调用只发生在这里**，业务后端通过 HTTP 调用本服务。

## 目录

```
app/
├─ main.py        FastAPI 入口（lifespan / CORS / 全局错误处理）
├─ core/          config / logging / errors / llm 客户端 / prompt 加载器
├─ api/v1/        路由：校验 → 调 service → 返回 schema
├─ schemas/       Pydantic v2 模型
├─ services/      业务编排（意图识别 + 三路召回 + 文案生成）
├─ prompts/       ★ 版本化 prompt 文件（改这里，不改代码）
└─ models/        领域数据类
```

## 开发

```bash
cd apps/ai-service
uv sync --all-extras
uv run uvicorn app.main:app --reload
uv run pytest
uv run ruff check .
uv run mypy app
```

## 关键约定

1. **Prompt 不内联在代码里**：放 `app/prompts/*.md`，头部带 `version:`，改动即递增。
2. **结构化输出用 tool use**：`DISCOVERY_TOOL` 定义 JSON schema，模型不返回就报错，不做正则兜底。
3. **降级是产品要求**：模型不可用 → 规则排序 + 明确标注 `engine="fallback"`，不返回 500。
4. **缓存键必须含 prompt version**，否则改 prompt 后命中旧缓存。
5. **不记录 PII 与 API Key**；日志只记 token 用量与延迟。
6. **三路召回打分要透传**（语义 / 标签 / 热度），供 B 端 AI 调试台排查。

## 接口

| 方法 | 路径                            | 说明                                           |
| ---- | ------------------------------- | ---------------------------------------------- |
| POST | `/api/v1/discovery`             | 自然语言找局（意图识别 + 三路召回 + 匹配理由） |
| POST | `/api/v1/discovery/copywriting` | AI 帮写活动文案                                |
| GET  | `/health`                       | 健康检查                                       |

服务间调用需带 `X-API-Key`（对应 `AI_SERVICE_API_KEY`）。
