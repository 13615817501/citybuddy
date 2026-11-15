# Docker 镜像

| 目录/文件                       | 用途                                   |
| ------------------------------- | -------------------------------------- |
| `apps/api/Dockerfile`           | 业务后端镜像（多阶段：build → runner） |
| `apps/ai-service/Dockerfile`    | AI 微服务镜像                          |
| `infra/docker/admin.Dockerfile` | B 端后台镜像                           |

## 本地基础设施

`docker-compose.yml`（仓库根）提供：PostgreSQL / Redis / S3 对象存储 / MailHog。

## 关于对象存储镜像的说明

MinIO 官方镜像仓库（`minio/minio`）目前**授权受限**：匿名拉取一律返回
`denied: requested access to the resource is denied / unauthorized: authentication required`，
且各镜像加速器（daocloud / 1ms.run 等）因代理上游，同样继承该限制。

因此本地开发使用 **MinIO 官方发行版的第三方镜像代理源**：

| 项     | 值                                                                         |
| ------ | -------------------------------------------------------------------------- |
| 镜像   | `pgsty/minio:RELEASE.2026-02-14T12-00-00Z`                                 |
| 端点   | `http://localhost:9000`                                                    |
| 控制台 | `http://localhost:9001`                                                    |
| 凭证   | `minioadmin` / `minioadmin`（`.env` 的 `S3_ACCESS_KEY` / `S3_SECRET_KEY`） |
| 寻址   | path-style（`S3_FORCE_PATH_STYLE=true`）                                   |
| 持久化 | 命名卷 `miniodata`                                                         |

**为什么保留 MinIO 而不是换实现**：MinIO 与 AWS SDK 的兼容性已在本地实测通过
（`create_bucket` / `put_object` / `get_object` / `list_objects_v2` / 预签名 URL 均正常），
换成 rclone 的 `serve s3` 虽然也能拉取，但它只是借用了一个通用工具的 S3 协议实现，
**换镜像源比换实现更省事、也更接近生产形态**（生产就是 MinIO/S3）。

### 封面图直传怎么用（0005a 起）

| 项       | 值                                | 来源                           |
| -------- | --------------------------------- | ------------------------------ |
| 端点     | `http://localhost:9000`           | `.env` 的 `S3_ENDPOINT`        |
| 控制台   | `http://localhost:9001`           | compose 的 `--console-address` |
| 桶名     | `citybuddy`                       | `.env` 的 `S3_BUCKET`          |
| 公开前缀 | `http://localhost:9000/citybuddy` | `.env` 的 `S3_PUBLIC_BASE_URL` |

- **桶不用手工建**：API 第一次签发上传地址时会自动建桶；
  桶上没有策略时补一份「只放开 `GetObject`」的公开读策略（已有的策略不碰）。
- **封面图地址** = 公开前缀 + 对象 key。库里存的是 key，地址现算 ——
  换域名 / 接 CDN 时只改 `S3_PUBLIC_BASE_URL`，不用回填数据。
- 直传流程见 [`docs/api/README.md`](../../docs/api/README.md) 的「封面图直传」一节。

> ⚠️ 这是**第三方镜像源**，不是官方仓库。若后续有 Docker Hub 账号并 `docker login` 成功，
> 可直接改回 `minio/minio:<RELEASE 版本号>`，其余配置不变。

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
