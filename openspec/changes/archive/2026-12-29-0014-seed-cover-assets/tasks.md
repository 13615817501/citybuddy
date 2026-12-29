# Tasks

> ⚠️ **分组顺序**：契约 → 后端 → AI → 前端 → 测试 → 文档（`openspec/config.yaml` 的规则）。
> 本 change **没有契约变更**（`coverKey` / `coverUrl` 早已存在），
> 也**不涉及 AI**（`apps/ai-service` 一行不改）⇒ 对应分组为空，见下方说明。
> 每组自带该组的测试与文档，**不把测试与文档攒到最后**（失败会级联返工）。

## 1. 契约（**本组无变更**，只做确认）

- [x] 1.1 确认 `packages/shared/src/contracts/activity.ts` 里 `ActivityDto.coverUrl`
      与发局体 `coverKey` 已满足本轮需要，**不改契约、不跑 `pnpm codegen`**
      —— 验证：`git diff --stat packages/ packages/api-client/` 为空，
      且 `pnpm codegen` 跑完 `packages/api-client/src/generated/types.ts` **零漂移**

## 2. 封面资产与清单（仓库根 `seed-assets/`）

- [x] 2.1 写 `scripts/generate-seed-covers.mjs`：**零依赖**生成 PNG
      （`node:zlib` + 手写 CRC32 的 PNG 编码，1200×630，抽象渐变构图，
      配色取品牌 token `#3525cd → #712ae2` 一类）
      —— 验证：脚本跑一次产出 4–5 个 PNG，控制台打印每个文件的字节数与尺寸
- [x] 2.2 生成并入库 `seed-assets/covers/*.png` + `seed-assets/manifest.json`
      （每条写明：图片文件、目标种子活动 id、对象 key、内容类型）+ `seed-assets/README.md`（来源与合规声明：**脚本生成、无真人、无二维码、无引流内容**）
      —— 验证：清单里每条的目标活动 id 都真实存在于 `apps/api/prisma/seed.ts` 的 `ACTIVITIES` 里
      —— **实施记录**：清单里**不存对象 key** —— key 由 `coverKeyFor()`（`apps/api/prisma/seed-cover-plan.ts`）
      按确定性规则推导。两处都写就是两份事实源；单测负责钉住「推导出的 key 仍满足 `isCoverKey()`」。
- [x] 2.3 写机械守卫 `scripts/check-seed-assets.mjs` 并挂进 `pnpm lint`：
      断言①清单每个条目都有对应文件；②文件是**合法 PNG**（魔数 + IHDR 宽高）；
      ③宽高与体积在上限内；④目录里**没有未登记的多余文件**
      —— 验证：故意改坏一个 PNG 的魔数 ⇒ 守卫**失败退出**（贴真实输出）
- [x] 2.4 在 `seed-assets/README.md` 里写清「这些图**不经过**封面合规检测（那是发局路径的事），
      它们由构造保证合规」这一边界
      —— 验证：README 里能查到该说明与理由

## 3. 后端：桶逻辑复用 + 幂等装配脚本

- [x] 3.1 把 `StorageService` 里的「HEAD → 不存在则建 → 无策略则补公开读策略」
      抽成 `apps/api/src/modules/storage/bucket.ts` 的**纯函数**，`StorageService` 改为调用它
      —— 验证：`apps/api/test/storage.service.spec.ts` **原有用例全过**（行为零变化）
- [x] 3.2 写纯逻辑模块 `apps/api/prisma/seed-cover-plan.ts`：
      解析清单、推导对象 key（`activities/2026/01/{活动 id}.png`）、生成装配计划
      —— 验证：推导出的 key **通过 `isCoverKey()`**（`apps/api/src/common/constants/cover-keys.ts`）
- [x] 3.3 写 `apps/api/prisma/seed-cover-assets.ts`：
      建桶（复用 3.1 的函数）→ 上传对象 → `UPDATE activities SET cover_key = … WHERE id = …`。
      **只更新、不新建活动、不删行**；目标活动不存在则**跳过并告警**；
      连不上对象存储时**有上限地重试**后**显式告警并以非零退出**（由调用方决定是否致命）
      —— 验证：对着本地 MinIO 连跑两次，第二次的 `cover_key` 与对象列表**完全一致**（幂等）
- [x] 3.4 写 `apps/api/test/seed-cover-assets.spec.ts`（纯函数单测，不需要对象存储）：
      key 推导符合 `isCoverKey()`、清单解析、装配计划幂等、目标活动缺失时跳过并报出
      —— 验证：`pnpm --filter @citybuddy/api test -- --runTestsByPath test/seed-cover-assets.spec.ts` 通过
- [x] 3.5 确认装配脚本**用的是服务端地址**（`S3_ENDPOINT`）、
      公开地址用 `S3_PUBLIC_BASE_URL` 拼，**没有任何改写 URL host 的地方**
      —— 验证：贴出脚本里 S3 客户端构造处与地址拼接处，确认与
      `apps/api/src/modules/storage/storage.service.ts` 的三个 `S3_*` 口径一致

## 4. 接入点：compose / 镜像 / 脚本 / CI

- [x] 4.1 根 `package.json` 加 `db:seed:covers`（与 `pnpm db:seed` 同级）
      —— 验证：在本地跑一次，输出里能看到「已上传 / 已绑定 / 跳过」的逐条结果
- [x] 4.2 `apps/api/Dockerfile` 的 **builder 阶段** `COPY seed-assets ./seed-assets`
      —— 验证：`docker compose --profile full build db-init` 成功，
      且容器内 `ls /app/seed-assets/covers` 能看到图片
- [x] 4.3 `docker-compose.yml`：`db-init` 增加 MinIO 依赖与 S3 环境变量，
      在 `seed.ts` 之后跑装配步骤，且该步**非致命**（失败只告警，不挡 `api` 启动）
      —— 验证：故意把 `S3_ENDPOINT` 写错 ⇒ **整套仍然起来**，日志里有明确告警，
      页面落占位图而不是裂图
- [x] 4.4 给 compose 的 MinIO 服务加**健康检查**（`/minio/health/live`），
      `db-init` 依赖它而不是 `service_started`
      —— 验证：`docker compose ps` 里 minio 变成 `healthy`，且 `db-init` 在它之后启动
      —— **实施记录**：健康检查用 **bash 的 `/dev/tcp`** —— 这个 MinIO 镜像里**没有 curl / wget / mc**；
      且 `$line` 必须写成 **`$line`**（compose 会插值 `$var`，写成 `$line` 会被替换成空串 ⇒ 恒失败）。
- [x] 4.5 `.github/workflows/ci.yml` 的 `e2e` job：加一个 MinIO service，
      跑完 `pnpm db:seed` 后跑 `pnpm db:seed:covers`，并断言
      ①库里至少一条种子活动有 `cover_key`；②对应公开地址 **GET 得 200 且内容类型是图片**
      —— 验证：本地按 CI 的步骤跑一遍，贴真实输出；CI 上该 job 变绿
- [x] 4.6 同步描述这些配置的文档：`docs/runbooks/local-dev.md`（新增「种子封面资产」小节，
      写清三个 `S3_*` 地址的口径与「别改 host」）、`infra/docker/README.md`（MinIO 健康检查）
      —— 验证：文档里写的命令与实际脚本名一致（逐条对照）

## 5. 前端（**业务代码零改动**，只补兜底测试）

- [x] 5.1 核对「对象不存在 / 加载失败 ⇒ 渲染设计系统内的渐变占位图」这条**既有行为**：
      `apps/app/src/components/plaza-card.vue`、`activity-card.vue` 的
      `coverSrc` + `@error` 兜底 + `ACTIVITY_COVER_PLACEHOLDER`
      —— 验证：在代码里逐个确认，**本轮不改这两处**（改了就是范围蔓延）
- [x] 5.2 补组件级单测 `apps/app/test/cover-placeholder.spec.ts`：
      `coverUrl` 为 `null` ⇒ 渲染占位图；`coverUrl` 有值但 `@error` ⇒ 落回占位图
      —— 验证：`pnpm --filter @citybuddy/app test` 通过
      —— **实施记录**：组件测试走 **SSR 渲染**（`vue/server-renderer`，vue 自带）⇒ **不新增 jsdom 依赖**；
      代价是 SSR 触发不了 `@error` ⇒ 那条分支由**真浏览器**的既有 e2e（`c02-discovery.spec.ts`）覆盖，
      本文件另加一条**源码级断言**钉住「两张卡片都还挂着 `@error` 处理器」。
- [x] 5.3 在 `apps/app/test/cover-placeholder.spec.ts` 里留一条注释，
      说明该兜底**是 0014 的验收前提**（种子封面对象缺失时页面不能是裂图）

## 6. 集成验证（跨组，只做整体检查）

- [x] 6.1 全新环境端到端复现：`docker compose --profile full up -d --build`，
      打开 C 端广场 / 详情页，确认**至少一条种子活动显示真实封面**（不是占位图），
      并在浏览器里确认该图 **GET 200**
      —— 验证：贴真实截图/网络面板输出
      —— **实施记录**：本地实测走的是 compose 的 **`db-init` 一次性服务**（MinIO healthy → migrate → seed →
      封面装配，退出码 0），**没起整套 8 个容器**（按 Owner 指示：全量 e2e 交 CI）；
      浏览器侧的「真实封面可读」由 **CI 的 `c16-seed-cover.spec.ts`** 断言（对象 GET 200 + 库里有 cover_key）。
- [x] 6.2 幂等复跑：对同一个环境再跑一次 `pnpm db:seed:covers`，
      确认**活动条数不变、对象数不变、`cover_key` 不变**
      —— 验证：贴两次运行的输出对比
- [x] 6.3 「删种子条目不删库行」复现：从 `seed.ts` 里临时删掉一条活动 → 重跑种子与装配
      ⇒ 库里那行**仍在**；改动**不进版本库**（本地验证后还原）
      —— 验证：贴查询输出

## 7. 文档收口

- [x] 7.1 `README.md` 与 `docs/portfolio/README.md` 里
      「种子活动的封面是占位图 / 临时往本地 MinIO 补、不入库」那一段改写为
      「封面资产入库且可复现，克隆后一键启动即有」
      —— 验证：两处表述一致，且与 `seed-assets/README.md` 的说法不打架
- [x] 7.2 `docs/plan/roadmap.md` 登记 0014（模块行 + 状态），
      并把「种子封面图（临时本地 MinIO 补图，不入库，可复现补图另开 0014）」这条缺口**划掉**
      —— 验证：`pnpm plan:check` 通过（机械守卫断言模块一个都不少）
- [x] 7.3 `docs/notes/pitfalls.md` 记本轮踩到的坑（**当场记，不事后补**）
      —— 验证：新条目在文件里，且写清了「症状 → 根因 → 修法」
- [x] 7.4 提交前跑一遍完整验证清单：`pnpm lint`、`pnpm typecheck`、`pnpm test`、
      `pnpm spec:validate`（`openspec validate --all --strict` **15/15 + 本 change**）
      —— 验证：贴真实输出，**未跑的项如实标注为「未运行」**

## Workflow follow-up

- 用户确认效果后再 `/opsx:sync` 并归档 0014（**归档要等用户明确发话**）。
- **0014 合并进 main 之后**再单独开 **0021（已发布活动补传 / 更换封面）** 的 proposal
  —— 本轮**不做**，也不在本文档里预留 0021 的实现任务。
- 按会话交接约定写交接单（`docs/handoff/`），把下一会话的开场白一起写好。
