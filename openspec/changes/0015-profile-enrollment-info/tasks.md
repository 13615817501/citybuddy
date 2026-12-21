# Tasks

> 分组顺序按 [`design.md`](design.md) 的依赖关系。
> **本轮无 Prisma schema 变更** ⇒ 无「生成迁移」任务（标题与时间都在活动表里，读模型 join 出来）。
> 跨端契约有变更 ⇒ 按仓库约定**契约先行**：先改 `packages/shared`，再改后端，最后改前端。
>
> ⚠️ **本轮只产出规格与计划**（proposal / design / specs / tasks）——
> **不写业务代码**。实现另开执行轮次。

## 0. 实现前必须先确认的两件事

- [ ] 0.1 **确认 `EnrollmentSchema` 的复用面**（design Risks 第 1 条）：
      `EnrollmentSchema` 同时用于「报名列表」与「报名创建响应」⇒
      新字段会不会让**报名创建响应**也带上活动标题？
      ⇒ 若需要，拆一个 `MyEnrollmentSchema` / `MyEnrollmentDto`（design Open Questions）。
- [ ] 0.2 **确认 C 端「活动已删除」的占位文案**（design Risks 第 2 条）：
      `activityTitle` 为 `null` 时个人中心显示什么？**不编造标题**。

## 1. 契约（`packages/shared`）

- [ ] 1.1 `packages/shared/src/contracts/enrollment.ts`：
      `EnrollmentSchema` 增加 `activityTitle: z.string().nullable()` 与
      `activityScheduledAt: z.string().nullable()`
      （⚠️ **nullable 而非 optional** —— 键必须在，值才可能是 `null`；design D5）。
      **验证**：`z.infer` 出来的类型带上两个字段，且**不是**可选键。

- [ ] 1.2 契约文档同步：`packages/shared` 的契约注释 + `docs/api/README.md` 里
      「我的报名」的字段表补两项。
      **验证**：`grep -n "activityTitle" docs/api/README.md` 命中。

## 2. 后端（`apps/api`）

- [ ] 2.1 `enrollment.repository.ts`：「按用户取报名」的查询**一次 join 活动表**，
      带出标题与开始时间（⚠️ **禁止**逐条查询；design D6）。
      **验证**：读模型单测断言**查询次数不随记录数增长**
      （或：断言一次查询里已带出两个字段）。

- [ ] 2.2 `enrollment.service.ts`：把两列映射进 DTO；
      活动不存在时给 `null`（**不是空字符串**）。
      **验证**：单测覆盖「活动被删 ⇒ 字段为 null」。

- [ ] 2.3 `dto/enrollment.dto.ts`：DTO **双写**这两个字段（class-validator + Swagger 注解）。
      **验证**：`apps/api/test/dto-drift.spec.ts` 加一条断言
      （契约字段 == DTO 字段），**故意改坏一处确认它会红**。

## 3. 前端（`apps/app`）

- [ ] 3.1 `apps/app/src/pages/profile/index.vue`：「我参与的」列表项显示
      **活动标题 + 开始时间**（不再是 `activityId.slice(0, 8)`）；
      `activityTitle` 为 `null` 时显示占位（**不编造**）。
      **验证**：e2e 断言页面里出现活动标题、**不出现** id 前 8 位。

- [ ] 3.2 同上：列表项**整行可点击** → `uni.navigateTo('/pages/activity-detail/index?id=…')`。
      **验证**：e2e 点击后落到该活动的详情页（URL 与页面内容都对得上）。

- [ ] 3.3 同上：报名状态**中文**映射（`confirmed` → 已确认、`attended` → 已参加、
      `pending` → 待确认、`cancelled` → 已取消）。
      **验证**：e2e 断言页面里是中文状态、**不出现**英文枚举。

## 4. 生成与同步

- [ ] 4.1 `pnpm codegen`（契约 → `openapi.json` → `packages/api-client`），
      **不手改**生成物。
      **验证**：`git diff packages/api-client` 只有生成物变化。

## 5. 测试

- [ ] 5.1 后端单测：读模型带上活动信息；活动不存在 ⇒ `null`；一次查询。
- [ ] 5.2 e2e（`tests/e2e/c06-profile.spec.ts` 或新文件）：
      个人中心「我参与的」显示标题 + 中文状态 + 点击跳详情页。
- [ ] 5.3 `pnpm lint` · `pnpm typecheck` · `pnpm test` 全绿；
      `node scripts/spec-validate.mjs` 与 `openspec validate --all --strict` 通过。
      **验证**：贴真实输出与退出码（**不许只写「通过」**）。

## 6. 文档同步

- [ ] 6.1 `docs/portfolio/README.md` §2.4：去掉「已知毛刺」那段
      （**修完就不该再挂着已知毛刺**），改成「显示活动标题 + 可点进详情」。
- [ ] 6.2 `docs/notes/pitfalls.md`：本轮踩到的坑当场记
      （症状 / 根因 / 修法 / 教训 四段式）。
- [ ] 6.3 `docs/plan/roadmap.md`：跨模块待办表登记本轮；
      若 roadmap 有模块表需要加行，按表头列名补。

## Workflow follow-up

- 实现完成后走 `/opsx:apply` → 验证 → `/opsx:archive 0015-profile-enrollment-info`
  （把 `enrollment` 的新 Requirement 与 `c-end-profile` 的修改并入主 specs）。
- 归档**必须等用户明确发话**。
