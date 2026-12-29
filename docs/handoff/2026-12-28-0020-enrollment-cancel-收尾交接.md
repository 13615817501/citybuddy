# 0020-enrollment-cancel 收尾交接（2026-12-28）

**状态**：分支 `feat/0020-enrollment-cancel`（从 `origin/main` @ `12280d0` 切出），实现完成、
单测与 e2e 全绿，**已推送**，**PR #31 已开、CI 8/8 全绿**，
**已归档**（2026-12-29 → `openspec/changes/archive/2026-12-29-0020-enrollment-cancel`；
3 条 Requirement 并入 `enrollment` / `c-end-activity-detail` / `c-end-profile`，
**主 specs 仍 15 份**，`openspec validate --all --strict` **15/15**）。
**下一步第一件事**：**等用户确认后合并 PR #31**（**不要自行合并**）⇒
合并后 `git checkout main && git pull --ff-only`；再开 **0021（封面补传）propose**。

## 1. 执行顺序

1. 契约：`packages/shared` 的 `ErrorCode` 加三个码 → `packages/shared/test/enrollment.spec.ts` 断言
   → `pnpm codegen`（`openapi.json` 进新端点；`packages/api-client/src/generated/types.ts` **零漂移**）
2. 后端：`EnrollmentRepository.cancelWithQuotaRelease` → `EnrollmentService.cancel` →
   `EnrollmentController` 的 `@Delete` → `apps/api/test/enrollment-cancel.spec.ts`（21 个用例）
3. C 端：`apps/app/src/api/enrollment.ts` 的 `cancel()` → `utils/activity-view.ts` 的
   `enrollmentCancelVisible()` / `enrollmentCancelErrorMessage()` → 详情页入口 + 二次确认
   → `apps/app/test/enrollment-cancel.spec.ts`（11 个用例）
   → **（2026-12-29 追加）** 详情页按钮**视觉收口**（主 CTA **下方**的小号危险文字按钮）
   - **「我参与的」列表的取消入口**（`utils/enrollment-view.ts` 的 `canCancelMyEnrollment()`
   - `pages/profile/index.vue`）→ `apps/app/test/enrollment-view.spec.ts`（+6 例）
4. e2e：`tests/e2e/c14-enrollment-cancel.spec.ts`（7 个用例）
   - **（2026-12-29 追加）** `tests/e2e/c15-profile-cancel-enrollment.spec.ts`（3 个用例）→ 交 CI
5. 文档：`docs/api/README.md`、`docs/plan/roadmap.md`（缺口台账加一行）、
   `docs/notes/pitfalls.md`（**八条**新坑）→ `/opsx:sync` → 归档

## 2. 7 条别改回去

1. **取消侧的顺序不许改回「先减名额、再置已取消」**（真踩过的坑，靠设计评审拦下）：
   那会**双释放** —— 两个并发取消都读到「报名还没取消」，各减一次；
   `enrolled_count > 0` 只防「减成负数」，**防不了重复减**。
   现在是**先 CAS 抢占取消权**（`UPDATE enrollment ... WHERE status <> 'CANCELLED'`），
   **只有赢家才减名额**。详见 `design.md` D3.1。
2. **护栏里的字面量照报名侧写**：`status NOT IN ('CANCELLED','OFFLINE')`，
   满员回退 `FULL → OPEN`（**不是** `ACTIVE` —— 库里没这个值，
   `design.md` 初稿写错过，已更正）。改枚举前先 `grep` 真实 schema。
3. **前端不许手写裸 URL**：取消走 `paths.enrollmentByActivity(activityId)` + `method: "DELETE"`
   （与报名同路径不同方法）。跨端路径的唯一事实源在 `@citybuddy/api-client`。
4. **取消的话术表与报名的话术表分开**（预防性，未踩但易踩）：
   「活动已开始，不能取消报名」**不能**显示成「报名已截止」—— 那是报名侧的话，
   用户会以为是自己报名报错了。
5. **「取消报名」必须与报名状态**同一组**（真踩过 —— 用户 2026-12-29 连着反馈三次）：
   底栏右侧一排：`● 已报名 · 待确认`（状态胶囊）+ **旁边**的小号红色「取消报名」
   （水平排列、不满宽、热区 ≥32px）。
   ⚠️ **不许把它孤立在页面中间**（安全指引与底栏之间）—— 那会**和状态脱节**；
   ⚠️ 也**不许**回到「压在主 CTA 上方 / 满宽灰条」的老形态。
   ⚠️ 底栏**底部留白** 12px + 安全区 ⇒ 内容离屏幕底沿 ~21px，不贴底、不被裁。
6. **已报名态用「状态胶囊」，别用灰色按钮**（真踩过 —— 用户说「看着像禁用按钮」）：
   带状态点、**不满宽**、**无阴影**、**字重 500**、`<view>`（不是 `<button>`）。
   ⚠️ 其余态（发起人 / 名额满 / 已截止）**仍是按钮** —— 那些文案本身
   就是「为什么不能报名」，别一起改。
7. **「取消报名」与「取消活动」文案不许混**（预防性，未踩但易踩）：
   前者只取消**自己的那一次报名**，后者取消**整场活动**；
   二次确认里必须明说「不会取消整场活动」——
   两个都是红色按钮，只靠颜色用户分不出分量。

## 3. 易错点

- **端点契约要进 `openapi.json`**：proposal 原话「不需要跑 codegen」只否定了
  **DTO schema 变更**，否不掉**端点**进契约 —— 见 `pitfalls.md` 2026-12-28 第三条。
- **错误码是跨端契约**：`packages/shared` 的 `ErrorCode` 与 C 端话术表**一一对应**，
  新码不同步进 shared ⇒ 两边对不上。
- **「我参与的」口径没变**：取消后那一项**从列表消失**是**预期行为**（0015 口径），
  不是 bug —— 别去改列表过滤。
- **`Date.now()` 而非 `new Date()`**：时间边界要能被 jest 冻住
  （「恰好等于开始时刻」那条用例靠这个）。
- **列表里的取消入口**：判定在 `canCancelMyEnrollment()`（纯函数，有单测）——
  **未开始 + pending/confirmed** 才显示；按钮 `@click.stop` **不冒泡**触发整行跳转。

## 4. 环境 / 启动坑

- **jest 并行跑会 OOM**（`FATAL ERROR: heap out of memory`）：
  用 `NODE_OPTIONS="--max-old-space-size=4096" npx jest --maxWorkers=2`；
  某个 worker 偶发被 SIGTERM ⇒ 单独 `--runTestsByPath <file> --maxWorkers=1` 重跑即可，
  **不是测试失败**（别去改代码）。
- **e2e 的时间要相对「现在」**：「开始后不可取消」用「几秒后开始、等到开始之后」，
  **不写死日期**（写死的日期会过期 —— 症状伪装成「数据没返回」）。
- 详细见 `docs/notes/pitfalls.md`（顶部有「已推翻」标记，先读再排查）。

## 5. 外部依赖

- 无新增依赖；`apps/ai-service` 不受影响。
- e2e 需要本机 Postgres + `pnpm dev`（api 3000 / H5 5173），CI 里由 Playwright 自己起。

## 6. 参考索引

- 方案与取舍：`openspec/changes/0020-enrollment-cancel/design.md`（D1 端点形态 /
  D2 时间边界 / **D3 + D3.1 护栏与顺序** / D4 幂等 / D5 前端入口）
- 坑与误诊：`docs/notes/pitfalls.md`（2026-12-28 三条）
- 任务清单：`openspec/changes/0020-enrollment-cancel/tasks.md`
- 对外契约：`docs/api/README.md`（「取消报名（0020）」小节 + 错误码表）
