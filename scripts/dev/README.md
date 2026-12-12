# scripts/dev/

本地开发辅助。

## 启动全部服务

```bash
pnpm dev        # Node 侧（api / admin / app）并行
pnpm dev:ai     # Python 侧，另开终端
```

`pnpm dev` 使用 pnpm 的 `--parallel` 过滤能力，无需额外编排工具。

## 端口

| 服务       | 端口     | 环境变量                                            |
| ---------- | -------- | --------------------------------------------------- |
| api        | 3000     | `API_PORT`                                          |
| admin      | 3001     | `ADMIN_PORT`                                        |
| app (H5)   | 5173     | Vite 配置                                           |
| ai-service | **8765** | `AI_SERVICE_URL`（真正决定 api 连哪个地址的就是它） |

> ⚠️ **ai-service 是 8765，不是 8000** —— `pnpm dev:ai` 跑的是
> `uvicorn app.main:app --reload --port 8765`，评测脚本与 `docs/eval/report.md`
> 也都用 8765。根 `.env` 里的 `AI_SERVICE_PORT` **没有任何代码读它**（纯声明）。
> 曾经 api 的兜底默认值写的是 8000 → 连不上 AI 服务 → **整条 AI 链路静默降级**
> （意图走规则版、稠密通道缺席、理由回退文案），界面看上去「只是没那么准」。

## 常用排查

```bash
# 看谁占了端口（Windows）
netstat -ano | findstr :3000

# 看容器状态
docker compose ps
docker compose logs -f postgres
```
