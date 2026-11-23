# Design

## Context

0006c 已实现评价后端（`PUT /activities/{activityId}/reviews/{revieweeId}`）与信用分自动计算，MeProfileDto 已包含 creditScore / ratingAverage / ratingCount / fulfillmentRate / attendedCount / absentCount。但 C 端没有任何评价入口，PRD §3 第 5 步的闭环缺最后一环。同时 PRD §4.1 要求个人中心展示数据面板与我的活动两栏 tab，并在 MVP 阶段支持导出报名表（缺口台账 ⑤）。

当前 C 端已有：广场页、AI 找局页、详情页、发局页；底部导航栏只放开「发起」tab（0008c-1 约束：「我的」归 0008c-2）。后端已有：`GET /enrollments/mine`（我参与的）、`GET /activities`（可按 hostId 过滤但我发起的需新端点）。

## Goals / Non-Goals

**Goals:**

- C 端个人中心页（设计稿 C06）完整落地，数据面板与我的活动两栏 tab 可用。
- 评价提交 UI 闭环：团长可在 C 端对已结束活动的参加者提交评价。
- 导出报名表：后端生成 CSV 下载链接，仅发起人可导出，名单不含紧急联系人。
- MeProfileDto 补齐 hostedCount 字段（发起次数）。

**Non-Goals:**

- 不做信用分变动历史的 C 端详情页（后端已有 `GET /users/me/credit-records`，详情页归 0009b）。
- 不做 B 端导出报名表（B 端已有名单查看，CSV 导出归 0007）。
- 不做「我发起的」活动管理（取消活动复用现有 `POST /activities/:id/cancel`）。

## Decisions

### D1: 成局次数 = hostedCount（作为发起人且已结束的活动数）

设计稿 C06 画了「成局次数 18」。MeProfileDto 已有 `attendedCount`（作为参加者已确认到场次数）与 `fulfillmentRate`（履约率），但「成局次数」的语义是**作为发起人且已结束的活动数**，与 `attendedCount`（参加者视角）不同。

**决策**：在 MeProfileDto 新增 `hostedCount: number`，SQL 聚合 `activities WHERE hostId = userId AND endsAt <= now AND status != 'CANCELLED'`（活动状态惰性判定，已结束 = endsAt 已过，不落库）。前端直接渲染该字段，**严禁前端用其他字段映射或编造数字**。

**替代方案**：复用 `attendedCount` 映射。否决理由：语义不匹配（参加者视角 vs 发起人视角），会让用户看到错误的「成局次数」。

### D2: 我发起的活动列表独立端点，不复用 GET /activities

当前 `GET /activities` 支持按 hostId 过滤，但「我发起的」需要：

- 只返回当前用户作为发起人的活动（hostId 从令牌取，不可伪造）。
- 排除已取消的活动（`status != CANCELLED`）。
- 按创建时间倒序。

**决策**：新增 `GET /activities/hosted-by-me` 端点，从 CurrentUser 取 userId，查询 `hostId = userId AND status != CANCELLED`，按 createdAt 倒序。理由：

- 独立端点语义清晰，权限控制简单（从令牌取 userId，不依赖客户端传 hostId）。
- 复用 `GET /activities?hostId=xxx` 会让客户端传 hostId，存在越权风险（用户可传别人的 userId 查看别人的活动）。

**替代方案**：在 `GET /activities` 增加 `mine=true` 参数。否决理由：混合两种查询模式（广场 vs 我的）会让端点职责模糊，且权限判定逻辑复杂化。

### D3: 待评价活动列表端点挂在 /users/me 下

**决策**：新增 `GET /users/me/pending-reviews` 端点，返回当前用户作为团长、活动已结束、但尚未完成全部评价的活动列表。理由：

- 挂在 `/users/me` 下符合「本人视角」的语义（与 `/users/me/ratings`、`/users/me/credit-records` 一致）。
- 端点内部查询 `activities WHERE hostId = userId AND endsAt <= now`，再过滤掉「已对全部参加者完成评价」的活动。

**判定「未完成全部评价」的逻辑（必须在数据库层用 EXISTS/NOT EXISTS，禁止全量捞到内存 JS 过滤）**：

- 使用 `NOT EXISTS` 子查询：对于活动 A，不存在「报名者 P 没有评价记录」的情况，即该活动已评价完毕。
- SQL 形如：`WHERE NOT EXISTS (SELECT 1 FROM enrollments e WHERE e.activity_id = a.id AND e.status != 'CANCELLED' AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.activity_id = a.id AND r.reviewee_id = e.user_id AND r.reviewer_id = a.host_id))`

**替代方案**：在 activities 表加 `reviewStatus` 字段。否决理由：评价状态可由报名与评价记录推导，加字段会引入冗余与一致性风险。

### D4: 导出报名表生成 CSV 下载链接，不直接返回文件流

**决策**：新增 `GET /activities/:id/enrollments/export` 端点，返回 `{ url: string }`（预签名 S3 下载链接），前端引导用户跳转下载。理由：

- 与封面图上传（`POST /activities/cover-upload-url`）的直传模式一致，文件不经后端。
- 后端生成 CSV → 上传到 S3 → 返回预签名 URL，避免后端成为文件传输瓶颈。
- 预签名 URL 有时效性（15 分钟），安全性好。

**CSV 内容**：昵称、报名时间、报名状态（三列），不含紧急联系人。

**CSV 安全红线**：生成 CSV 的 SQL 查询**必须显式指定 SELECT 字段**（`SELECT u.nickname, e.created_at, e.status`），**绝对禁止 `SELECT *`**。必须在物理层面排除 `emergency_contact_name` 与 `emergency_contact_phone`，这是核心安全红线。

**前端下载适配**：

- **H5**：`window.location.href = 预签名URL`，浏览器自动触发下载。
- **微信小程序**：必须使用 `wx.downloadFile` + `wx.openDocument` 走流式下载，**绝不能在小程序里直接跳转 URL**（会导致下载失败）。通过 `uni.getPlatform()` 或条件编译区分平台。

**权限控制**：仅活动发起人可导出（`activities.hostId === userId`），非发起人返回 403 `ACTIVITY_NOT_HOST`。活动未结束时返回 409 `ACTIVITY_NOT_ENDED`。

**替代方案**：直接返回 CSV 文件流（`Content-Type: text/csv`）。否决理由：uni-app H5 与小程序对文件流的处理不一致（H5 可触发下载，小程序需 `wx.downloadFile` + `wx.openDocument`），统一用 URL 更简单。

### D5: MeProfileDto 新增 hostedCount 字段（与 D1 为同一字段）

见 D1。`hostedCount` 既是「成局次数」（C06 三维指标网格）也是「发起次数」（数据面板），同一字段两处复用。

### D6: 评价提交页复用现有后端端点

**决策**：C 端评价提交页直接调用 `PUT /activities/{activityId}/reviews/{revieweeId}`，前端仅提供 UI 与交互。理由：

- 后端已实现完整的评价逻辑（权限校验、重复覆盖、信用分回流）。
- 前端无需新增后端逻辑，只需跳转与表单。

**交互流程**：

1. 个人中心点击「待评价」入口 → 跳转待评价活动列表页。
2. 选择某个活动 → 跳转评价提交页，展示该活动的所有参加者。
3. 对每个参加者选择 1–5 星 + 可选短评 → 提交。
4. 提交后显示「已评价」，可返回修改。

## Risks / Trade-offs

### R1: 待评价活动列表的性能

**风险**：每次查询待评价活动列表时，需要查询每个活动的报名者与评价记录，数据量大时可能慢。

**缓解**：

- 当前活动量小（MVP 阶段），性能可接受。
- 若未来活动量破万，可加缓存（Redis）或在 activities 表加 `pendingReviewCount` 字段（发局时 = 0，报名时 +1，评价时 -1）。

### R2: CSV 导出的时效性

**风险**：预签名 URL 有时效性（15 分钟），用户可能错过下载窗口。

**缓解**：

- 前端在用户点击「导出」时立即生成 URL 并跳转下载。
- 若用户错过，可重新点击生成新 URL。

### R3: 评价提交页的权限校验

**风险**：前端可能绕过权限校验，让非团长进入评价页。

**缓解**：

- 后端 `PUT /activities/{activityId}/reviews/{revieweeId}` 已校验 `reviewerId === activity.hostId`，非团长提交时返回 403。
- 前端可加一道校验（进入页面时检查 `isHost`），但后端校验是最终防线。

## Migration Plan

无数据库迁移。MeProfileDto 新增 hostedCount 字段由活动表实时聚合，无需 schema 变更。

## Open Questions

无。
