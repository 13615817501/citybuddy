# Tasks

> 勾选 = 已实现并验证过（贴了真实输出或有对应测试文件）。
> ⚠️ **实现与初稿的偏离**都写在对应 task 下面，并同步改了 `design.md` / `proposal.md`
> —— 文档与代码不许漂。

## 1. 契约

- [x] 1.1 确认 DTO 层无需变更：`EnrollmentStatus` 已有 `cancelled`、`EnrollmentDto` 无需新字段；
      `DELETE /enrollments/activities/:activityId` 复用既有 `EnrollmentDto` 作响应。
      验证：`pnpm --filter @citybuddy/api typecheck` 通过，`dto-drift` 测试仍绿。
- [x] 1.2 **（补）错误码进 `packages/shared`**：`ErrorCode` 新增
      `ENROLLMENT_CANCELLED` / `ENROLLMENT_CANCEL_CLOSED` / `ENROLLMENT_CANCEL_CONFLICT`
      （纯增量、不破坏；C 端话术表与 shared 一一对应 ⇒ 不补就对不上）。
      验证：`packages/shared/test/enrollment.spec.ts` 断言三个码都在。
- [x] 1.3 **（补）新端点进 `openapi.json`**：跑 `pnpm codegen` 重新生成入库的契约产物，
      `openapi.json` 里要有 `DELETE /enrollments/activities/{activityId}`；
      验证：`packages/api-client/src/generated/types.ts` **零漂移**
      （复用既有 `EnrollmentDto` ⇒ 无新 schema ⇒ 生成物必须一字不差）。
      ⚠️ **前端不许手写裸 URL** —— 路径常量复用既有的 `paths.enrollmentByActivity`
      （同路径不同方法），只在 `packages/api-client/src/index.ts` 补注释说明 DELETE 语义。

## 2. 后端

- [x] 2.1 在 `EnrollmentController` 加 `@Delete("activities/:activityId")`（本人取消报名），返回 `EnrollmentDto`；
      路由与报名 `POST` 同路径不同方法；鉴权沿用类上的 `@Roles(...MEMBER_ROLES)`。
      验证：`openapi.json` 里有该路径的 `delete` 段（含 bearer security）。
- [x] 2.2 在 `EnrollmentRepository` 加事务方法 `cancelWithQuotaRelease(activityId, userId)`：
      一条带护栏的 `UPDATE activity SET enrolled_count = enrolled_count - 1
WHERE status NOT IN ('CANCELLED','OFFLINE') AND scheduled_at > :now AND enrolled_count > 0`
      释放名额；再有护栏地把 `FULL` 回退为 `OPEN`（`status = 'FULL'`）；全程同一个 `$transaction`。
      ⚠️ **顺序纠正（见 design.md D3.1）**：**先**用
      `UPDATE enrollment ... WHERE status <> 'CANCELLED'` **CAS 抢占取消权**，
      **只有赢家才减名额** —— 否则并发重复取消会**双释放**。
      验证：`apps/api/test/enrollment-cancel.spec.ts` 断言三条语句的 where 护栏
      （含 `enrolled_count > 0`、`status`、`scheduled_at > now`）与**语句先后顺序**。
- [x] 2.3 在 `EnrollmentService` 加 `cancel(activityId, userId)`：事务内先读活动
      （不存在→`ACTIVITY_NOT_FOUND`、已取消/下架→`ACTIVITY_CANCELLED`/`ACTIVITY_OFFLINE`）、
      读报名（无→`ENROLLMENT_NOT_FOUND`、已 `cancelled`→`ENROLLMENT_CANCELLED` 幂等返回）；
      再进仓库事务释放名额。返回 `Enrollment`（`status === "cancelled"`，本人视角带出紧急联系人姓名）。
      验证：`enrollment-cancel.spec.ts` 的 service 用例覆盖成功路径与全部拒绝分支。
- [x] 2.4 在 `toHttpError` 补新错误码映射：`ENROLLMENT_CANCELLED`(409)、
      `ENROLLMENT_CANCEL_CLOSED`(422)、`ENROLLMENT_CANCEL_CONFLICT`(409)、
      `ENROLLMENT_NOT_FOUND`(404)。
      验证：`enrollment-cancel.spec.ts` 断言 HTTP 状态码与 `code`。
- [x] 2.5 「开始后不可取消」的判定用 `scheduledAt <= now`（与报名侧 `Date.now()` 冻结测试口径一致）。
      验证：jest 冻结时间测「恰好等于开始时刻」被拒（`ENROLLMENT_CANCEL_CLOSED`）。

## 3. AI

- [x] 3.1 不涉及（取消报名与 AI 服务无关）。验证：无改动，`apps/ai-service` 不受影响。

## 4. C 端前端

- [x] 4.1 活动详情页「用户已经报名过」状态：开始前（`scheduledAt > now`）且非发起人时显示「取消报名」入口。
      判定抽成纯函数 `enrollmentCancelVisible()`（`apps/app/src/utils/activity-view.ts`）。
      验证：`apps/app/test/enrollment-cancel.spec.ts` 覆盖已报名/未报名/发起人/已开始/恰好开始/已取消/已下架七种。
- [x] 4.2 点击「取消报名」弹 `uni.showModal` 二次确认；确认后调 `DELETE /enrollments/activities/:activityId`
      （路径走 `paths.enrollmentByActivity`，**不手写裸路径**）。
      验证：e2e `c14-enrollment-cancel.spec.ts` 断言弹窗出现并点「确认取消」。
- [x] 4.3 取消成功后刷新活动 + 名单 + 团长联系方式（不再是报名者 ⇒ 联系方式收起来），
      本地回到「可报名」；失败时按错误码分别提示
      （取消的话术表与报名的话术表**分开** —— 「报名已截止」不是取消该说的话）。
      验证：e2e 断言取消后 CTA 回到「立即确认报名 (免费预约)」且名额减一。
- [x] 4.4 「开始后 / 活动已取消 / 已下架 / 报名已取消」**不显示**该入口。
      验证：`enrollment-cancel.spec.ts` 单测 + e2e 断言开始后无入口。
- [x] 4.5 **（补 · 用户 2026-12-28 反馈）详情页入口的视觉层级收口**：
      「取消报名」改成**主 CTA 下方的小号危险文字按钮**（红色小字、无实心底块），
      **不与主 CTA 同宽、不压在它上方**；主 CTA「你已报名该活动」保持视觉主位。
      ⚠️ **只改样式与位置**，接口调用与显示条件一律不动。
      验证：`c-end-activity-detail` 规格补了「视觉层级」的场景；单测不动（判定未变）。
- [x] 4.6 **（补）个人中心「我参与的」列表的取消报名入口**：
      仅对**未开始 + pending/confirmed** 的报名项显示（`canCancelMyEnrollment()`，
      规则与服务端同源）；点击弹二次确认（文案说明**只取消本人的报名、不取消整场活动**，
      与「我发起的」那栏的「取消活动」区分）；成功后按 0015 口径该项从列表消失；
      按钮 `@click.stop` **不冒泡**触发整行跳转。
      验证：`apps/app/test/enrollment-view.spec.ts` 新增 7 例（未开始可取消 / 已开始不显示 /
      **恰好开始时刻**不显示 / attended 不显示 / 活动已删除不显示 / 列表项带出 canCancel）。
- [x] 4.7 **（补）列表取消的错误提示**复用取消专用话术表
      （`enrollmentCancelErrorMessage`）—— 不与报名的「报名已截止」混用。
- [x] 4.8 **（补 · 用户 2026-12-29 反馈）详情页底栏收口**：
      ①「取消报名」与**报名状态同一视觉组** ⇒ 放在**固定底栏右侧**：
      状态胶囊「● 已报名 · 待确认」+ **旁边**的小号红色「取消报名」
      （水平排列、不满宽、不压主按钮；热区 ≥32px、左右有 padding）；
      ⚠️ **不许把它孤立在页面中间**（安全指引与底栏之间）—— 那会**和状态脱节**；
      ② 底栏在**已报名**时把灰色按钮换成**状态胶囊**（带状态点、不满宽、无阴影、
      普通字重）—— 灰色满宽圆角块 = **禁用按钮**的皮；
      ③ 底栏最终只剩「分享活动」+「已报名 · 待确认 + 取消报名」这一组。
      ⚠️ **显示条件、接口调用、二次确认一律不动**（取消按钮仍受 `canCancel` 管：
      开始后只剩状态胶囊、取消入口消失）。
      验证：375px 下量到 —— 取消与状态**同一行、间距 11.5px**、热区 **32px**、
      取消**54px**/状态胶囊 **101px**（底栏 375px ⇒ 不满宽）、底栏高 **51.5px**、
      底栏内容离屏幕底沿 **21px**（不贴底、不被裁）。

## 5. 测试（e2e）

- [x] 5.1 e2e：报名 → 取消 → 名额释放 → 另一用户可报名占用该名额；取消后名单不含本人。
      验证：`tests/e2e/c14-enrollment-cancel.spec.ts`。
- [x] 5.2 e2e：满员活动因取消回到可报名状态（`FULL → OPEN`）。
      验证：同一 spec 的满员场景用例。
- [x] 5.3 e2e：开始后取消被拒（`ENROLLMENT_CANCEL_CLOSED`）、幂等重复取消（`ENROLLMENT_CANCELLED`）、
      未报名取消（`ENROLLMENT_NOT_FOUND`）。
      验证：同一 spec 的拒绝与幂等用例。⚠️ 时间**相对「现在」**（「几秒后开始」），不写死日期。
- [x] 5.4 全量回归：`pnpm lint`、`pnpm typecheck`、`pnpm test`（api / app / shared）、
      `pnpm spec:validate` 均绿；C 端全量 e2e **110 passed / 2 skipped / 0 failed**（本机与 CI 一致）。
      验证：**PR #31 CI 8/8 全绿**。
- [x] 5.5 **（补）个人中心列表取消入口的 e2e**：`tests/e2e/c15-profile-cancel-enrollment.spec.ts` ——
      可取消状态显示按钮 / 点击二次确认（文案与「取消活动」区分）/ 取消成功后项消失 /
      **已开始不显示** / 确认框点「再想想」**不发请求**。
      验证：**交 CI 跑**（PR #31 的 E2E job）。

## 6. 文档

- [x] 6.1 `docs/api/README.md` 补 `DELETE /enrollments/activities/{id}` 端点、三个新错误码、
      「取消报名（0020）」小节；`docs/plan/roadmap.md` 加 0020 行；
      新踩的坑记入 `docs/notes/pitfalls.md`。验证：文件存在且内容与本次改动一致。
- [x] 6.2 写交接单到 `docs/handoff/` 并更新索引。验证：交接单可读、指路准确。

## Workflow follow-up

- 全部 task 勾选且规格增量已合入 `openspec/specs/` 后，归档 0020 到 `openspec/changes/archive/`。
- 归档后分 commit 提交、推分支、开 PR；等 CI 绿后由用户确认合并，**不要自行合并**。
