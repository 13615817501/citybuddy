# Proposal

## Why

0006c 已实现评价后端与信用分自动计算，但 C 端至今没有任何评价入口——PRD §3 第 5 步的闭环「评价 → 信用分回流」缺最后一环。同时 PRD §4.1 要求个人中心展示信用分与评价数据、区分「我参与的 / 我发起的」活动，并在 MVP 阶段支持导出报名表（缺口台账 ⑤）。本模块承接这三件事，让演示链路（登录 → 找局 → 发局 → 报名 → **评价回流** → 个人中心查看）完整。

## What Changes

- **C 端个人中心页**（设计稿 C06）：数据面板（信用分 / 评价均分与条数 / 发起次数）+ 我的活动（我参与的 / 我发起的 两栏 tab）。
- **评价提交 UI**：C 端新增「待评价」入口与评价提交页；团长在活动结束后对每位参加者打 1–5 星 + 可选短评，已评价可覆盖。
- **导出报名表**：后端生成 CSV 下载链接（仅活动发起人可导出），名单含昵称 / 报名时间 / 报名状态，**绝不含紧急联系人姓名电话**。
- **MeProfileDto 补齐「发起次数」字段**（`hostedCount`）；「成局次数」复用 `attendedCount`（已确认到场次数），不新增字段。
- **新增「待评价活动列表」端点**（`GET /users/me/pending-reviews`）：返回当前用户作为团长、活动已结束、但尚未完成全部评价的活动列表。

## Capabilities

### New Capabilities

- `c-end-profile`：C 端个人中心页的展示与交互能力——数据面板、我的活动两栏 tab、待评价入口、导出报名表入口。

### Modified Capabilities

- `activity-feedback`：补充「C 端评价入口」与「待评价活动列表」两条 Requirement（后端已有，缺前端入口与端点）。
- `enrollment`：补充「导出报名表」Requirement（CSV 下载链接，仅发起人可导出，名单不含紧急联系人）。

## Impact

- **后端**：`apps/api` 新增 `GET /users/me/pending-reviews`（待评价活动列表）、`GET /activities/:id/enrollments/export`（CSV 导出）；`MeProfileDto` 新增 `hostedCount: number`。
- **前端**：`apps/app` 新增个人中心页（`pages/profile/index`）、评价提交页（`pages/review/index`）；底部导航栏放开「我的」tab（0008c-1 只放开「发起」）。
- **契约**：`packages/shared` 与 `packages/api-client` 需重新生成（`MeProfileDto` 加字段 + 新增两个端点的响应类型）。
- **数据库**：无 schema 变更（`hostedCount` 由活动表 `COUNT(*) WHERE host_id = me` 聚合得出）。
- **设计稿**：C06（个人中心）、新增评价提交页（可复用 C06 的待评价卡片样式）。
- **Out of Scope**：
  - 不做信用分变动历史的 C 端展示（后端 `GET /users/me/credit-records` 已有，但 C06 画的是折叠明细，本期只做入口，详情页归 0009b）。
  - 不做 B 端导出报名表（B 端已有名单查看，CSV 导出归 0007）。
  - 不做评价详情页（评价列表与详情页归 0009b 的作品集文档模块）。
  - 不做「我发起的」活动管理（取消活动已有 `POST /activities/:id/cancel`，本期个人中心只做展示入口，管理动作复用现有页面）。
