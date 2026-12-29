# ---- 构建阶段 ----
FROM node:22-alpine AS builder

WORKDIR /app

# 依赖源可外部覆盖：默认 npmjs（CI 的 GitHub runner 到它最快最稳），
# 容器内到 npmjs 不可达的网络环境用 `--build-arg NPM_REGISTRY=https://registry.npmmirror.com`
# 或 compose 的 build.args 覆盖。**不要把镜像源写死进仓库** —— 那是本地网络环境，不是项目配置。
#
# ⚠️ **两处都要设，而且缺一不可**（2026-12-13 实测）：
#   · `COREPACK_NPM_REGISTRY` —— corepack 下载 pnpm 自身走的是它，**不看** `.npmrc`；
#     少了它，`RUN corepack enable` 之后第一次调 pnpm 就会 ECONNRESET 挂在 npmjs 上。
#   · 下面那句 `echo registry=… >> .npmrc` —— pnpm 装依赖读的源。
#     ⚠️ **`npm_config_registry` 环境变量实测不生效**：设了它，pnpm 仍然去
#     `registry.npmjs.org` 拉包（日志里是 `[WARN] Request took 174470ms:
#     https://registry.npmjs.org/@prisma%2Fclient`），只是慢到没断连、看起来"像成功了"。
#     所以要**写进 `.npmrc`**（pnpm 认项目级 npmrc，且优先级高于内置默认值）。
ARG NPM_REGISTRY=https://registry.npmjs.org
ENV COREPACK_NPM_REGISTRY=${NPM_REGISTRY}

# ⚠️ **Prisma 的引擎二进制走的是另一个 CDN**（`binaries.prisma.sh`），与 npm 源无关 ——
# 换了 NPM_REGISTRY 也照样会在这里挂：
#   `Error: request to https://binaries.prisma.sh/all_commits/<sha>/linux-musl-openssl-3.0.x/
#    schema-engine.sha256 failed, reason: Client network socket disconnected`
# 所以单独给一个构建参数。**默认留空 = 用 Prisma 官方 CDN**（CI 可达）；
# 本地不可达时传 `--build-arg PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma`
# （实测该镜像可达）。
ARG PRISMA_ENGINES_MIRROR=
ENV PRISMA_ENGINES_MIRROR=${PRISMA_ENGINES_MIRROR}

RUN corepack enable

COPY package.json pnpm-lock.yaml* ./
COPY pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json ./apps/api/
COPY packages/shared/package.json ./packages/shared/
COPY packages/config/package.json ./packages/config/

# lockfile 是 v9，只存 integrity 不存 tarball URL，所以源完全由 .npmrc 决定，
# 换源不会与 --frozen-lockfile 冲突。
RUN echo "registry=${NPM_REGISTRY}" >> .npmrc

RUN pnpm install --frozen-lockfile --filter @citybuddy/api...

COPY apps/api ./apps/api
COPY packages ./packages
# ⚠️ **种子封面资产（0014）**：容器里的 `db-init` 要跑
#    `prisma/seed-cover-assets.ts`，而它读的是**仓库根的 `seed-assets/`**
#    （图片 + manifest.json）。不拷进来 ⇒ 容器里装配脚本找不到图片，
#    症状是「启动日志里一句 seed-cover 失败」。
#    ⚠️ 只拷进 **builder** 阶段就够了 —— `db-init` 用的就是 builder 阶段
#    （runner 阶段只拷 dist 与 prisma，跑不了这个脚本）。
COPY seed-assets ./seed-assets

# ⚠️ **这里不能写 `pnpm --filter @citybuddy/api prisma:generate`**（旧版就是这么写的，
# 因此这个镜像**从来没构建成功过**）：`apps/api/package.json` 的 scripts 里根本没有
# `prisma:generate`，pnpm 会把带冒号的那截**当脚本名去找**，直接 fail
# （同一个坑在 CI 里挂了大半年，见 `.github/workflows/ci.yml` 的注释与
# `docs/notes/pitfalls.md` 2026-11-21 那条）。
#
# ⚠️ **也不能用根脚本 `pnpm db:generate`**：上面的 install 带了 `--filter @citybuddy/api...`，
# 只装 api 及其依赖 —— **根项目的 devDependencies 不会被安装**，而 prisma CLI 在根
# package.json 的 devDeps 里，根脚本会报 `prisma: not found`。
# 把根项目也加进 filter 又会让 `@playwright/test` 之类进 builder，而 runner 阶段
# `COPY --from=builder /app/node_modules` 会把它们一起打进生产镜像。
#
# 所以走 api **自己的** prisma devDep：`--filter` 会把 cwd 切到 `apps/api`，
# 而 prisma 默认就读 `./prisma/schema.prisma`，不需要把 schema 路径再抄一遍。
#
# ⚠️ **必须先构建 `@citybuddy/shared`**：api 的 tsconfig `paths` 指向
# `packages/shared/dist`（声明产物），而 `dist/` 被 gitignore、不在构建上下文里。
# `pnpm --filter @citybuddy/api build` **不会自动带上依赖包的 build**（`-r` 才按拓扑序），
# 漏了这步的症状是 39 条 `TS2307: Cannot find module '@citybuddy/shared'`。
RUN pnpm --filter @citybuddy/shared build \
 && pnpm --filter @citybuddy/api exec prisma generate \
 && pnpm --filter @citybuddy/api build

# ---- 运行阶段 ----
FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

RUN corepack enable && addgroup -S app && adduser -S app -G app

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder /app/packages/shared ./packages/shared

USER app
EXPOSE 3000

# 镜像自带健康检查 —— compose 的 `depends_on: service_healthy` 与 `docker compose ps`
# 靠它区分「进程起来了」和「真的能服务」。
# ⚠️ 探的是 `/health`，**不是** `/api/v1/health` —— 健康检查挂在 `API_PREFIX` 之外
# （与 `tests/e2e/playwright.config.ts` 用的是同一个地址；写错的后果是 compose
# 一直等不到 healthy，看不出是路径问题）。
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/health || exit 1

# 产物入口是 `dist/main.js`（0009a 之前是 `dist/apps/api/src/main.js`）。
# 复位的原因与机制见 `apps/api/tsconfig.build.json` 的 `rootDir` 注释。
#
# ⚠️ 下面这句 `COPY … packages/shared` 保留：api 的产物里**没有**任何运行时
# `require("@citybuddy/shared")`（全仓是 `import type`，tsc 会擦除），所以它不是必需的；
# 但 pnpm 的 workspace 符号链接 `apps/api/node_modules/@citybuddy/shared` 指向这里，
# 不拷就会留下一个**悬空软链** —— 万一将来有人加了值导入，报错会指向软链而不是真因。
CMD ["node", "apps/api/dist/main.js"]
