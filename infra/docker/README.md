# Docker 镜像

| 目录/文件                       | 用途                                      | 运行身份           |
| ------------------------------- | ----------------------------------------- | ------------------ |
| `apps/api/Dockerfile`           | 业务后端镜像（多阶段：build → runner）    | `app`（uid 100）   |
| `apps/ai-service/Dockerfile`    | AI 微服务镜像                             | `app`（uid 999）   |
| `apps/app/Dockerfile`           | C 端 H5 镜像（静态产物 + nginx）          | `nginx`（uid 101） |
| `apps/app/nginx.conf.template`  | H5 的 nginx 站点配置（envsubst 模板）     | —                  |
| `infra/docker/admin.Dockerfile` | B 端后台镜像（Next.js `standalone` 产物） | `app`（uid 100）   |

⚠️ **B 端的 Dockerfile 在 `infra/docker/` 下，不在 `apps/admin/` 下** —— 交接单里
「admin 还没有 Dockerfile」的说法不准确，它一直在这儿。

⚠️ **四个镜像的构建上下文一律是仓库根**（`docker build … .`），这样 `COPY` 路径口径统一，
也才能吃到根目录的 `.dockerignore`。

## `.dockerignore` 不是可选的

仓库根的 `.dockerignore` 必须存在，否则会同时踩两个坑：

1. **宿主机产物污染镜像** —— Dockerfile 里 `COPY apps/admin ./apps/admin` 发生在
   `pnpm install` **之后**，会把宿主机的 `apps/admin/node_modules` 拷进去覆盖容器内装好的那份。
   而 pnpm 的 `node_modules` 全是指向宿主机 store 的**符号链接**，进容器即失效，
   症状是 `Cannot find module` 这类看不出根因的错。
2. **上下文体积爆炸** —— `node_modules` / `.venv` / `.git` 加起来是 GB 级，每次 build 重传一遍。
   加了 `.dockerignore` 之后实测上下文只有 **2.38 kB**。

`.gitignore` 兜不住这件事：两者管的不是同一件事（例：`apps/api/prisma/` 必须进上下文，
而 `docs/design/screens/` 既进版本库又不该进镜像）。

## 本地基础设施

`docker-compose.yml`（仓库根）提供：PostgreSQL / Redis / S3 对象存储 / MailHog。

```bash
docker compose up -d                  # 日常开发：只起这 4 个基础设施
docker compose --profile full up -d --build   # 一键起整套（含 4 个应用 + 一次性 db-init）
```

两条命令**二选一，不要同时跑** —— 会抢 3000 / 3001 / 5173 / 8765 四个端口。
完整说明见 [`docs/runbooks/local-dev.md`](../../docs/runbooks/local-dev.md)。

## 依赖源：三个，都可外部覆盖

镜像构建要联网拉依赖，而**这三个源各自独立**，只换一个不够：

| 源                | 谁用                     | 构建参数                | 默认值                       |
| ----------------- | ------------------------ | ----------------------- | ---------------------------- |
| npm               | 三个 Node 侧镜像         | `NPM_REGISTRY`          | `https://registry.npmjs.org` |
| Prisma 引擎二进制 | api（`prisma generate`） | `PRISMA_ENGINES_MIRROR` | 空 = Prisma 官方 CDN         |
| Python 包         | ai-service               | `PIP_INDEX_URL`         | `https://pypi.org/simple`    |

默认值都是官方源（CI 的 GitHub runner 到它们最快最稳）。**不要把镜像源写死进仓库** ——
那是本地网络环境，不是项目配置。本地不可达时在 `.env` 里覆盖，compose 的 `build.args` 会透传：

```bash
# .env（本机示例，不入库）
NPM_REGISTRY=https://registry.npmmirror.com
PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple/
```

⚠️ 三个实测到的坑（详见 `docs/notes/pitfalls.md` 2026-12-13 那批）：

- **`npm_config_registry` 环境变量 pnpm 不认**。设了它，pnpm 照样去 npmjs，
  只是慢到没断连、看着"像成功了"（一次 install 花了 **52 分钟**）。
  必须 `echo "registry=…" >> .npmrc` 写进镜像内的项目级 npmrc。
- **corepack 下载 pnpm 自身走 `COREPACK_NPM_REGISTRY`**，不看 `.npmrc`。少了它，
  `RUN corepack enable` 之后第一次调 pnpm 就 ECONNRESET。
- **`uv.lock` 里记的是 `files.pythonhosted.org` 的绝对 URL**，所以 `uv sync --frozen`
  配了镜像源也照样去 pythonhosted 下文件。改成
  `uv export --frozen … && uv pip install --system -r …`：版本仍由 lock 钉死（可复现性不丢），
  文件从配置的 index 下。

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
  ⚠️ **同一个建桶逻辑被两个地方用**：API 的上传路径（`StorageService`）
  与**种子封面装配脚本**（`prisma/seed-cover-assets.ts`，0014）——
  实现抽在 `apps/api/src/modules/storage/bucket.ts` 一处，两边共用（不复制第二份）。
- ⚠️ **MinIO 的健康检查用 bash 的 `/dev/tcp`**（0014）：这个镜像里**没有 curl / wget / mc**
  （只有 bash + coreutils）⇒ 常见的 `curl -f …` 健康检查在这个镜像里必然失败，
  症状是「容器永远 unhealthy，依赖它的服务一直不启动」。
  `db-init`（种子封面装配）因此依赖的是 `minio: service_healthy`，不是 `service_started`。
- **封面图地址** = 公开前缀 + 对象 key。库里存的是 key，地址现算 ——
  换域名 / 接 CDN 时只改 `S3_PUBLIC_BASE_URL`，不用回填数据。
- 直传流程见 [`docs/api/README.md`](../../docs/api/README.md) 的「封面图直传」一节。
- ⚠️ **compose 里这三个地址的受众各不相同**（2026-12-13 实测踩过）：

  | 变量                  | 值                                | 受众                                     | 写错的后果                              |
  | --------------------- | --------------------------------- | ---------------------------------------- | --------------------------------------- |
  | `S3_ENDPOINT`         | `http://minio:9000`               | **api 容器**（建桶、读回对象做合规判定） | api 连不上对象存储                      |
  | `S3_PRESIGN_ENDPOINT` | `http://localhost:9000`           | **浏览器**（拿预签名 URL 去 PUT 直传）   | `getaddrinfo ENOTFOUND minio`，直传失败 |
  | `S3_PUBLIC_BASE_URL`  | `http://localhost:9000/citybuddy` | **浏览器**（拼封面图 GET 地址）          | 页面上一张图都加载不出来                |

  两条绕不过去的死路：**① 改写返回 URL 里的 host** —— SigV4 把 `Host` 算进签名，
  改了就是 403 `SignatureDoesNotMatch`；**② 把 `S3_ENDPOINT` 直接写成 localhost** ——
  api 容器里的 `localhost` 是它自己。所以只能**用指向公开端点的 client 去签**。
  ⚠️ `S3_PRESIGN_ENDPOINT` **留空则退回 `S3_ENDPOINT`**（宿主开发时两者本来就一样，
  行为不变）；也**不要**拿 `S3_PUBLIC_BASE_URL` 兼着用它 —— 那是 GET 前缀、
  生产上通常指 CDN，而预签名 PUT 必须打对象存储本体。
  详见 `docs/notes/pitfalls.md` 2026-12-13「预签名地址是给浏览器的」那条。

- ⚠️ **表里所有 `localhost` 只对宿主机自己的浏览器有效**：手机连局域网 WiFi 看演示时，
  `S3_PRESIGN_ENDPOINT` 与 `S3_PUBLIC_BASE_URL` 都要换成宿主机的局域网 IP
  （症状分别是"封面图上传失败"与"封面图全裂"），且 `NEXT_PUBLIC_API_URL`
  是 **build 时内联**的、改完要重建 admin 镜像。**C 端 H5 不用改** ——
  它走同源相对路径 + nginx 反代。完整对照表见
  [`docs/runbooks/local-dev.md`](../../docs/runbooks/local-dev.md) 的「手机演示必看」一节。

> ⚠️ 这是**第三方镜像源**，不是官方仓库。若后续有 Docker Hub 账号并 `docker login` 成功，
> 可直接改回 `minio/minio:<RELEASE 版本号>`，其余配置不变。

## 镜像约定

- 多阶段构建，运行阶段用**非 root** 用户（四个镜像实测：uid 100 / 999 / 100 / 101）。
- 不在镜像里放密钥；运行时用环境变量注入。实测四个镜像烘焙的 ENV 里都没有密钥类变量
  （ai-service 里那个 `GPG_KEY` 来自 `python:3.12-slim` **基础镜像自身**，
  是上游校验下载用的公钥指纹，不是本项目注入的）。
- 依赖层先复制 `package.json` 再 `install`，利用 Docker 层缓存。
- 镜像 tag 用 `git sha`，不要用 `latest`（CI 的 images job 用的就是 `${{ github.sha }}`）。
- **运行时不得联网装依赖**：B 端旧镜像的 `CMD ["npx", "next", "start"]` 在本地找不到
  `next` 时会转去 registry 下载 —— 现已改成 `standalone` 产物 + `node server.js`。
- 四个镜像都自带 `HEALTHCHECK`，compose 的 `depends_on: service_healthy`
  与 `docker compose ps` 靠它区分「进程起来了」和「真的能服务」。
  ⚠️ api 的健康端点是 `/health`，**不是** `/api/v1/health`（它挂在 `API_PREFIX` 之外）。

### B 端为什么用 `standalone`

`apps/admin/next.config.ts` 里 `output` 由 **`NEXT_OUTPUT_STANDALONE=1` 开关**控制，
只在镜像构建时打开：

- **打开的理由**：standalone 自带 trace 出的最小运行时，`node apps/admin/server.js` 就能跑，
  不需要 `npx`、不需要完整 `node_modules`。镜像 **341MB**。
- **不默认打开的理由（实测）**：standalone 要在 `.next/standalone/node_modules` 下
  **创建符号链接**，Windows 上没有开发者模式/管理员权限会被拒
  （`EPERM: operation not permitted, symlink …react@19.3.1…`），`next build` 直接退出码 1 ——
  那会让宿主的 `pnpm build` 在 Windows 上全红。容器里是 Linux，不受影响。
- ⚠️ monorepo 下必须同时设 `outputFileTracingRoot` 到**仓库根**，否则 trace 不到
  `packages/shared` 与 `packages/ui`，结果是**构建成功、容器启动时 `Cannot find module`**。
  产物路径也因此多一层：`apps/admin/server.js`（不是单包项目文档里的 `server.js`）。
- ⚠️ `apps/admin/` 下**没有 `public/` 目录**，所以 runner 阶段不能 `COPY … /public`
  （旧版就是这么写的，构建到那步必挂 `not found`）。将来真加了再补回来。

## 构建

```bash
# 上下文一律是仓库根。本地网络到官方源不可达时，加下面三个 --build-arg。
docker build --build-arg NPM_REGISTRY=https://registry.npmmirror.com \
  --build-arg PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma \
  -f apps/api/Dockerfile -t citybuddy/api:local .

docker build --build-arg PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple/ \
  -f apps/ai-service/Dockerfile -t citybuddy/ai-service:local .

docker build --build-arg NPM_REGISTRY=https://registry.npmmirror.com \
  -f infra/docker/admin.Dockerfile -t citybuddy/admin:local .

docker build --build-arg NPM_REGISTRY=https://registry.npmmirror.com \
  -f apps/app/Dockerfile -t citybuddy/h5:local .
```

⚠️ **验证构建成功要看 docker 自己的退出码，不要接管道**：
`docker build … | tail -40` 的退出码是 `tail` 的，构建失败也会显示 `exit code 0`。
要留日志就重定向：`docker build … > build.log 2>&1; echo "EXIT=$?"`。

## 本机构建实测（2026-12-13，Windows 10 / 8GB / Docker Desktop）

| 镜像                         | 体积    | 容器常驻内存 | 关键步骤耗时（冷缓存）                         |
| ---------------------------- | ------- | ------------ | ---------------------------------------------- |
| `citybuddy/api:local`        | 973 MB  | 81 MB        | 整体约 2 分 16 秒                              |
| `citybuddy/ai-service:local` | 310 MB  | 65 MB        | `uv export` + 装 33 个包 **7.9 秒**            |
| `citybuddy/admin:local`      | 341 MB  | 41 MB        | `pnpm install` 156 秒 + `next build` 约 299 秒 |
| `citybuddy/h5:local`         | 74.6 MB | 7.9 MB       | —                                              |
| `citybuddy/api:init`         | 2.33 GB | 一次性退出   | 复用 api 的 **builder 阶段**（见下）           |

- **整套 8 个容器常驻内存合计约 404 MB**（含 postgres 71 MB / minio 116 MB / redis 15 MB /
  mailhog 5.6 MB），远低于 Docker Desktop 分到的 3.7 GB —— 容器化跑整套比
  `pnpm dev`（4 个 watch 进程 + 按需编译）**省内存得多**，8GB 机器上不构成压力。
- **npm 源的差距是数量级的**：同一个 admin 镜像，`pnpm install` 走 npmmirror **156 秒**、
  走 npmjs **3131 秒（52 分钟）**。
- ⚠️ `citybuddy/api:init` 是 compose 的 `db-init` 服务用的，`build.target: builder` ——
  它要跑 `prisma migrate deploy` 与 `tsx prisma/seed.ts`，而 seed 会
  `import ../src/common/...`，**runner 镜像里没有 `src/`**。用 builder 阶段换来的是
  「运行镜像保持干净」，代价是这个一次性镜像有 2.33 GB（与 `api:local` 共享层，
  实际占盘没有相加那么多）。

### 已知的后续优化（本轮不做）

- `api:local` 973 MB 偏大：runner 阶段 `COPY --from=builder /app/node_modules` 把
  **devDependencies 也带进了生产镜像**（jest / tsx / prisma CLI 等）。
  正解是 `pnpm deploy` 或 `--prod` 二次安装，属于镜像瘦身，不影响「能跑」，另开 change。
- `api:local` 里保留了 `COPY … packages/shared`：api 产物中**没有**任何运行时
  `require("@citybuddy/shared")`（全仓是 `import type`，tsc 会擦除），所以它不是必需的；
  保留是为了不留一个**悬空的 workspace 符号链接**（万一将来有人加了值导入，
  报错会指向软链而不是真因）。
