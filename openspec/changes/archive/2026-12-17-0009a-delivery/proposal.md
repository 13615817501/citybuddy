# Proposal

> ## ⚠️ apply 阶段修订（2026-12-13）—— 下文四处与最终实现不符，以本框为准
>
> 本文件保留**实施前**的推理原文（含当时的实测证据），不逐句改写；
> 但下面四条在实现时被推翻，最终形态见 `design.md` D4.1 / D4.2 与 `tasks.md` 对应条目：
>
> | 原文说法                                                           | 实际落地                                                                                                                                                                                                                                     |
> | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
> | 「api 修掉 `prisma:generate`，**走根脚本 `pnpm db:generate`**」    | **根脚本在镜像里跑不了**：`db:generate` 定义在根 `package.json`，而镜像是 `--filter @citybuddy/api...` 的**过滤安装**，根的 devDeps（含 `prisma` CLI）没装。改用 `pnpm --filter @citybuddy/api exec prisma generate`。                       |
> | 「shared 产出 `dist`（**js + `.d.ts`**），`exports` **条件分流**」 | **只发声明，一个 `.js` 都不发**（`emitDeclarationOnly: true`）。`main` / `exports` **一个字节没动**；改的是 **`types`**（`./src/index.ts` → `./dist/index.d.ts`），否则「api 是否真读产物」测不出来（`paths` 命不中会静默回落 node 解析）。  |
> | 「admin.Dockerfile **补 `packages/ui`**」                          | **不需要单独补**：`output: standalone` + `outputFileTracingRoot` 指向仓库根后，trace 已把 `packages/ui` / `packages/shared` 放进 `.next/standalone/node_modules/`。反倒**删掉**了一行 `COPY …/apps/admin/public`（该目录不存在，构建必挂）。 |
> | 「shared 的 `exports` 变更影响**四个消费方**」                     | **`exports` 未变更**，四个消费方一个都没被牵动 —— 这正是改判为「只发声明」的主要收益。                                                                                                                                                       |
>
> 另：`.env.example` 的实际改动是**新增「镜像构建」段**（`NPM_REGISTRY` /
> `PRISMA_ENGINES_MIRROR` / `PIP_INDEX_URL` 三个可覆盖的依赖源），不只是服务地址口径。
>
> ### 还有一处**原提案完全没有**的代码改动（越界交代）
>
> `apps/api/src/modules/storage/` 与 `apps/api/src/config/app.config.ts` 被改了 ——
> 新增配置 `S3_PRESIGN_ENDPOINT` 与 `StorageService.s3ForPresign()`。
> **这超出了本提案声明的边界**（Out of Scope 里写着「只管交付形态，不管业务行为」），
> 所以单独交代：
>
> - **为什么非改不可**：compose 把 api 的 `S3_ENDPOINT` 设成 `http://minio:9000`
>   是**必须的**（否则 api 容器连不上对象存储），但预签名 PUT 地址是**交给宿主机浏览器**
>   去直传的，host 成了 `minio` ⇒ 发局传封面图当场 `getaddrinfo ENOTFOUND minio`。
>   也就是说**不改这条，「一键启动 → 启动完成即可演示」是假的**。
>   这是**本轮 compose 配置自己引入的回归**（改之前 api 在宿主机上，两个受众恰好重合）。
> - **为什么算交付形态而不是业务行为**：改动是**纯加法且默认关闭** ——
>   `S3_PRESIGN_ENDPOINT` 留空就退回原来的 client，宿主机开发路径实测**逐字节不变**；
>   业务规则（谁能传、传多大、什么类型）一行没动。
> - **发现方式**：`smoke` 脚本。四个入口全 200、C/B 端列表全有数据的情况下，
>   只有 smoke 真的拿签出的地址去 PUT 了一次。
> - 完整的取舍（含两条绕不过去的死路）见 `tasks.md` 4.10 与 `design.md` 的 apply 新增风险表。

## Why

仓库现在的交付层是**纸面上的**：`docker-compose.yml` 只起基础设施（postgres / redis / minio /
mailhog），四个应用一个都不在里面；三个 Dockerfile 中 **api 那个必然构建失败**（它调
`pnpm --filter @citybuddy/api prisma:generate`，而 `apps/api/package.json` 里根本没有这个脚本
—— 实测 `'prisma:generate' in scripts` → `false`，同一个坑 `docs/notes/pitfalls.md:1620` 记过，
CI 曾因它挂了大半年，见 `.github/workflows/ci.yml:43-46` 的注释）；CI 四个 job 里**没有一个构建镜像**，
所以镜像坏了 CI 照样全绿。

后果是「一键启动」「镜像能跑」这两条验收目前**无法演示**，而面试官照 README 从零跑一遍
正是最常见的动作（`harness/conventions/config-docs-sync.md` 立这条约定的原因就是这个）。

## What Changes

- **compose 能一键起整套**：在基础设施之外纳入四个应用服务（api / ai-service / admin / C 端 H5），
  并含一次性 **init 服务**（等 postgres healthy → `prisma migrate deploy` → seed → 退出），
  做到 `cp .env.example .env && docker compose up -d` 之后直接打开浏览器能演示。
  应用服务的 `DATABASE_URL` 指向 compose 内的 service name，并带 `?connection_limit=20`
  （Prisma 默认 5 条会被三层并发打满，症状伪装成产品 bug，见交接单 §3）。
- **先修镜像构建的网络前提**（实测出来的**头号阻塞**，比 Dockerfile 本身的缺陷更靠前）：
  容器内 `registry.npmjs.org` **不可达**（实测 `Connection reset by peer`），而
  `registry.npmmirror.com` 可达；宿主机之所以能 `pnpm install`，是因为 **用户级** pnpm 配置
  指向 npmmirror —— 仓库 `.npmrc` 里**没有 `registry` 这一行**，不会进容器。
  后果：**任何 `docker build` 在这台机器上必挂在 `pnpm install`**（corepack 拉 pnpm 自身也走 npmjs），
  与 Dockerfile 写得好不好无关。已实测：`infra/docker/admin.Dockerfile` 构建在
  `[builder 10/13] RUN pnpm install --frozen-lockfile --filter @citybuddy/admin...` 失败，
  报 corepack `ECONNRESET host: registry.npmjs.org`。
  修法要把 registry 做成**可覆盖的构建参数**（本地走镜像源、CI 的 GitHub runner 走 npmjs 更快），
  不能写死进仓库。
- **三个镜像修到真能跑，第四个补上**：
  - api：修掉不存在的 `prisma:generate` 调用（走根脚本），产物路径随下面那条复位。
  - ai-service：容器端口从 **8000 改 8765** —— 与全仓事实源对齐（`.env.example:66-74`、
    `pnpm dev:ai`、交接单 §2 第 9 条）。不改的后果在容器里会**升级**：api 连不上 ai-service，
    而这是**静默降级**（接口照样 200，只是「没那么准」）。
  - admin：`infra/docker/admin.Dockerfile` 已存在（**勘误**：交接单说「admin 还没有 Dockerfile」不准确，
    它在 `infra/docker/` 下而非 `apps/admin/` 下）。构建卡在上面的网络问题上，**还没走到** runner 阶段，
    所以以下三处是**读代码可见、尚未实测**：runner 漏拷 `packages/ui`（admin 依赖它）、
    漏拷 `apps/admin/node_modules`，且未用 Next 的 `output: standalone` —— `npx next start`
    在本地找不到 `next` 时会转而**去 registry 下载**。
  - C 端 H5：**新增** `apps/app/Dockerfile` —— `uni build` 出静态产物 + nginx 托管。
- **CI 增加镜像构建 job**：build 四个镜像（**不 push registry**），让「镜像能跑」有回归守卫，
  而不是本轮人工验证一次就过期。这是上面那些缺陷能潜伏半年的直接原因。
- **共享包产出 `.d.ts`，api 产物路径复位**：`packages/shared` 现在 `main`/`types`/`exports`
  全指向 `src/*.ts`（吃源码），导致 `apps/api/tsconfig.json` 的 `rootDir` 被迫设成 `../../`，
  产物变成 `dist/apps/api/src/main.js`，`package.json` 的 `start`、`codegen`、Dockerfile 的 `CMD`、
  `nest-cli.json` 的 `entryFile`、`apps/app/README.md` 全在迁就它。本轮让 shared 真产出
  `dist`（js + `.d.ts`），api 侧改走产物解析，`rootDir` 收回 `src`，入口回到 `dist/main.js`。
  **BREAKING**（对 api 的启动命令与产物路径）：所有引用点同轮改完，见 Impact。
  ⚠️ admin / app 仍通过 `transpilePackages` / vite 吃**源码**，不动（exports 用条件分流保住）。
- **`apps/admin` 补 `not-found.tsx`**：自定义 404。⚠️ **勘误** —— 交接单说
  `next build` 会报 `no direct app page entry found for /_not-found`，**实测不复现**：
  `pnpm --filter @citybuddy/admin build` 退出码 0，`/_not-found` 用 Next 内置默认页正常产出。
  所以这条**不是「镜像能跑」的阻塞项**，降为产品层小事（默认 404 页太素）。
  仍要做，因为切 `output: standalone` 后需重新确认。
- **销账一条**：CI 的 e2e job「历史上没起服务」已不成立 —— PR #8 实证 CI 全绿
  （靠 `playwright.config.ts` 的 `webServer` 自救 + job env 注入）。本轮**不动 e2e job**，只需保持。

## Capabilities

### New Capabilities

- `delivery-infrastructure`: 把仓库变成「可启动、可验证、可交付」产物的那一层能力 ——
  一键启动整套系统、应用镜像可构建且能启动响应、CI 对每次变更给出可信的绿/红信号
  （含镜像构建）、共享包对消费方暴露类型声明。边界：**只管交付形态，不管业务行为**
  （业务行为归其余 13 个能力）；**不含真上线**（云主机 / k8s 实跑属外部条件）。

### Modified Capabilities

（无 —— 本轮不改任何业务能力的可观察行为。`packages/shared` 的改动是**构建与解析形态**，
不是契约字段增删改，13 个既有能力的 Requirement 一条都不变。）

## Out of Scope

- **真上线 / 线上可访问**：不部署到任何云主机或容器平台，不写 k8s manifest 实跑
  （`infra/k8s/` 保持 README 状态）。roadmap 第 16 行「覆盖」列写了「线上可访问」，
  但「可归档最低条件」是四条本地可验证项，且上线依赖外部账号 —— 用户 2026-12-13 拍板只做四条。
- **镜像推送 registry**：只 `docker build`，不 `docker push`，不建 registry 凭据。
- **微信小程序形态的容器化**：不可能，也不该做。C 端只容器化 H5 兜底形态。
- **监控 / 告警 / 日志聚合**：`SENTRY_DSN`、`GA_MEASUREMENT_ID` 留在 `.env.example` 不接。
- **全仓统一吃 shared 构建产物**：admin / app / api-client 仍吃源码，只有 api 切产物。
  全仓统一的代价（同时动 Next 的 `transpilePackages`、vite 解析、codegen）超出 2.0 人日上限。
- **CI 的 e2e job 重构**：已绿，本轮只加镜像 build job，不碰现有四个 job 的既有步骤。
- **0009b 的内容**：README 重写、ADR、评测报告、demo 录屏，全归 `0009b-portfolio-docs`。

## Impact

**配置与代码**

| 文件                                                  | 改动                                                                |
| ----------------------------------------------------- | ------------------------------------------------------------------- |
| `docker-compose.yml`                                  | 加四个应用服务 + init 服务；`DATABASE_URL` 带 `connection_limit=20` |
| `apps/api/Dockerfile`                                 | 修 `prisma:generate` 调用；`CMD` 随产物路径复位改 `dist/main.js`    |
| `apps/ai-service/Dockerfile`                          | `EXPOSE` / `--port` 8000 → **8765**                                 |
| `infra/docker/admin.Dockerfile`                       | 补 `packages/ui`；改 `output: standalone` 形态；去掉 `npx`          |
| `apps/app/Dockerfile` + nginx 配置                    | **新增**（H5 静态产物托管）                                         |
| `.github/workflows/ci.yml`                            | **新增** image build job（build 不 push）                           |
| `packages/shared/{package.json,tsconfig.json}`        | 产出 `dist`（js + `.d.ts`），`exports` 条件分流                     |
| `apps/api/{tsconfig.json,nest-cli.json,package.json}` | `rootDir` 收 `src`、`entryFile` → `main`、`start`/`codegen` 改路径  |
| `apps/admin/src/app/not-found.tsx`                    | **新增**（自定义 404）                                              |
| `.env.example`                                        | compose 内服务地址口径（service name vs localhost）                 |

**破坏性变更**：api 的构建产物路径 `dist/apps/api/src/main.js` → `dist/main.js`。
仓库内引用点已 grep 清（全部同轮改）：`apps/api/Dockerfile:40`、`apps/api/package.json:10,17`、
`apps/api/tsconfig.json:13`、`apps/app/README.md:103,170`。
`docs/handoff/**` 里的历史引用**不改**（那是当时的交接快照，改了等于篡改历史）。
兼容期：无（内部产物路径，无外部消费方）；回滚 = 恢复 `rootDir: ../../` 与 `paths` 指向 src。

**shared 的 `exports` 变更影响四个消费方**（api / admin / app / api-client）——
这是本轮风险半径最大的一处，缓解与回滚方案见 `design.md`。

**文档同步**（`harness/conventions/config-docs-sync.md` 对照表，同提交内完成）：
`docs/runbooks/local-dev.md`（compose 服务 / .env 变量 / CI 检查项三项都命中）、
`infra/docker/README.md`（Dockerfile 表 + 构建命令）、`docs/plan/roadmap.md` 第 16 行与
第 310 行的待办状态、`docs/notes/pitfalls.md`（新踩的坑当场记）。

**不影响**：数据库 schema（无迁移）、接口契约（`openapi.json` 不变）、检索行为、任何业务规格。
