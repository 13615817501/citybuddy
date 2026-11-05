# Docker 镜像

| 目录/文件 | 用途 |
|---|---|
| `apps/api/Dockerfile` | 业务后端镜像（多阶段：build → runner） |
| `apps/ai-service/Dockerfile` | AI 微服务镜像 |
| `infra/docker/admin.Dockerfile` | B 端后台镜像 |

## 本地基础设施

`docker-compose.yml`（仓库根）提供：PostgreSQL / Redis / S3 对象存储 / MailHog。

## 关于对象存储为什么不是 MinIO

MinIO 官方镜像仓库（`minio/minio`）现已**授权受限**：匿名拉取一律返回
`denied: requested access to the resource is denied / unauthorized: authentication required`，
且各镜像加速器（daocloud / 1ms.run 等）因代理上游，同样继承该限制。

因此本地开发改用 `rclone/rclone` 的 `serve s3`：

| 项 | 值 |
|---|---|
| 镜像 | `rclone/rclone:latest`（公开可拉） |
| 端点 | `http://localhost:9000` |
| 凭证 | `testkey` / `testsecret`（`.env` 的 `S3_ACCESS_KEY` / `S3_SECRET_KEY`） |
| 寻址 | path-style（`S3_FORCE_PATH_STYLE=true`） |
| 持久化 | 命名卷 `s3data`，桶对应 `/data` 下的子目录 |

已实测与 AWS SDK 兼容（boto3 的 `create_bucket` / `put_object` / `get_object` /
`list_objects_v2` / 预签名 URL 均正常），生产环境仍建议用真正的 S3 或 MinIO。

若团队有可用的 Docker Hub 账号，`docker login` 后可直接改用 MinIO —— compose 里保留了注释版本。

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
