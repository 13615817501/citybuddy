# Proposal

## Why

演示用的种子活动**一直没有封面**：封面图要么是空，要么是当初为了做作品集截图**临时往本地
MinIO 补的占位图**——补图脚本与图片**都不入库**（README 与 `docs/portfolio/README.md`
都写着「种子封面是占位图，可复现的补图另开 change」）。

后果有三个：

1. **克隆仓库的人拿不到封面** —— 广场与详情页上是一排渐变占位图，演示效果打折；
2. **作品集截图不可复现** —— 截图里那几张图在别人机器上不存在；
3. **没法用机械手段验证「封面这条链路是通的」** —— 现在只能说「本地补过图」，
   CI 里没有任何一步会检查「种子活动确实有可读封面」。

所以本 change 把种子封面从「临时手补」变成「**入库、可复现、可机械校验**」。

## What Changes

- **新增 `seed-assets/` 目录**：3–5 张封面图 + 一份清单文件。
  图片**全部由仓库内的脚本生成**（`scripts/generate-seed-covers.mjs`，零依赖），
  内容是抽象的渐变构图 —— **不含真人照片、二维码、微信号或任何引流内容**，
  也不使用受版权保护的第三方素材（这是「不提交未脱敏资产」的正面回答：
  自己生成的东西没有脱敏问题）。
- **新增装配脚本 `apps/api/prisma/seed-cover-assets.ts`**：
  建桶 → 上传对象 → 把对象标识写回种子活动，**幂等**（重跑覆盖同一批对象与同一批字段，
  不产生重复活动、不产生孤儿对象）。
- **对象标识是确定性的**：形如 `activities/2026/01/{种子活动 id}.png`
  —— 种子活动 id 本身就是 uuid，所以**仍然满足既有的封面 key 约定**
  （`isCoverKey()` 校验通过），重跑是「覆盖同一个对象」而不是「再造一个新对象」。
- **写库语义沿用既有约定**：只**更新**种子文件里列出的那些活动，
  **不新建活动、不删除库里的行** ⇒ 把某个种子条目从 `seed.ts` 里删掉再重跑，
  库里的行仍在（与「seed 是 upsert」那条既有说明一致）。
- **对象存储不可用时不阻断启动**：封面装配这一步失败要**显式告警**，
  但整套系统仍能起来，页面落到设计系统内的渐变占位图
  （**这是既有行为**，本轮只补测试把它钉住，不改前端代码）。
- **三个 S3 地址口径不变**：装配脚本用 `S3_ENDPOINT`（服务端可达的那个）连接对象存储，
  用 `S3_PUBLIC_BASE_URL` 拼公开地址，
  **绝不改写预签名 URL 里的 host 来绕过 SigV4**（签名覆盖 host，改了就是 403）。
- **验收信号进 CI**：`e2e` job 增加一个 MinIO 服务，跑完种子数据后跑一次封面装配，
  并断言「至少一条种子活动有可读封面（对象可取回 + 库里有对应标识）」。
- **文档同步**：`README.md` 与 `docs/portfolio/README.md` 里「种子封面是占位图、不入库」
  那一段改写；`docs/runbooks/local-dev.md` 补一节；`docs/plan/roadmap.md` 登记 0014；
  `docs/notes/pitfalls.md` 记本轮踩到的坑。

## Capabilities

### New Capabilities

无 —— 本次不引入新的能力域。种子封面属于**交付形态**的一部分
（`delivery-infrastructure` 已经owns「启动完成即具备可演示的数据」这一条），
不另造一个近似的「seed-data」能力。

### Modified Capabilities

- `delivery-infrastructure`: **新增**一条 Requirement「种子数据带可复现的封面资产」——
  规定「全新检出即可自动就位」「重跑结果一致」「删种子条目不删库行」
  「对象存储不可用时不阻断启动、页面落默认占位图」「封面资产来源可核查」这五条可观察行为。
  其余 Requirement（镜像构建、验证信号、契约发布、文档一致）**行为不变** ⇒ 不做 delta。

## Impact

- **跨端契约：不变**。`ActivityDto.coverUrl` / 发局体 `coverKey` 早已存在
  （`packages/shared/src/contracts/activity.ts`），读侧本来就是「库里存 key、地址现算」
  ⇒ **不需要改 `packages/shared`，不需要跑 `pnpm codegen`，无破坏性变更**。
- **数据库 schema：不变**。`activities.cover_key` / `activities.cover_url` 两列早已存在
  ⇒ **不需要 Prisma 迁移**，本轮只写这两列（只写 `cover_key`，`cover_url` 仍由读侧现算）。
- **API / DTO / OpenAPI：不变**（没有任何端点或字段变化）。
- **新增文件**：`seed-assets/`（图片 + 清单 + 来源说明）、
  `scripts/generate-seed-covers.mjs`、`scripts/check-seed-assets.mjs`、
  `apps/api/prisma/seed-cover-assets.ts`、`apps/api/prisma/seed-cover-plan.ts`（纯函数，可单测）、
  `apps/api/test/seed-cover-assets.spec.ts`、`apps/app/test/cover-placeholder.spec.ts`。
- **改动文件**：
  - `apps/api/src/modules/storage/` —— 把「建桶 + 补公开读策略」抽成**一处**可复用实现
    （`StorageService` 与装配脚本共用，**不复制第二份**）；
  - `apps/api/Dockerfile` —— builder 阶段把 `seed-assets/` 拷进去（容器里才拿得到图片）；
  - `docker-compose.yml` —— `db-init` 增加 MinIO 依赖与 S3 环境变量，并在种子之后跑装配步骤
    （**该步非致命**：失败只告警，不挡住 `api` 启动）；
  - `package.json`（根）/ `apps/api/package.json` —— 加 `db:seed:covers` 之类的脚本；
  - `.github/workflows/ci.yml` —— `e2e` job 加 MinIO service + 跑装配 + 断言；
  - 文档：`README.md`、`docs/portfolio/README.md`、`docs/runbooks/local-dev.md`、
    `docs/plan/roadmap.md`、`docs/notes/pitfalls.md`、交接单。
- **前端**：`apps/app` **不改业务代码** —— 封面为空或加载失败时落渐变占位图是既有行为
  （`activity-card.vue` / `plaza-card.vue` + `ACTIVITY_COVER_PLACEHOLDER`），
  本轮只补一条组件级单测把它钉住。

## Out of Scope

- **0021（已发布活动补传 / 更换封面）** —— 明确**不在本轮**。用户已拍板：
  **0014 合并进 main 之后**再单独开 0021 的 proposal。
- **发局侧封面上传** —— 已有（0005a 接口 + 0008c-1 C 端发局页），本轮**一行不改**。
- **不引入付费/外网素材**：不下载第三方照片、不接图库、不做 AI 生成图
  ⇒ 版权与合规风险一律不引入。
- **不改 S3 配置项的命名与默认值**，不新增 `.env` 变量。
- **不做 B 端批量补图 / 运营侧的封面管理界面**。
- **不改 `apps/ai-service`**、不改检索与评测口径、不改 PRD。

## 影响面一览（评审用）

| 面                     | 变不变                  | 说明                                                      |
| ---------------------- | ----------------------- | --------------------------------------------------------- |
| `packages/shared` 契约 | **不变**                | `coverKey` / `coverUrl` 已存在，无需 codegen              |
| Prisma schema / 迁移   | **不变**                | `activities.cover_key` 已存在                             |
| API 端点 / OpenAPI     | **不变**                | 无新端点                                                  |
| C 端页面               | **不变**                | 占位图兜底是既有行为，只补测试                            |
| B 端                   | **不变**                | 不做运营侧封面管理                                        |
| 对象存储               | **写入对象 + 读现有列** | 用既有三个 `S3_*` 口径，不改写 host                       |
| 部署形态               | **变**                  | compose 的 `db-init` 多一步（且非致命）、镜像多拷一个目录 |
| CI                     | **变**                  | `e2e` job 多一个 MinIO service 与一步校验                 |
| 文档                   | **变**                  | README / 作品集 / runbook / roadmap / pitfalls / 交接单   |
