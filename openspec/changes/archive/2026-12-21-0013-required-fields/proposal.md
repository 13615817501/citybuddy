# Proposal

## Why

发局写侧有两个关键字段当前是**可省略**的，导致 MVP 闭环在「成局 → 线下相认」这一步实际断掉：

1. **团长联系方式可省略** ⇒ 报名成功的搭子拿不到团长手机号，页面只能显示「当前无法通过平台联系团长」。
   PRD §4 的「报名成功后展示团长联系方式与集合信息，双方线下自行相认」这一条，对相当一部分活动是不成立的。
2. **活动区域可省略** ⇒ 活动只落到城市一级，结构过滤（城市 + 区域）在同城范围内退化成城市维度，
   地点行也只写到城市，匹配理由变粗。

这两项一旦收紧就是**写模型的破坏性变更**（共享契约 + API DTO + B 端官方发局共用同一份），
所以必须**单独一个 change 一次做完**，并同步 PRD 与规格 —— 不允许「先改代码、文档以后再说」，
那正是「代码与 PRD/spec 分叉」的老问题。

## What Changes

- **BREAKING** 发局写模型收紧两项必填：**活动区域（城市 + 区）** 与 **团长联系方式**。
  - C 端发局页：选择器必须选到区一级；未选区域时不能提交并给出明确提示；
    团长联系方式输入框带必填星号、格式校验 `1[3-9]\d{9}`、错误红字落在输入框下方且不撑开布局。
  - B 端官方发局：**同一套必填口径**（共用同一份契约与 DTO，不给运营开后门）。
- **BREAKING** 跨端契约变更：`CreateActivitySchema.district` 由可空改为必填、
  `hostContactPhone` 由可空改为必填；`AdminCreateActivitySchema`（= `CreateActivitySchema.extend`）
  随之同步收紧 ⇒ 需重跑 `pnpm codegen` 更新 `packages/api-client`。
- **读模型保持兼容**：`ActivitySchema.district` / `districtCode` 仍为可空。
  历史活动（含 seed 里 27 条没有手机号的活动）照常可读，报名成功页仍按既有口径说明
  「当前无法通过平台联系团长」，**不改读接口形状、不加数据库迁移**。
- **检索侧不变**：意图里的区域约束仍可选（只是发局写侧更严），不连带改召回与评测口径。
- **文档同步**：PRD §4.1 的「城市必选、区域可选」改为「城市与区域均必选」，并写明团长联系方式为发局必填项；
  三份主 specs 的相关 Requirement 与 Scenario 按 OpenSpec 规矩 **REMOVED + ADDED 换名**改写。

## Capabilities

### New Capabilities

无 —— 本次不引入新的能力域，只收紧既有能力的发局写侧。

### Modified Capabilities

- `c-end-create`: 「发局页可填写活动信息」与「发局页填写团长联系方式」两条 Requirement 收紧；
  「省略集合特征与团长联系方式」场景删除并换名改写为「省略集合特征」，另补两条缺失必填项的场景。
- `activity-publishing`: 「校验发局必填信息」增列活动区域与团长联系方式两项必填；
  「发局可填写团长联系方式」由「可省略」改为必填，其「省略了团长联系方式」场景删除。
- `b-end-admin-console`: 「官方种子活动发布页」的必填项与普通发局统一（含活动区域与团长联系方式），
  其「必填项缺失」场景换名改写并补一条官方发局同样要求选择活动区域。

> `c-end-activity-detail` 与 `enrollment` 的「未提供团长联系方式」是**条件式**表述
> （历史活动仍可能没有），行为不变 ⇒ 不需要 delta，但要有测试证明历史活动仍走该分支。

## Impact

- **共享契约**（`packages/shared/src/contracts/activity.ts`）：`CreateActivitySchema.district`、
  `CreateActivitySchema.hostContactPhone` 由可空改必填；`AdminCreateActivitySchema` 随之收紧。
  `packages/shared/test/official-activity.spec.ts` 里「hostContactPhone 仍可省略」一条**必须改写**。
- **API DTO**（`apps/api/src/modules/activity/dto/activity.dto.ts`）：`CreateActivityDto.district`、
  `.hostContactPhone` 去掉 `@IsOptional()`、改必填；`AdminCreateActivityDto` 继承同一条 ⇒ B 端一并收紧。
  另需 `apps/api/src/modules/admin/dto/official-activity.dto.ts` 的继承链保持一致。
- **OpenAPI / codegen**：契约与 DTO 变更后必须跑 `pnpm codegen` 更新 `openapi.json`
  与 `packages/api-client/src/generated/**`（禁止手改生成物）。
- **B 端**（`apps/admin`）：官方种子活动发布页的区域选择器与团长联系方式字段要跟着必填，
  且**提交前本地校验**要给出与后端一致的缺失项提示。
- **C 端**（`apps/app`）：发局页选择器由「区域可选」改为「必须选到区」；
  未选时按钮不可提交并说明缺哪一项；团长联系方式加必填标记与格式红字。
- **seed**（`apps/api/prisma/seed.ts`）：27 条既有活动**一条都没有 hostContactPhone**。
  seed 直写 Prisma、绕过 DTO ⇒ 不会被新校验拦下；但这批数据正好是「历史无手机号」的兼容样本，
  **不得为了好看给它们补手机号**（那会毁掉兼容性的验证前提）。
- **评测集**（`evals/queries.json`）：只有检索 query，不创建活动 ⇒ **不受影响**；但「城市必选、区域可选」
  这条检索口径**保持不变**，本次不得连带改写。
- **单测 / e2e**：API 单测（发局必填校验）、shared 单测（契约）、C 端 e2e `c04-create`
  （需补「未选区域不能发布」「未填手机号不能发布」两条；既有「团长没填联系方式 → 说明无法联系」
  须继续通过，即历史兼容的证明）。
- **PRD / 规格同步**：`docs/product/prd.md` §4.1；`openspec/specs/{c-end-create,activity-publishing,b-end-admin-console}/spec.md`。
- **历史数据兼容**：读模型与 `GET /activities` 响应形状**不变** ⇒ 旧客户端不受影响；
  收紧只作用于**写路径**，没有存量数据需要回填。
- **迁移与回滚**：**不需要数据库迁移**（列已存在且可空，本次只收紧应用层校验）⇒ 无数据风险；
  回滚只需回退契约与 DTO 的必填声明（保留 nullable 的读模型即自动兼容，无需数据修复）。

## Out of Scope

- 不改后端分类枚举、不新增任何契约字段（只把既有两项从可空改为必填）。
- **不加数据库迁移**、不改已合并的迁移文件、不回填历史数据的手机号或区域。
- 不改读模型的可空性（`district` / `districtCode` 仍可空，历史活动照常可读）。
- 不做定位与公里级距离、不显示「距你 X km」、不申请位置权限。
- 不假显示「官方图片安全检测通过」（检测仍发生在发局时）。
- 不做平台内聊天、不引入站内消息能力。
- 不改检索 / 召回侧的区域可选口径，不动评测集 query。
- **不把团长联系方式与活动区域拆成两个 change** —— 两者共用同一次写模型收紧，必须同批落地。
