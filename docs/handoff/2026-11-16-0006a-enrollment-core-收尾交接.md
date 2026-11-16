# 0006a-enrollment-core 收尾交接（2026-11-16）

> **写法约定**（与 [`harness/conventions/session-handoff.md`](../../harness/conventions/session-handoff.md) 一致）：
> 正文 **800–1200 字**（中文 + 英文词计），**上限 1500**；超了先删「易错点」与「环境坑」，
> **「别改回去」永远保留**。验证结果压成一行。已写进 `design.md` / `pitfalls.md` 的内容只写「见 xxx」，不重抄。

**状态**：**已合并进 `main` 并推送**（`main` @ `c3752a4`，squash 合并）；本地 feature 分支已删，
远程 `origin/feat/0006a-enrollment-core` **保留作开发留痕**（不删，含合并前的 5 个细粒度提交）。
0006a **已实现并归档**（`openspec/changes/archive/2026-11-16-0006a-enrollment-core/`，含 qa-report.md）。
**下一步第一件事**：开分支 `feat/0006c-rating-and-credit` → 读 `docs/plan/roadmap.md`
模块总表第 7 行（下一个模块是 **0006c 评价与信用分**；`0006b` 团长联系方式排在 W4，roadmap 第 52 行）。

## 1. 执行顺序

1. ~~合并 `feat/0006a-enrollment-core` 进 `main` 并推送~~ —— **已完成**（`main` @ `c3752a4`）
2. 开分支 `feat/0006c-rating-and-credit` → 读 `docs/plan/roadmap.md` 模块总表第 7 行
3. `/opsx:propose` 出 0006c 的四件产物 → 实现 → `openspec validate --all && /opsx:archive`
4. 归档后更新 `docs/plan/roadmap.md` 与 `docs/handoff/README.md` 索引，写下一份交接单

## 2. 6 条别改回去（踩过的 / 预防性的，标清）

1. **别把「资格判定」和「占名额」拆成两段**：拆开就有窗口 —— 发起人在这两段之间取消活动，
   报名照样成功；而「先查后写」是 **lost update**（两个并发请求读到同一个数、写出同一个数，
   报名记录两条、人数只加一次）。必须是**一条带护栏的语句**（护栏 = 未取消 / 未下架 /
   未开始 / 名额未满）。**改成一行 SQL 的护栏比加锁便宜得多，也不用引 Redis。**
2. **别把「报名截止」按活动状态判**（踩过 —— 0005a 留下的技术债 ⑮）：状态**不落库**，
   库里永远是 `OPEN/FULL`，按状态判等于没判。口径是**活动的开始时刻**，
   边界与取消侧完全一致（`now >= scheduledAt` 即「已开始」，**恰好等于**也算）。
3. **别以为「复用了安全默认值就整个对象都安全」**（预防 —— 本次差点踩）：
   `toEnrollment(row)` 的默认参数保证的是**紧急联系人**不泄漏，它**不保证暗号不泄漏** ——
   它会把 `row.secretCode` 原样带出来，而暗号是**本人可见**的
   （`GET /enrollments/{id}/secret-code` 有 403 守卫）。名单必须用**专用精简结构**，
   不是 `Enrollment` 数组。**安全默认值是逐字段的，不是一整个函数的。**
4. **别在事务里 catch 住语句错误**（预防）：Postgres 里一条语句失败后**整个事务 aborted**，
   后续语句全部失败。唯一约束冲突（`P2002` → `ENROLLMENT_DUPLICATED`）的映射
   **必须放在 `$transaction` 之外**。
5. **别把「只给一个紧急联系人字段」拿已存的另一半拼上**（预防）：拼出来的是「新名字 + 旧电话」
   这种半新半旧的联系人 —— 真出事时打过去的是旧号码，界面上显示的却是新名字。
   宁可让用户重填两个字段。**「必填」不等于「每次都要填」，但也不等于「可以填一半」。**
6. **别用 `new Date()` 取截止时刻，要用 `Date.now()`**（预防）：`new Date()` 冻不住，
   「恰好等于开始时刻」这个边界就**测不了**；仓库既有约定（取消侧 `ActivityService.cancel`）
   也是 `Date.now()`。

## 3. 易错点（只留最容易踩的 3 条）

- 冒烟里造「只剩一个名额」的场景**必须直接写库**：发局接口会拒掉开始时间在过去
  的活动，容量也精确不到「剩一个」。冒烟本来就在查库，直接写库不算越界 ——
  被测的是**报名侧**。
- 竞态断言要发**两个不同用户**：同一个用户撞的是「重复报名」，不是「抢名额」。
- 名单接口与报名接口**同路径不同方法**（`GET` / `POST` `/enrollments/activities/{id}`），
  NestJS 里字面量路由要声明在 `:id/secret-code` **之前**。

## 4. 环境 / 启动坑（只留会阻塞的）

- 改了 `apps/api` 的代码要 **build + 重启**：停 API → `pnpm --filter @citybuddy/api build`
  → 在 **`apps/api` 目录下** `node dist/apps/api/src/main.js`
  （从仓库根跑会 `MODULE_NOT_FOUND` —— dist 路径是相对包目录的）。
- **API（3000）与 AI 服务（8765）仍在后台跑**，跑的是含本次改动的构建，可直接接着用。
- 冒烟需要库里有种子活动，否则「召回到活动」会红 → `pnpm db:seed` + 向量回填。
- **库里现在混着冒烟造出来的活动**（「冒烟已开始的局」「冒烟只剩一个名额的局」等，
  状态有 CANCELLED / OFFLINE / FULL）—— 它们是 0006a 冒烟直接写库造的，
  调试报名链路时**正好当现成的用例**；但演示前要清掉，否则广场里会出现「冒烟XX局」。

## 5. 外部依赖（缺了会阻塞演示）

- `OPENAI_API_KEY`（MiniMax 中转）：帮写与合规判定要调模型，**上游有速率限制**。
- `PHONE_ENCRYPTION_KEY`：紧急联系人与手机号的加密密钥（沿用 0004b）。

## 6. 参考索引（不重抄，只指路）

- 方案与取舍：`openspec/changes/archive/2026-11-16-0006a-enrollment-core/design.md`
  （D1 原子护栏 · D2 截止口径 · D4 紧急联系人复用 · D5 名单结构 · D6 可见范围 ·
  D7 两层验证 · D8 重复报名 · D9 错误码表）
- 归档前自测：同目录 `qa-report.md`（30 条 Scenario 全覆盖 + 5 条 Action Item，全 P2/P3）
- 坑与误诊：`docs/notes/pitfalls.md`（本次新增 3 条：lost update / 事务 aborted /
  安全默认值是逐字段的）
- **下一个模块**：`0006c` 评价与信用分（roadmap 模块总表第 7 行）
- ⚠️ **`0006b` 的跨层改造**（roadmap 第 288 行）：主规格已是「团长联系方式」，
  但 `packages/shared` 的 `SecretCodeSchema`、`apps/api` 的 `SECRET_CODE_POOL`、
  `docs/api`、`docs/architecture` 仍是旧的暗号实现 —— 实现 0006b 时**必须一起改**，
  否则 spec 与代码不一致。
