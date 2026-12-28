# Tasks

## 1. 契约

- [ ] 1.1 确认 `packages/shared` 无需变更：`EnrollmentStatus` 已有 `cancelled`、`EnrollmentDto` 无需新字段；`DELETE /enrollments/activities/:activityId` 复用既有 `EnrollmentDto` 作响应。验证：`pnpm --filter @citybuddy/api typecheck` 通过，`dto-drift` 测试仍绿。

## 2. 后端

- [ ] 2.1 在 `EnrollmentController` 加 `@Delete("activities/:activityId")`（本人取消报名），返回 `EnrollmentDto`；路由与报名 `POST` 同路径不同方法。验证：单元测试断言存在该路由与鉴权装饰器（`@Roles(...MEMBER_ROLES)`）。
- [ ] 2.2 在 `EnrollmentRepository` 加事务方法 `cancelWithQuotaRelease(activityId, userId)`：
      一条带护栏的 `UPDATE activity SET enrolled_count = enrolled_count - 1
WHERE status IN ('ACTIVE','FULL') AND scheduled_at > :now AND enrolled_count > 0`
      释放名额；命中后把报名置 `cancelled`；再有护栏地把 `FULL` 回退为 `ACTIVE`
      （`status IN ('ACTIVE','FULL')`）；全程同日 `$transaction`。
      验证：在 `enrollment.repository.spec.ts` 断言三次 `updateMany` 的 `where` 护栏
      （含 `enrolled_count > 0`、`status`、`scheduled_at > now`），与 `enrollWithQuota` 对称。
- [ ] 2.3 在 `EnrollmentService` 加 `cancel(activityId, userId)`：事务内先读活动
      （不存在→`ACTIVITY_NOT_FOUND`、已取消/下架→`ACTIVITY_CANCELLED`/`ACTIVITY_OFFLINE`）、
      读报名（无→`ENROLLMENT_NOT_FOUND`、已 `cancelled`→`ENROLLMENT_CANCELLED` 幂等返回）；
      再进仓库事务释放名额。验证：服务测试覆盖全部拒绝分支与成功路径，返回 `Enrollment`（`status === "cancelled"`）。
- [ ] 2.4 在 `toHttpError` 补新错误码映射：`ENROLLMENT_CANCELLED`、`ENROLLMENT_CANCEL_CLOSED`
      （`scheduledAt <= now` 时由仓库/服务抛出）。验证：`enrollment.service.spec.ts` 断言 HTTP 状态码与 `code`。
- [ ] 2.5 给取消动作的「开始后不可取消」加 `scheduledAt <= now` 判定并抛 `ENROLLMENT_CANCEL_CLOSED`
      （边界与报名侧 `Date.now()` 冻结测试口径一致）。验证：jest 冻结时间测「恰好等于开始时刻」被拒。

## 3. AI

- [ ] 3.1 不涉及（取消报名与 AI 服务无关）。验证：无改动，`apps/ai-service` 不受影响。

## 4. C 端前端

- [ ] 4.1 活动详情页「用户已经报名过」状态：开始前（`scheduledAt > now`）且非发起人时显示「取消报名」按钮。验证：`c-end-activity-detail` 相关视图在已报名态渲染该入口。
- [ ] 4.2 点击「取消报名」弹 `uni.showModal` 二次确认；确认后调 `DELETE /enrollments/activities/:activityId`。验证：手动确认弹窗出现与确认/取消两条路径。
- [ ] 4.3 取消成功后本地将报名状态置为已取消 / 回到可报名，并刷新名单；失败时按错误码（`CANCEL_CLOSED`/`NOT_FOUND`/`CANCELLED`）分别提示。验证：e2e 断言取消后详情页回到「可报名」且名单不含本人。
- [ ] 4.4 「开始后 / 活动已取消 / 已下架 / 报名已取消」**不显示**该入口。验证：`c-end-activity-detail` e2e 断言开始后无入口。

## 5. 测试（e2e）

- [ ] 5.1 e2e：报名 → 取消 → 名额释放 → 另一用户可报名占用该名额。验证：`tests/e2e/c14-enrollment-cancel.spec.ts` 新增用例。
- [ ] 5.2 e2e：满员活动因取消回到可报名状态。验证：同一 spec 的满员场景用例。
- [ ] 5.3 e2e：开始后取消被拒（`ENROLLMENT_CANCEL_CLOSED`）、幂等重复取消（`ENROLLMENT_CANCELLED`）。验证：同一 spec 的拒绝与幂等用例。
- [ ] 5.4 全量回归：`pnpm lint`、`pnpm typecheck`、`pnpm test`（api 与 app）、`openspec validate --all --strict`、C 端全量 e2e 均绿（存量 `c03` 除外）。验证：贴出真实输出。

## 6. 文档

- [ ] 6.1 更新 `docs/plan/roadmap.md` 加 0020 行；新踩的坑记入 `docs/notes/pitfalls.md`。验证：文件存在且内容与本次改动一致。
- [ ] 6.2 写交接单到 `docs/handoff/` 并更新索引；若 `docs/portfolio/README.md` 涉及本能力则补一段。验证：交接单可读、指路准确。

## Workflow follow-up

- 全部 task 勾选且规格增量已合入 `openspec/specs/` 后，归档 0020 到 `openspec/changes/archive/`。
- 归档后分 commit 提交、推分支、开 PR；等 CI 绿后由用户确认合并，**不要自行合并**。
