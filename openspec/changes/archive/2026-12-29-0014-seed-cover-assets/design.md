# Design

## Context

（动机见 `proposal.md — Why`。这里只写**约束方案选择的现状**。）

- 封面图的既有链路**已经完整**：发局时服务端生成对象 key（`activities/{yyyy}/{mm}/{uuid}.{ext}`）
  → 客户端直传 → 发局请求回传 `coverKey` → 库里存 key、公开地址读时现算
  （`apps/api/src/common/constants/cover-keys.ts`、`apps/api/src/modules/storage/storage.service.ts`）。
  **本轮不改这条链路，只复用它。**
- 种子活动（`apps/api/prisma/seed.ts`，24 条）**一条封面都没有**，
  `activities.cover_key` 全为 `NULL`；读侧因此给不出 `coverUrl`。
- `seed.ts` **直写库、不经过业务 API**，因此也不经过「封面必须由本人本次上传」那条归属校验
  （`cover_uploads` 表）—— 种子封面天然绕过它，这是**刻意的**（种子里没有"用户"在传图）。
- 对象存储是 **MinIO**（compose 服务 `minio`，桶 `citybuddy`），
  桶与公开读策略由 `StorageService.ensureBucket()` **在首次签发上传地址时懒创建**。
- 三个 S3 地址**受众不同**（既有坑，见 `docs/notes/pitfalls.md` 2026-12-13）：
  `S3_ENDPOINT`（服务端）、`S3_PRESIGN_ENDPOINT`（浏览器直传）、`S3_PUBLIC_BASE_URL`（浏览器 GET）。
- 前端**已有**封面兜底：`coverUrl` 为空或加载失败 → `ACTIVITY_COVER_PLACEHOLDER`
  （设计系统内的渐变占位图，`apps/app/src/constants/placeholders.ts`），C 端广场与找局两张卡片都在用。

## Goals / Non-Goals

**Goals:**

- 全新 `clone` + 一键启动 ⇒ 至少一条种子活动**带真实可读的封面**，无需手工补图。
- 重跑**幂等**：同一条种子活动的封面指向同一个对象；不产生重复活动行、不产生孤儿对象。
- 封面资产**可核查**（来源、格式、体积都有机械检查），且**不含**真人/二维码/引流内容。
- 装配步骤**不引入新的失败模式**：对象存储不可用时整套系统照常起来。

**Non-Goals:**

- 不改发局侧的上传链路、契约、DTO、OpenAPI、Prisma schema（见 `proposal.md — Out of Scope`）。
- 不做运营侧的封面管理界面；不做真实照片的选片与采购。
- 不引入新的运行时依赖（PNG 生成、清单解析、桶操作全部用仓库里已有的能力）。

## Decisions

### D1 · 封面资产**自己生成**，不下载、不采购

- **方案 A（选中）**：仓库内脚本 `scripts/generate-seed-covers.mjs` 生成抽象渐变构图，
  输出 PNG（零依赖：`node:zlib` + 手写 CRC32 的 PNG 编码，仓库里已有
  `scripts/generate-design-icons.mjs` / `scripts/extract-design-icons.mjs` 这类「脚本产出静态资源」的先例）。
  - 版权**零风险**（自己生成的东西没有第三方权利）；
  - 合规**零风险**（抽象构图里没有二维码、没有微信号、没有真人）；
  - 可**重新生成**（脚本是事实源，图片是产物）⇒ 换配色不用重新找素材。
- **方案 B（否决）**：提交真实摄影照片。版权来源无法自证 ⇒ 不敢进公开仓库。
- **方案 C（否决）**：运行时从图库 / CDN 现拉。引入外网依赖 ⇒ 离线克隆不可复现，
  且外部素材的合规性不在本仓库控制范围内。

> ⚠️ 因此**不做**「AI 生成图」：本仓库的 AI 服务是业务用的（意图 / 召回 / 理由），
> 为几张静态图接一个模型调用没有意义，还会让「资产可复现」依赖模型版本。

### D2 · 资产放仓库根 `seed-assets/`，配一份**清单文件**

- 目录：`seed-assets/covers/*.png` + `seed-assets/manifest.json` + `seed-assets/README.md`（来源与合规声明）。
- **清单**（而不是从文件名猜）里写每张图对应哪个种子活动、对象 key 是什么、期望的内容类型。
  文件名猜映射的话，改名就会悄悄改掉绑定关系 —— 而这种错误**不会报错**，只会让某条活动没封面。
- 为什么放**仓库根**而不是 `apps/api/prisma/`：它是**跨应用**的资产
  （C 端占位图在 `apps/app/src/static/`，演示脚本在 `docs/portfolio/`），
  放根目录才不会让人以为它只属于 api。

### D3 · 对象 key **确定性**：`activities/2026/01/{种子活动 id}.png`

- 种子活动 id 本身已经是 uuid 形态（`00000000-0000-4000-8000-000000000001`），
  所以拼出来的 key **仍然满足 `isCoverKey()`**（`cover-keys.ts` 的 `COVER_KEY_PATTERN`）——
  **不用改既有 key 约定**，也就不会把 0021（封面补传）牵扯进来。
- **为什么不用随机 uuid**（`StorageService.buildCoverKey` 的做法）：
  那样每次跑都会生成**新对象** ⇒ 旧对象变孤儿、桶里越堆越多、封面地址每次都不一样
  （「重跑结果一致」这条要求直接不成立）。
- **为什么年/月固定在 `2026/01`**：key 里的年月是给人看的（便于按时间清理），
  种子资产是**固定的一批** ⇒ 固定一个桶前缀比跟着运行日期漂移更好排查。
- **为什么不用 `seed/` 之类的自定义前缀**：那要改 `COVER_KEY_PATTERN`
  ⇒ 动到发局侧的公共约定，与 0021 混在一起（本轮明确不做）。

### D4 · 建桶与公开读策略**抽成一处**，装配脚本与 `StorageService` 共用

- `StorageService.ensureBucket()` 现在是**私有方法**，只在上传路径上被触发
  ⇒ 全新环境里**如果没人发局，桶根本不存在**。装配脚本要自己建桶，
  如果把这段逻辑抄一份进脚本，就是**两份事实源**（以后改策略只改了一处 ⇒ 另一个环境炸）。
- 做法：把「HEAD → 不存在就建 → 没有策略就补一份只放开 `GetObject` 的公开读策略」
  抽成 `apps/api/src/modules/storage/bucket.ts` 里的**纯函数**（吃一个 `S3Client` + 桶名），
  `StorageService` 与装配脚本都调它。**行为不变**（`StorageService` 侧现有单测必须照过）。
- 脚本**不签发预签名 URL**（种子封面是服务端自己 PUT，不需要浏览器参与）⇒ 不碰 `S3_PRESIGN_ENDPOINT`。

### D5 · 写库**只更新**既有列，语义沿用「seed 是 upsert」

- 装配脚本对每个清单条目：`UPDATE activities SET cover_key = <确定性 key> WHERE id = <种子活动 id>`。
  **不 create 活动、不 delete 任何行。**
  ⇒ 「把某个种子条目从 `seed.ts` 里删掉再重跑」**不会**清掉库里的行
  （与 `docs/runbooks/local-dev.md` 里既有那条说明一致）。
- **只写 `cover_key`，不写 `cover_url`**：读侧 `toActivity()` 优先用
  `coverUrlOf(publicBaseUrl, coverKey)` 现算地址 ⇒ 换部署地址 / 上 CDN **不需要重跑 seed**。
  `cover_url` 列留给发局路径（那里同时写了两列）。
- 目标活动在库里**不存在**（比如种子条目被删了）⇒ **跳过并报警**，**不新建活动**。

### D6 · 对象存储不可用 ⇒ **降级不阻断**，但要吵

- compose 的 `db-init` 里，封面装配这一步**非致命**（失败只打印告警，不 `set -e` 退出）
  ⇒ `api` 照常启动，页面落既有渐变占位图。
- 为什么不做成硬失败：封面是**演示素材**，不是功能依赖；
  让对象存储的一次抖动把整套系统拖下水，是**拿可用性换好看**。
- 为什么不用「静默跳过」：静默 = 没人知道演示为什么没封面 ⇒ 必须**显式告警**
  （打印缺哪个桶 / 连不上哪个地址 / 哪个活动没配上）。

### D7 · 三个 S3 地址各司其职，**不改写 URL 里的 host**

- 装配脚本连对象存储用 `S3_ENDPOINT`（容器里是 `http://minio:9000`，宿主机跑是 `http://localhost:9000`）
  —— 它是**服务端**可达的那个。
- 公开地址用 `S3_PUBLIC_BASE_URL` 拼（浏览器可达的那个）。
- **禁止**「把 `S3_PUBLIC_BASE_URL` 拼出来的地址去掉 host 再签一遍」这类绕法：
  SigV4 的签名**覆盖 host**，换 host 就 403（既有坑 2026-12-13）。
  脚本里**根本不需要签名**：它用服务端凭据直接 PUT。

### D8 · 三个接入点，同一份脚本

| 场景                  | 怎么跑                                                                    |
| --------------------- | ------------------------------------------------------------------------- |
| 一键起整套（compose） | `db-init` 在 `prisma migrate deploy` + `seed.ts` 之后跑装配脚本（非致命） |
| 宿主机开发            | `pnpm db:seed:covers`（根脚本，与 `pnpm db:seed` 同级）                   |
| CI                    | `e2e` job 加一个 MinIO service，跑完 `db:seed` 后跑一次装配 + 校验        |

- 脚本位置 `apps/api/prisma/seed-cover-assets.ts`（与 `seed.ts` 同风格，`tsx` 直跑），
  纯逻辑（清单解析、key 推导、装配计划）拆到 `apps/api/prisma/seed-cover-plan.ts`
  —— **纯函数可单测**，与既有的 `seed-anchor.ts` / `seed-anchor.spec.ts` 同一个套路。
- compose 的 `db-init` 要**新增 MinIO 依赖**（`depends_on: minio`）
  ⇒ 顺带给 MinIO 加一个健康检查（`/minio/health/live`），别用 `service_started` 赌它已经能连。

### D9 · 验证信号做成**机械检查**，而不是「跑起来看着对」

- **单测**（不需要对象存储）：key 推导符合 `isCoverKey()`、清单解析、装配计划幂等、
  目标活动缺失时跳过。
- **资产守卫** `scripts/check-seed-assets.mjs`（挂进 `pnpm lint`）：
  清单里的每个条目都有对应文件、文件是**合法 PNG**（魔数 + IHDR 尺寸）、
  尺寸与体积在上限内、**没有多余的未登记文件**躺在目录里。
- **集成校验**（CI 的 `e2e` job）：跑完装配后断言
  ① 库里至少一条种子活动有 `cover_key`；
  ② 该 key 对应的公开地址 **GET 得到 200 且内容类型是图片**。
  —— 这就是「seed 后至少一个种子活动有真实封面可读」的机械化形态。
- **前端占位图兜底**：组件级单测钉住「`coverUrl` 为空 / 加载失败 → 渲染占位图」
  （`apps/app` 已有 `@vue/test-utils`）。**前端业务代码零改动**。

### D10 · 备选方案与否决理由（汇总）

- **把封面装配并进 `seed.ts`**（否决）：`seed.ts` 现在**不需要对象存储**也能跑
  （CI 的 `node` job、任何只想灌库的场合）。并进去 ⇒ seed 必须有 MinIO ⇒
  「只想灌库」的环境被拖下水，且违反 D6 的降级原则。
- **用 B 端发局接口去灌封面**（否决）：那是**业务路径** —— 会撞上封面归属校验、
  合规判定、官方身份绑定，而且依赖登录态；种子数据要的是**直写库**的确定性。
- **直接写 `cover_url` 列，不写 `cover_key`**（否决）：地址是**派生的**，
  写死地址就等于把部署地址焊进种子数据 ⇒ 换域名/CND 时封面全裂。

## Risks / Trade-offs

- **[自写 PNG 编码器有实现风险]** → 编码器只在 `scripts/` 里，产物（PNG）入库并由
  `check-seed-assets.mjs` 校验魔数与尺寸；万一编码器出问题，**重写生成脚本不影响资产本身**。
- **[MinIO 启动时序]** → compose 给 MinIO 加健康检查、`db-init` 依赖它；
  脚本侧再加**有上限的重试**（不是死等），避免「容器刚起就连接失败」这种一次性抖动。
- **[CI 时长]** → `e2e` job 多一个 MinIO service（镜像已在本仓库 compose 里用过，Docker 缓存可复用）。
- **[仓库体积]** → 4–5 张渐变图，控制在**几十 KB** 量级；守卫脚本卡体积上限。
- **[`cover_key` 里出现活动 id]** → 活动 id 本来就是公开的（详情页 URL 里就有），
  不新增信息暴露；换来的是「key ↔ 活动」一眼可查。
- **[降级不阻断 = 可能「悄悄没封面」]** → 用**显式告警 + CI 机械断言**两头夹住：
  本地看得见告警，CI 红了。
- **[回滚后残留]** → 回滚（revert）之后，库里可能残留 `cover_key` 指向已删对象
  ⇒ 页面落占位图，**无害**；不需要额外的清理脚本。

## Migration Plan

- **数据库迁移：无。** `activities.cover_key` / `cover_url` 两列早已存在（`schema.prisma`）。
- **跨端契约：无变更** ⇒ 不跑 `pnpm codegen`，`packages/api-client` 零漂移。
- **部署步骤**：
  1. 合并本 change（资产 + 脚本 + compose/Dockerfile/CI 改动 + 文档）；
  2. 全新环境 `docker compose --profile full up -d --build` ⇒ `db-init` 自动完成装配；
  3. 已有环境想立刻看到封面 ⇒ 手动跑一次 `pnpm db:seed:covers`（幂等，可反复跑）。
- **回滚**：revert 提交即可；**可选**手工清掉对象与 `cover_key`
  （不清也不影响功能 —— 前端落占位图）。

## Open Questions

- 封面最终是 **4 张还是 5 张**、分别挂哪几条种子活动（目前取「一条官方 + 三条不同类目」）——
  **可在 apply 阶段定**，不影响方案与任务拆分（清单文件是数据，改数据不改代码）。
- 0021（已发布活动补传）是否复用本轮的确定性 key 形态 —— **本轮不做决定**，
  0021 的 proposal 里单独评估。
