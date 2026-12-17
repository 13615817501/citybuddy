# B 端运营台镜像（Next.js 15 App Router，standalone 产物）
#
# ⚠️ **构建上下文是仓库根**：
#     docker build -f infra/docker/admin.Dockerfile -t citybuddy/admin:local .
#   （注意这个文件在 `infra/docker/` 下，不在 `apps/admin/` 下 —— 交接单里
#   「admin 还没有 Dockerfile」的说法不准确，它一直在这儿。）

# ---- 构建阶段 ----
FROM node:22-alpine AS builder

WORKDIR /app

# 依赖源可外部覆盖：默认 npmjs（CI 的 GitHub runner 到它最快最稳），
# 容器内到 npmjs 不可达的网络环境用 `--build-arg NPM_REGISTRY=https://registry.npmmirror.com`
# 或 compose 的 build.args 覆盖。**不要把镜像源写死进仓库** —— 那是本地网络环境，不是项目配置。
#
# ⚠️ **两处都要设，而且缺一不可**（2026-12-13 实测）：
#   · `COREPACK_NPM_REGISTRY` —— corepack 下载 pnpm 自身走的是它，**不看** `.npmrc`；
#     少了它，`RUN corepack enable` 之后第一次调 pnpm 就会 ECONNRESET 挂在 npmjs 上
#     （这个镜像第一次探测构建就是这么挂的）。
#   · 下面那句 `echo registry=… >> .npmrc` —— pnpm 装依赖读的源。
#     ⚠️ **`npm_config_registry` 环境变量实测不生效**：设了它，pnpm 仍然去
#     `registry.npmjs.org` 拉包（日志里是 `[WARN] Request took 174470ms:
#     https://registry.npmjs.org/@prisma%2Fclient`），只是慢到没断连、看起来"像成功了"
#     —— 一次 install 花了 52 分钟。所以要**写进 `.npmrc`**。
ARG NPM_REGISTRY=https://registry.npmjs.org
ENV COREPACK_NPM_REGISTRY=${NPM_REGISTRY}

RUN corepack enable

# 先只拷清单，让依赖层可缓存
COPY package.json pnpm-lock.yaml* ./
COPY pnpm-workspace.yaml .npmrc ./
COPY apps/admin/package.json ./apps/admin/
COPY packages/shared/package.json ./packages/shared/
COPY packages/ui/package.json ./packages/ui/
COPY packages/config/package.json ./packages/config/

# lockfile 是 v9，只存 integrity 不存 tarball URL，所以源完全由 .npmrc 决定，
# 换源不会与 --frozen-lockfile 冲突。
RUN echo "registry=${NPM_REGISTRY}" >> .npmrc

RUN pnpm install --frozen-lockfile --filter @citybuddy/admin...

COPY apps/admin ./apps/admin
COPY packages ./packages

# `NEXT_OUTPUT_STANDALONE=1` 打开 standalone 产物（见 apps/admin/next.config.ts 的注释：
# 这个开关**只在镜像构建时打开**，因为在 Windows 上 standalone 要建符号链接、会被 EPERM 拒掉，
# 那会让宿主的 `pnpm build` 全红；容器里是 Linux，不受影响）。
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT_STANDALONE=1
RUN pnpm --filter @citybuddy/admin build

# ---- 运行阶段 ----
FROM node:22-alpine AS runner

WORKDIR /app

# standalone 的 `server.js` 读 `PORT` / `HOSTNAME` 决定监听地址与端口。
# ⚠️ 注释不要写在 ENV 的续行**中间** —— 那是 Dockerfile 解析的灰色地带，挪到语句之前。
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3001 \
    HOSTNAME=0.0.0.0

RUN addgroup -S app && adduser -S app -G app

# standalone 产物**自带** trace 出的最小运行时（含 `node_modules` 与 `packages/shared`、
# `packages/ui`），所以这里**不再**拷 `/app/node_modules` —— 旧版拷了整份根 node_modules
# 却漏拷 `apps/admin/node_modules`，再用 `npx next start` 兜底，结果是运行时**联网下载 next**。
#
# ⚠️ monorepo 下 standalone 会镜像仓库结构，入口是 `apps/admin/server.js`
# （不是单包项目文档里的 `server.js`）—— 因为 next.config.ts 里把
# `outputFileTracingRoot` 指到了仓库根，这是 trace 到 workspace 包的必要条件。
COPY --from=builder --chown=app:app /app/apps/admin/.next/standalone ./
# 静态资源不在 standalone 里，必须单独拷到对应位置
COPY --from=builder --chown=app:app /app/apps/admin/.next/static ./apps/admin/.next/static

# ⚠️ 旧版这里还有一句 `COPY --from=builder /app/apps/admin/public ./public`，
# 但 `apps/admin/` 下**没有 public 目录** → 构建走到这步会 `not found` 失败。
# 该应用没有静态公共资源（图标走 `@fontsource` 的字体连字，不是图片文件）。
# 将来真加了 `apps/admin/public/`，再把这行加回来。

USER app
EXPOSE 3001

# 探 `/login` —— B 端没有专门的健康端点，而登录页是**无需会话**就能访问的公开页，
# 拿它当探针既不会误判、也不需要伪造身份。
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=6 \
  CMD wget -q -O /dev/null http://127.0.0.1:3001/login || exit 1

CMD ["node", "apps/admin/server.js"]
