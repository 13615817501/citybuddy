# Tasks

> 分组顺序按 [`design.md`](design.md) 的依赖关系。
> **本轮无契约变更、无 Prisma schema 变更** ⇒ 无「生成迁移」任务、无 `pnpm codegen`。
> 跨端契约**一字不改** —— 再次发起走现有 `POST /activities`，预填是**前端**行为
> （发局页已有 `GET /activities/{id}` 这个端点）。

> ⚠️ **本轮只产出规格与计划**（proposal / design / specs / tasks）——
> **不写业务代码**。实现另开执行轮次。

## 0. 实现前必须先确认的一件事（⚠️ 会改既有规格）

- [x] 0.1 **「我发起的」要包含已取消的活动** ——
      现在 `findHostedByMe` 带 `status: { not: "CANCELLED" }`，
      `c-end-profile` 的规格也明写「不含已取消」
      ⇒ 「已取消显示『重新发起』」**无处可挂**。
      **这是本轮的前提**，也意味着要 **MODIFIED 那条既有 Requirement**。
      ⚠️ **Owner 拍板**：确认「把已取消的放回列表」这个取舍（而不是另开一栏）。

## 1. 后端（`apps/api`）

- [x] 1.1 `activity.repository.ts` 的 `findHostedByMe`：**去掉**
      `status: { not: "CANCELLED" }`（⚠️ **只这一处**）。
      **验证**：单测断言「已取消的活动也在结果里」。

- [x] 1.2 ⚠️ **逐个读点确认口径没被带偏**（design D4 的风险）——
      `hostedCount`（成局次数，`user.service.ts` 或 `activity.service.ts` 里另算）、
      B 端有没有别的「我发起的」读点、导出报名表的入口。
      ⚠️ **别让「列表里多了一个已取消的」顺手改坏了别处的计数**
      （`0006c` 的「别把报名数写成报名条数」是同一类教训）。
      **验证**：逐个写明结论（口径变了 / 没变 + 为什么）；变了的话**补单测**。

## 2. 前端 —— 个人中心（`apps/app`）

- [x] 2.1 `pages/profile/index.vue`：「我发起的」列表项的动作位改成
      **三态互斥**（同一个位置只放一个）：- 已结束 ⇒ 「导出报名表」- 未开始且未取消 ⇒ 「取消活动」- **已取消 ⇒ 「重新发起」**（design D5）
      **验证**：e2e 断言已取消的行上出现「重新发起」、**不出现**「取消活动」。

- [x] 2.2 同上：「重新发起」⇒
      `uni.navigateTo('/pages/create/index?from=<activityId>')`（design D2）。
      ⚠️ **只带 id**，不带别的字段。
      **验证**：e2e 断言点击后 URL 里带 `from=`，且落到发局页。

- [x] 2.3 ⚠️ **文案要说清「这是新建」**（design 的风险那一条）——
      按钮文案用「**重新发起**」（**不是**「恢复」/「复活」），
      且发局页要有一句提示说明「将创建一个**新的**活动」。
      **验证**：e2e 断言页面上有那句说明。

## 3. 前端 —— 发局页预填（`apps/app`）

- [x] 3.1 `pages/create/index.vue`：`onLoad` 里读 `options.from`；
      有值 ⇒ 调 `GET /activities/{id}` 取**当前值**（design D2）
      ⇒ 按**白名单**预填。
      **验证**：e2e 断言预填的字段逐个对得上。

- [x] 3.2 预填**白名单**（design D3）：
      ✅ `title` `description` `category` `tags` `city`/`cityCode`
      `district`/`districtCode` `address` `meetingFeature` `venueNotes`
      `equipmentNotes` `capacity` `feeMode`/`feeCents` `durationMinutes`
      ❌ **时间**（`scheduledAt` ⇒ 空，**强制重选**）
      ❌ **活动 id**
      ❌ **团长手机号**（**读模型里没有** ⇒ 空，团长必须重填）
      ❌ **封面图**（读模型只给 `coverUrl`、不是 `coverKey` ⇒ 不带）
      **验证**：单测/e2e 断言时间与手机号**是空的**、其余对得上。

- [x] 3.3 ⚠️ **预填不能覆盖用户自己填的** ——
      「发局页填写团长联系方式」那条规格里有「发布失败后保留已填内容」的同类要求；
      预填**只在该字段还是空的时候**填。
      **验证**：e2e 或单测覆盖「预填与用户输入不打架」。

## 4. 测试

- [x] 4.1 后端单测：`findHostedByMe` **含**已取消的活动；其余计数口径**未变**。
- [x] 4.2 e2e（新建文件，如 `tests/e2e/c13-recreate-cancelled.spec.ts`）：
      ① 个人中心「我发起的」里**能看到**已取消的活动 + 有「重新发起」；
      ② 点进去发局页**预填了**未变字段、**时间是空的**；
      ③ 补齐手机号与时间后提交 ⇒ **新活动**（新 id、报名名单为空），
      **原活动仍已取消**；
      ④ ⚠️ **取消后刷新列表，该项仍在** —— 状态显示「已取消」、
      **不再给「取消活动」入口**、有「重新发起」。
      ⚠️ **这条是补 PR #18 的验收漏项**（2026-12-26 发现）：
      PR #18 只断言了「取消那一刻状态变『已取消』、按钮消失」，
      **没断言「刷新之后这一项还在」** ⇒ 而后端 `findHostedByMe`
      当时带 `status: { not: "CANCELLED" }` ⇒
      **刷新一次这一行就凭空消失**（像被系统删了）。
      ⇒ 「取消后仍在」必须被 e2e 钉住，否则这个缺陷会再次溜过去。
- [x] 4.3 `pnpm lint` · `pnpm typecheck` · `pnpm test` 全绿；
      `node scripts/spec-validate.mjs` 与 `openspec validate --all --strict` 通过。
      **验证**：贴真实输出与退出码（**不许只写「通过」**）。

## 5. 文档同步

- [x] 5.1 `docs/notes/pitfalls.md`：本轮踩到的坑当场记
      （症状 / 根因 / 修法 / 教训 四段式）。
- [x] 5.2 `docs/plan/roadmap.md`：跨模块待办表登记本轮
      （若那件事最终没做，就登记成待办 + 写清为什么）。
- [x] 5.3 `docs/portfolio/README.md` §2.4 附近：演示手册里
      「取消后能不能再开一场」这一步（**修完就别再挂着已知毛刺**）。

## Workflow follow-up

- 实现完成后走 `/opsx:apply` → 验证 → `/opsx:archive 0019-recreate-cancelled-activity`
  （把 `c-end-profile` 的修改与 `c-end-create` 的新增并入主 specs）。
- 归档**必须等用户明确发话**。

---

## 6. 实测结果（2026-12-27）

| 检查                               | 结果                                                                 |
| ---------------------------------- | -------------------------------------------------------------------- |
| `pnpm lint`                        | ✅ 退出码 0                                                          |
| `pnpm typecheck`                   | ✅ 退出码 0                                                          |
| `pnpm test`                        | ✅ `apps/api`: 34 suites / **720** tests；`apps/app`: **195** passed |
| `node scripts/spec-validate.mjs`   | ✅ 「1 个 change，15 份规格 / ✅ 全部通过」                          |
| `openspec validate --all --strict` | ✅ `16 passed, 0 failed`                                             |
| e2e `c13`（新）                    | ✅ **3 passed**（18.7s）                                             |
| e2e C 端整套                       | ✅ **50 passed**、2 skipped、**1 failed**（见下）                    |

⚠️ **那 1 个 failed 是 `c03` 的「城市筛选」** —— **与本轮无关**（已用
`git stash` 在**改动前的代码**上复现了同样的失败 ⇒ 既有 flaky）。
⇒ **不在本轮修**，另开。

## 7. 实现时撞到的三件事（都改了设计）

1. ⚠️ **「时间强制重选」不能靠「把日期清空」** —— H5 的 `<picker mode="date">`
   **值为空就打不开**（自定义面板不渲染）⇒ 用户永远选不了日期 ⇒ **表单永远发不出去**
   ⇒ 整个功能是坏的。
   ⇒ 改成「**保留页面自己的默认日期 + 另设 `dateTouched` 门槛**」：
   没主动选过一次就**不许提交** ⇒ 「强制」成立，功能也不锁死。
2. ⚠️ **进发局页要用 `redirectTo`，不能用 `navigateTo`** ——
   发局页被 `navigateTo` 推入时（栈里还有上一页），
   **H5 的 picker 同样打不开**；底部导航进发局页走的是 `redirectTo` ⇒ 能开。
   ⇒ 「重新发起」跟它保持一致（发局页的返回键已处理「没有上一页」的情况）。
3. ⚠️ **预填白名单里有三项**（标签 / 场地设施说明 / 装备清单）**落不了地** ——
   **C 端发局页根本没有这三个输入项** ⇒ 既不预填、也**不会丢**（原来就收不到）
   ⇒ **规格已按事实改写**（`specs/c-end-create/spec.md`）。

⚠️ 另有两处**规格层面的修正**已同步进 delta：
「开始时间」的表述改成「**不预填 + 必须重新选择后方可提交**」，
并补了一条 Scenario「预填不覆盖用户已经改过的内容」。
