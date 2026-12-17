# CityBuddy C 端 H5 镜像（uni-app 构建出静态产物 + nginx 托管）
#
# ⚠️ **构建上下文是仓库根**（与另外三个镜像一致，这样才能吃到根 `.dockerignore`）：
#     docker build -f apps/app/Dockerfile -t citybuddy/h5:local .
#
# ⚠️ 只容器化 **H5 兜底形态**。微信小程序（主形态）是上传到微信平台的产物包，
# 不存在「容器化」这回事。

# ---- 构建阶段 ----
FROM node:22-alpine AS builder

WORKDIR /app

# 依赖源可外部覆盖：默认 npmjs（CI 的 GitHub runner 到它最快最稳），
# 容器内到 npmjs 不可达的网络环境用 `--build-arg NPM_REGISTRY=https://registry.npmmirror.com`
# 或 compose 的 build.args 覆盖。**不要把镜像源写死进仓库**。
# ⚠️ 两处都要设：corepack 下载 pnpm 自身只认 `COREPACK_NPM_REGISTRY`（不看 `.npmrc`）；
# pnpm 装依赖读的源要**写进 `.npmrc`** —— `npm_config_registry` 环境变量实测不生效
# （详见 `apps/api/Dockerfile` 与 `infra/docker/admin.Dockerfile` 里的同款注释）。
ARG NPM_REGISTRY=https://registry.npmjs.org
ENV COREPACK_NPM_REGISTRY=${NPM_REGISTRY}

RUN corepack enable

# 先只拷清单，让依赖层可缓存（改业务代码不重装依赖）
COPY package.json pnpm-lock.yaml* ./
COPY pnpm-workspace.yaml .npmrc ./
COPY apps/app/package.json ./apps/app/
COPY packages/shared/package.json ./packages/shared/
COPY packages/api-client/package.json ./packages/api-client/
COPY packages/config/package.json ./packages/config/

RUN echo "registry=${NPM_REGISTRY}" >> .npmrc

RUN pnpm install --frozen-lockfile --filter @citybuddy/app...

COPY apps/app ./apps/app
COPY packages ./packages

# ⚠️ **刻意不设 `VITE_API_BASE_URL`** —— 让 H5 回落到相对路径 `/api/v1`，
# 由 runner 阶段的 nginx 反代到业务后端（同源、不触发 CORS）。
# 这里写死任何绝对地址都会在容器网络里指错地方（`localhost` 是容器自己）。
ENV VITE_APP_ENV=production

RUN pnpm --filter @citybuddy/app build:h5

# ---- 运行阶段 ----
# 用 **unprivileged** 变体：它以非 root（UID 101）运行、监听 8080 而不是 80。
# 规格要求「不以特权身份运行」—— 普通 `nginx:alpine` 的 master 进程是 root，
# 靠改 pid 路径 + 高位端口自己凑非 root 反而更容易出错。
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runner

# nginx 站点的唯一可配项：业务后端地址（compose 里是服务名 `api`）
ENV API_UPSTREAM=api:3000

# 模板由官方镜像的 entrypoint 做 envsubst → /etc/nginx/conf.d/default.conf
COPY apps/app/nginx.conf.template /etc/nginx/templates/default.conf.template

# uni-app H5 的产物目录（hash 路由，资源基路径 `./`）
COPY --from=builder /app/apps/app/dist/build/h5 /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
