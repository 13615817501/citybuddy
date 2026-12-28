# Proposal

## Why

用户报名后又改变主意（临时有事、时间冲突），**目前没有任何退路**——
后端没有「取消报名」接口，报名状态 `cancelled` **只是数据模型里的一个只有声明、没有写路径的状态**，
前端过滤掉它、名单也排除它，但用户本人**永远无法取消**。
一个报错名的局会把名额白白占住（不释放），线下也可能空等一个根本不来的人。
竞品（活动报名类）几乎无一例外提供报名者主动取消的能力。

## What Changes

- **新增后端端点** `DELETE /enrollments/activities/:activityId`（本人取消自己对该活动的报名），
  取消后报名状态置为 `cancelled`，并**释放占用名额**（`enrolledCount` 减一）。
- **名额释放**：取消后若活动曾因满员标记为 `FULL`，且释放后有空位 ⇒ 回到可报名状态
  （`OPEN`）。释放名额与状态变更**在同一事务**内原子完成。
- **时间边界**：定义「活动开始前」可取消；**活动开始后（含恰好开始时刻）不可取消**，
  返回明确的错误码 `ENROLLMENT_CANCEL_CLOSED`。**MVP 不做**「开始后由团长审批取消」
  （见 Out of Scope）。
- **不可取消的情形**：本人**未报名**该活动（`ENROLLMENT_NOT_FOUND`）、
  报名**已取消**（`ENROLLMENT_CANCELLED`，幂等拒绝）、
  活动**已取消**（`ACTIVITY_CANCELLED`，此时报名本就不该存在，仍拒绝并说明）、
  活动**已不存在**（`ACTIVITY_NOT_FOUND`）。
- **并发安全**：抢名额用一条护栏语句，释放名额同样用一条护栏语句，避免「先查后写」的
  双释放 / 漏释放（lost update）。
- **前端**：在活动详情页的**报名成功态**给出「取消报名」入口（本人视角），
  带二次确认；取消后状态更新为「已取消」，名单 / 详情随之刷新。
  报名开始前仍有该入口；开始后**不显示**（与服务端判定一致）。
  「我参与的」本来就只显示**未取消**的报名（0015 spec明写）⇒ 取消后该项从列表消失，
  **属预期行为**，本 change 不改「我参与的」口径。
- **规格同步**：`enrollment` 新增 1 条 Requirement（含时间边界、释放名额、幂等、并发场景），
  `c-end-profile`「我参与的」若显示已取消的报名也需补口径（见 Capabilities）。
- **e2e**：报名→取消→名额释放→能重新报名 / 开始后取消被拒 / 取消后名单不含本人 /
  幂等取消 / 满员活动释放后回到可报名。

## Capabilities

### New Capabilities

（无新增能力 —— 取消报名归属既有 `enrollment` 能力边界。）

### Modified Capabilities

- `enrollment`: 新增一条 Requirement「报名者可在活动开始前取消自己的报名并释放名额」——
  定义时间边界（开始前可取消、开始后拒绝）、名额释放与 `FULL` 状态回退、幂等与并发场景、
  各种拒绝情形（未报名 / 已取消 / 活动已取消 / 活动不存在）。
- `c-end-activity-detail`: 在「用户已经报名过」这个已报名状态下，给出「取消报名」入口与
  二次确认；取消后详情页回到可报名或展示「已取消」；**开始前才有入口**，
  开始后与服务端一致不显示。相关状态场景（用户已经报名过 / 取消报名）新增或改写。

## Impact

- **后端** `apps/api/src/modules/enrollment/`：controller 加 `DELETE` 端点；
  repository 加「事务内释放名额」方法（护栏语句 + 读原因，与 `enrollWithQuota` 对称）；
  service 加取消逻辑与 `toHttpError` 新错误码映射。共享契约 `packages/shared` 的
  `EnrollmentStatus` 已有 `cancelled`，**无需新增枚举**（非破坏性）。
- **契约**：新增端点走既有 `EnrollmentDto`（状态可能为 `cancelled`），**不新增可选字段**，
  不属于破坏性变更；`packages/shared` 的 `EnrollmentStatus` 已有 `cancelled` ⇒
  **DTO 层不需要跑 `pnpm codegen` 的 schema 变更**。
  ⚠️ **但错误码是跨端契约**：`packages/shared` 的 `ErrorCode` 需新增
  `ENROLLMENT_CANCELLED` / `ENROLLMENT_CANCEL_CLOSED`（纯增量，不破坏），
  否则 C 端的话术表与 shared 就对不上。
  ⚠️ **新端点必须进 `openapi.json`**（那是入库的契约产物）——
  `pnpm codegen` 之后 `packages/api-client/src/generated/types.ts` 应**零漂移**
  （复用既有 `EnrollmentDto` ⇒ 无新 schema）。
  路径常量复用既有 `paths.enrollmentByActivity`（同路径不同方法），
  **前端不许手写裸 URL**。
- **数据库**：`Enrollment.status` 已有 `cancelled` 枚举值，**无需迁移**。
- **C 端** `apps/app`：活动详情页报名成功态加「取消报名」入口 + 二次确认；
  相关状态视图（`enrollment-view.ts`）补 `cancelled` 的展示口径。
- **AI / admin**：不受影响（不在本次改动）。
- **风险**：释放名额与报名是**并发写同一行**（`activity.enrolled_count`）——
  必须与 `enrollWithQuota` 用同一种护栏语句杜绝 lost update；这是核心正确性风险。

## Out of Scope

- **不做**「开始后取消」（需要团长审批 / 违约机制 / 信用分惩罚）—— 另开 change。
- **不做**「一键退出多个活动」。
- **不做**报名状态机的扩展（`confirmed → cancelled` 之外的状态流转仍维持现状）。
- **不动**活动取消侧（0019 已做）；本 change 只处理**报名者**取消自己的报名。
- **不做**同步到团长 / 通知微信消息（平台内消息后置 MVP+，项目硬约束）。
