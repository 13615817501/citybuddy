# Docker 镜像

| 目录/文件 | 用途 |
|---|---|
| `apps/api/Dockerfile` | 业务后端镜像（多阶段：build → runner） |
| `apps/ai-service/Dockerfile` | AI 微服务镜像 |
| `infra/docker/admin.Dockerfile` | B 端后台镜像 |

## 本地基础设施

`docker-compose.yml`（仓库根）提供：PostgreSQL / Redis / MinIO / MailHog。

## 镜像约定

- 多阶段构建，运行阶段用非 root 用户。
- 不在镜像里放密钥；运行时用环境变量注入。
- 依赖层先复制 `package.json` 再 `install`，利用 Docker 层缓存。
- 镜像 tag 用 `git sha`，不要用 `latest`。

## 构建

```bash
docker build -f apps/api/Dockerfile -t citybuddy/api:local .
docker build -f apps/ai-service/Dockerfile -t citybuddy/ai-service:local .
```
