# scripts/dev/

本地开发辅助。

## 启动全部服务

```bash
pnpm dev        # Node 侧（api / admin / app）并行
pnpm dev:ai     # Python 侧，另开终端
```

`pnpm dev` 使用 pnpm 的 `--parallel` 过滤能力，无需额外编排工具。

## 端口

| 服务 | 端口 | 环境变量 |
|---|---|---|
| api | 3000 | `API_PORT` |
| admin | 3001 | `ADMIN_PORT` |
| app (H5) | 5173 | Vite 配置 |
| ai-service | 8000 | `AI_SERVICE_PORT` |

## 常用排查

```bash
# 看谁占了端口（Windows）
netstat -ano | findstr :3000

# 看容器状态
docker compose ps
docker compose logs -f postgres
```
