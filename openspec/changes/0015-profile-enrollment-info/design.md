# Design

> 动机见 [`proposal.md`](proposal.md)；本文件只讲**怎么落地**与**为什么这么选**。
> 行为契约见 [`specs/`](specs/)。

## Context

- **现状**：`GET /enrollments/mine` 返回 `EnrollmentDto`（`activityId` / `userId` / `status` / …），
  **没有活动标题**；C 端个人中心把 `activityId.slice(0, 8)` 当标题渲染，状态英文直出。
- **既有契约**：`packages/shared/src/contracts/enrollment.ts` 的 `EnrollmentSchema`
  —— 同一个 schema **既**用于「报名列表」**也**用于「报名详情/创建响应」（`packages/shared` 复用）。
- **既有读模型**：`apps/api/src/modules/enrollment/enrollment.repository.ts`
  已有一条「按用户取报名」的查询；`enrollment.service.ts` 把行映射成 DTO。
- **前端**：`apps/app/src/pages/profile/index.vue` 用 `enrollmentApi.listMine()` 拉数据，
  `participatedItems` 是 `myEnrollments.filter(e => e.status !== "cancelled")`。

## Goals / Non-Goals

**Goals:**

- 「我参与的」一眼能认出是哪个局，并能点进去。
- 契约**纯新增**（additive）⇒ 老客户端与老数据都不受影响。
- 一次查询拿全（**无 N+1**）。

**Non-Goals:**

- 不把「我参与的」做成卡片流（不加封面图/地点/费用）。
- 不做分页与搜索。
- 不动「我发起的」（它已经是完整活动对象）。
- 不修「三路召回」文案（0010a 拍板的历史叫法，不在本轮）。

## Decisions

### D1：活动标题取**当前值**，不做报名时的快照

**决策**：读模型 join 活动表拿**当前**标题与开始时间。

**为什么**：快照（报名时把标题写进报名记录）会让列表显示**过时**的名字 ——
团长改了标题，用户在「我参与的」里看到的还是旧名，点进去对不上。
当前值永远与详情页一致。

**代价**：报名与活动之间多一个 join（已在同一个查询里，不额外往返）；
活动被删时字段为 `null` ⇒ 前端要处理「拿不到标题」这一态（显示「活动已删除」）。

### D2：只加两个字段 —— **标题 + 开始时间**

**决策**：`activityTitle`（`string | null`）+ `activityStartsAt`（`string | null`），
放在**新建的** `MyEnrollmentSchema` / `MyEnrollmentDto` 里（Owner 2026-12-22 拍板）。

**为什么**：列表要解决的是「**这是哪个局、什么时候**」。
标题能认出是哪个局，时间能认出是不是还没开始 —— 这两个就够定位了。

**备选**

| 备选                                      | 为什么不选                                                                                                                                            |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 加封面图 / 地点 / 费用 / 团长昵称         | 「我参与的」不是广场 —— 那些信息点进详情页就有。每多一个字段就多一处要跟着改（契约 + DTO + 读模型 + drift + 前端 + 文档），而收益是「列表好看一点」。 |
| 只加标题                                  | 时间是最容易忘的定位信息（同一场羽毛球局每周都有），**不加分不清是上周还是这周**。                                                                    |
| 把整个 `ActivityDto` 塞进 `EnrollmentDto` | 契约会胖一大圈，且**耦合**了报名与活动两个生命周期（活动改字段 ⇒ 报名契约跟着动）。                                                                   |

**代价**：前端要按「标题 + 时间」两行排版，不是纯标题。

### D3：状态中文在前端映射，不动后端枚举

**决策**：前端把 `confirmed` / `attended` / `pending` / `cancelled` 映射成中文文案。

**为什么**：后端枚举是**数据**，文案是**呈现** —— 文案属于前端；
且 PRD 要求「统一用中文文案」。现在 `pending` 直出英文，是漏了映射。

**代价**：多一张枚举 → 文案的映射表（前端局部常量，不进共享包）。

### D4：整行可点击，`uni.navigateTo` 到活动详情

**决策**：列表项整行 `@click` → `uni.navigateTo('/pages/activity-detail/index?id=…')`。

**为什么**：详情页是**已经存在**的路由（广场/找局都这么跳），
复用它就不必新造一个「报名详情页」。

**代价**：从个人中心进详情页后**不能直接「返回」到个人中心**吗？—— 能：
`navigateTo` 会压栈，个人中心还在栈里，返回即回个人中心 ✓。

### D5：契约**新增专用类型**，走 `dto-drift` + `pnpm codegen`

**决策**：**新建** `MyEnrollmentSchema` / `MyEnrollmentDto`（**`EnrollmentSchema` 一字不改** ——
Owner 2026-12-22 拍板：**报名创建/详情响应不该带活动标题/时间**）。
两个字段用 **nullable**（`.nullable()`，不是 `.optional()`：键必须在，只是值可能为 `null`）。

**为什么**：`nullable` 而不是 `optional` ⇒ **每个响应都有这两个键**
（值可以是 `null`）⇒ 前端不必写 `'activityTitle' in e` 的判断，
而且「键缺失」永远是契约漂移（会被 `dto-drift` 逮住）。

**兼容**：纯新增（**新端点形状**）⇒ 老客户端只认老的 `EnrollmentDto`，不受影响；
`openapi.json` 与 api-client 由 `pnpm codegen` 重新生成（**不手改**）。

### D6：一个查询里 join 出活动信息，禁止 N+1

**决策**：`findMineByUser` 改成一次 join（或 `include`），DTO 映射时一并取出。

**为什么**：逐条取详情 = 1 + N 次查询；个人中心一次可能十几条 ⇒ 十几次往返。
**规格里也写死了「查询次数不随记录数增长」**（这是可测的）。

**代价**：查询变宽（join 活动表的两列）—— 可接受。

## Risks / Trade-offs

- **[Risk] `EnrollmentSchema` 被「报名列表」与「报名详情」共用** ⇒
  新字段在**报名创建响应**里也会出现（值可能是 `null` 或该活动的标题）。
  ⚠️ 需要确认：报名响应里带活动标题**是否是想要的**（多半无害，但要在实现时对齐，
  或者把读模型的 DTO 与写入的 DTO 分开）。
  → 记在 tasks 的第 0 步：**先确认 DTO 复用面**。
- **[Risk] 前端「活动已删除」这一态没有设计稿** ⇒ 按占位文案处理（不编造标题）。
- **[Trade-off] 契约字段只加两个** ⇒ 列表信息量有限；
  真要卡片流时**另开 change**（那时是 UI 需求，不是这次的缺陷修复）。

## Migration Plan

**无数据库迁移** —— 标题与开始时间都在 `activities` 表里，读模型 join 出来即可。

数据兼容：报名记录本身**不新增列** ⇒ 历史数据天然可用。

回滚：还原本轮的契约与代码改动即可（`pnpm codegen` 需要重跑一次把生成物退回去）。

## Open Questions

- ~~「我的报名」接口是否要单独一个响应类型？~~ ⇒ **已定（Owner 2026-12-22）**：
  **拆** —— 新建 `MyEnrollmentSchema` / `MyEnrollmentDto`，
  `EnrollmentSchema` / `EnrollmentDto` **一字不改**（design D5）。
- ~~「活动已删除」的占位文案？~~ ⇒ **已定（Owner 2026-12-22）**：
  **「该活动已下架或不存在」** —— 标题/时间为 `null`，**不编造、不用 id 前 8 位**；
  列表项**仍可点击**，但**详情页要���空态**（不展示任何旧内容）。
