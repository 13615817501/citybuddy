# Change：发局与状态流转（0005a-publish-and-status）

> **模块**：C 端发局链路 —— 发局必填校验 → 活动状态随时间流转 → 仅发起人可取消 → 封面图可上传
> **能力域**：`activity-publishing`（行为规格已存在于 `openspec/specs/activity-publishing/spec.md`）
> **依赖**：`0004a-login-and-account`（已归档 —— 发局是登录之后的第一环，令牌与账号是前置）
> **排期**：W2 前半（12/01 投递口径的必绿模块之一）
> **覆盖需求编号**：P1（校验必填）、P4（仅发起人取消）、P5（状态自动流转）
> **附带缺口**：roadmap 缺口台账③「封面图上传（对象存储直传）」—— 接口归 0005a，部署归 0009a
> **可归档最低条件**（见 `docs/plan/roadmap.md` 模块总表第 4 行）：
> 必填校验拒掉三类非法输入；状态按时间自动流转；仅发起人可取消；封面图可上传

## Why

发局是 MVP 演示链路的第三环（「登录 → 找局 → **发局** → 报名 → 找局页面」），也是冷启动兜底策略的出口 ——
`0003` 的冷启动逻辑已经把「无结果时强引导用户自己发局」写进了规格，但**发局这条路现在只通了一半**：

1. **P5 状态流转根本没实现**。`activities.status` 落库是 `OPEN/FULL/CANCELLED/OFFLINE`，
   而「进行中」「已结束」这两个状态既不在库里、也不会出现在接口返回里 ——
   `ActivityStatus` 契约里明明有 `ongoing`/`completed`，实际从没被返回过。
   连带的后果：广场列表按 `scheduledAt` 升序排，**已经结束的活动永远排在最前面**，
   用户打开广场第一眼看到的是一屏过期活动。
2. **P1 缺一环**。「开始时间已过」「固定费用缺金额」两类非法输入已被 `activity.service.ts` 拦住，
   但「缺标题」拦得没有反馈 —— class-validator 的默认文案是笼统的「请求参数不合法」，
   C 端拿不到「标题必填」这句话。发局表单有六个字段，缺哪个要说得清。
3. **P4 有实现但没边界**。`cancel()` 已经实现了「仅发起人可取消」，但没有回答
   「活动开始后还能取消吗」。MVP 没有站内消息也没有微信服务通知（PRD 硬约束），
   开始后再取消 = 报名者到场扑空且无人告知。另外非发起人取消现在返回 `ROLE_REQUIRED` ——
   那是 B 端角色不匹配的码，用在这里语义不对。
4. **封面图没有上传通道**。PRD 的发起活动页第一个字段就是封面图，
   而 `activities.cover_url` 至今**全为 null** —— 没有任何写入路径。缺口台账③一直挂着。

这四件事共用同一条发局链路与同一个 `Activity` 契约，拆开做会让「发局」长期处于半可用状态；
而 0005a 已经是 **12/01 投递口径的必绿模块**，没有推迟的余地。

## What Changes

- **发局必填校验收口到一处**：三类非法输入（缺标题、开始时间已过、固定费用缺金额）
  各自独立成一条规格，错误响应统一按契约的 **422 / `VALIDATION_ERROR`** 返回，
  并**指明是哪个字段不合法**。校验语义由业务层显式表达，不再依赖框架默认文案，
  保证后端行为与 `packages/shared` 的 `CreateActivitySchema` 一致。
- **活动状态改为「惰性判定」**：`ongoing` / `completed` **不落库**，在读取时按
  `scheduledAt + durationMinutes` 与当前时间算出来；库里只保留不随时间变化的状态
  （`DRAFT/OPEN/FULL/CANCELLED/OFFLINE`）。系统停机期间活动的状态仍然正确 ——
  **不引入任何定时任务**（主规格 P5 的 Scenario 明确要求这一点）。
- **广场列表不再展示已结束的活动**：列表只返回「未开始 + 进行中」；
  已结束的活动按 id 仍可访问详情，状态显示为已结束且不可报名。
- **取消规则补边界**：只有发起人可取消；**活动到达开始时间后不可取消**
  （返回 422 `ACTIVITY_ALREADY_STARTED`）；已取消 / 已下架不可重复取消；
  非发起人返回 403 且错误码改为语义正确的 `ACTIVITY_NOT_HOST`。
- **封面图走对象存储直传**：新增 `POST /activities/cover-upload-url`，
  返回预签名 PUT 地址、对象 key 与公开地址；客户端把文件直传对象存储，
  发局时只回传对象 key，**文件流不经过业务后端**。后端按配置的公开地址派生封面图 URL 并落库；
  对象存储不可用时返回 503 `STORAGE_SERVICE_UNAVAILABLE`，不影响不带封面图的发局。
- **发局请求体不再接受外链封面图 URL**：改为提交对象 key，封面图地址由后端派生 ——
  避免客户端塞任意外链，也避免公开地址随部署变化时需要批量改库。

### Out of Scope（本次不做）

- **文本合规检测与封面图内容审核（P2）** —— 归属 `0005b`。
  本 change 允许「封面图未审核即发布」这一中间状态存在（审核位留到 0005b 补）。
- **AI 帮写文案（P3）** —— 归属 `0005b`。
- **满员（`full`）判定与原子占名额** —— 归属 `0006a`。本 change 只保证
  `full` 这一状态在契约里存在，不负责把活动改成满员。
- **报名接口本身与「已结束不可报名」的报名侧拦截** —— 归属 `0006a`。
  本 change 只保证活动状态被正确判定并返回，报名侧据此判断。
- **B 端强制下架、敏感词库、举报处理（T2–T7）** —— 归属 `0007`。
  本 change 读的「已下架」是 `0007` 之后才会写入的状态，本期只会读到空值。
- **C 端发局页面与图片上传交互** —— 归属 `0008c`。本 change 只提供接口与契约。
- **对象存储的部署形态**（生产桶、CDN、域名、备份策略） —— 归属 `0009a`。
  本期只要求本地 MinIO 可用。
- **用户头像上传、图片裁剪 / 压缩 / 格式转换** —— 无规格、无归属模块。
  本 change 的上传通道**按可复用设计**，但契约只覆盖活动封面图。
- **报名人通知（站内消息 / 微信服务通知）** —— MVP+（PRD 硬约束：平台内异步消息后置）。
  这也是「活动开始后不可取消」的核心理由。
- **活动编辑、改期、重新发布** —— 无规格、无归属模块，留后续迭代。

## Capabilities

### New Capabilities

- 无。封面图直传是发局能力的一部分，归入既有的 `activity-publishing`，
  不另造近似重复的能力名。

### Modified Capabilities

- `activity-publishing` —— 四条增量：
  1. **MODIFIED**「校验发局必填信息」：三类非法输入各自独立成 Scenario；
     明确错误响应**指明缺失字段**、统一 **422 / `VALIDATION_ERROR`**；
     固定费用模式下金额必须为**正数**（0 与缺省都拒绝）。
  2. **MODIFIED**「活动状态随时间自动流转」：明确「进行中 / 已结束」是**读取时按时间算出来的、
     不落库**，「已取消 / 已下架」才是**库里存着的状态**；
     补「列表不展示已结束的活动」「已结束的活动仍可查看详情」「时间边界取哪一边」
     三个 Scenario。
  3. **MODIFIED**「只有发起人可以取消活动」：补「活动到达开始时间后不可取消」
     「非发起人返回专属权限错误码」两条 Scenario，并明确取消原因会被记录。
  4. **ADDED**「支持封面图直传」：预签名地址获取、直传、对象 key 回传、
     **文件不经过业务后端**、类型与体积上限、对象存储不可用时的行为。

> 规格增量见 [`specs/activity-publishing/spec.md`](specs/activity-publishing/spec.md)。

## Impact

- **受影响代码**：
  - `apps/api/src/modules/activity/`（`activity.service.ts` 校验与状态判定、
    `activity.repository.ts` 列表筛选与写入、`dto/activity.dto.ts` 校验与响应、
    `activity.controller.ts` 新增上传地址端点）
  - `apps/api/src/modules/storage/`（**新增**：S3 客户端封装、预签名地址生成、公开地址派生）
  - `apps/api/src/config/app.config.ts`（S3 相关环境变量）
  - `apps/api/prisma/schema.prisma`（`activities` 加 `cover_key` 列）
  - `packages/shared/src/contracts/activity.ts`（发局请求体、封面图上传请求/响应 schema）
  - `packages/shared/src/contracts/common.ts`（新增错误码 `ACTIVITY_NOT_HOST`）
- **受影响端**：业务后端（`apps/api`）+ 共享契约（`packages/shared`）+ 生成客户端（`packages/api-client`）。
  **前端不改动** —— C 端发局页在 `0008c`。
- **数据变更**（需 Prisma 迁移）：
  - `activities` 加 `cover_key`（对象存储 key，`VarChar(300)`，可空）；
  - `cover_url` 列**保留并继续写入**由 key 派生出的公开地址 —— 现有读取路径（`toActivity`）零改动，
    key 是事实源，URL 是派生值。
- **跨端契约变更**：
  - **破坏性变更（唯一一处）**：`CreateActivitySchema` 的 `coverUrl` 字段**改为 `coverKey`**。
    **兼容期策略**：当前 `apps/app` 与 `apps/admin` **尚未引用** `packages/api-client`
    （C 端发局页在 `0008c` 才建），**无现存调用方需要迁移**，不需要版本前缀；
    本次即把契约切到最终形态，避免中间形态再改一次。
    响应体的 `Activity.coverUrl` **不变**（仍是可访问地址），`ActivityStatus` 枚举**不变**
    （`ongoing`/`completed` 早就在契约里，只是从没被真正返回过）。
  - **纯新增**：错误码 `ACTIVITY_NOT_HOST`（枚举新增键，既有键不受影响）与
    `STORAGE_SERVICE_UNAVAILABLE`（对象存储不可用，503）。
  - `cancel` 端点的错误码由 `ROLE_REQUIRED` 改为 `ACTIVITY_NOT_HOST` —— 语义修正，
    无现存调用方受影响；`docs/api/README.md` 的错误码表同步更新。
- **外部依赖**：新增两个 npm 包 `@aws-sdk/client-s3`、`@aws-sdk/s3-request-presigner`。
  选型依据：`infra/docker/README.md` 已记录「MinIO 与 AWS SDK 的兼容性在本地实测通过
  （含预签名 URL）」，不自己实现 SigV4。
- **配置变更**：新增环境变量 `S3_PUBLIC_BASE_URL`（公开访问地址前缀）与
  `S3_UPLOAD_URL_TTL_SECONDS`（预签名地址有效期，默认 900 秒）；
  `S3_ENDPOINT` / `S3_REGION` / `S3_ACCESS_KEY` / `S3_SECRET_KEY` / `S3_BUCKET` /
  `S3_FORCE_PATH_STYLE` 已在 `.env` 与 `.env.example` 中存在，本 change 只需把它们**接进配置校验**。
  需同步 `.env.example` 与 `docs/api/README.md`。
- **文档变更**：`docs/api/README.md`（接口清单 + 错误码表）、`docs/plan/roadmap.md`
  （缺口台账③状态）、`docs/notes/pitfalls.md`（新增踩坑当场记）。

## Risks

| 风险                                    | 影响                                       | 缓解                                                               |
| --------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------ |
| 时间判定被实现成「定时任务刷新状态」    | 系统停机期间状态错误，且违背 P5 明文要求   | 规格写死「不落库、读取时算」；单测断言不同时间点下同一活动的状态   |
| 已结束的活动仍出现在广场列表顶部        | 用户第一眼看到过期活动，观感与可信度都受损 | 列表查询按结束时间过滤；单测断言列表不含已结束活动                 |
| 对象 key 存了但公开地址配错，封面图 404 | 封面图发出去就是裂图，且难以发现           | 预签名地址与公开地址都由同一份配置派生；冒烟脚本实际拉一次封面图   |
| 客户端把文件经业务后端中转              | 后端带宽与内存被大文件打爆                 | 规格明写「文件流不经过业务后端」；后端只签发地址，不接收文件流     |
| 引入 AWS SDK 拖慢冷启动 / 增大镜像      | 部署变慢、镜像变大                         | SDK 惰性加载（用到才初始化客户端）；镜像体积变化在提测前记录       |
| 封面图未审核即可发布                    | 违规图片短期可见                           | 归属 `0005b`，本 change 只留位；审核位在 0005b 补齐前不开放运营    |
| 「开始后不可取消」与用户预期不符        | 用户在活动开始后点取消被拒                 | 错误文案直说「活动已开始，无法取消」；发起人想改只能私下通知报名者 |
