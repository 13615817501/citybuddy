# Tasks

> 分组顺序按 [`design.md`](design.md) 的依赖关系。
> **本轮无 Prisma schema 变更** ⇒ 无「生成迁移」任务（标题与时间都在活动表里，读模型 join 出来）。
> 跨端契约有变更 ⇒ 按仓库约定**契约先行**：先改 `packages/shared`，再改后端，最后改前端。

## 0. 实现前必须先确认的两件事（✅ 2026-12-22 Owner 已拍板）

- [x] 0.1 **拆 `MyEnrollmentDto`** —— **报名创建/详情响应不带活动标题/时间**；
      `GET /enrollments/mine` 才带 `activityTitle` / `activityStartsAt`；
      `EnrollmentSchema` / `EnrollmentDto` **一字不改**（design D5）。
- [x] 0.2 **「活动已删除」的占位文案 = 「该活动已下架或不存在」** ——
      标题/时间为 `null`，**不编造、不用 id 前 8 位**；
      列表项**仍可点击**，但**详情页要给空态**（不展示任何旧内容）。

## 1. 契约（`packages/shared`）

- [x] 1.1 `packages/shared/src/contracts/enrollment.ts`：
      **新建** `MyEnrollmentSchema`（**`EnrollmentSchema` 一字不改**），
      带 `activityTitle: z.string().nullable()` 与
      `activityStartsAt: z.string().nullable()`
      （⚠️ **nullable 而非 optional** —— 键必须在，值才可能是 `null`；design D5）。
      **验证**：`z.infer` 出来的类型带上两个字段，且**不是**可选键；
      `EnrollmentSchema` 的 `z.infer` **没有**这两个字段（防「顺手复用」）。
      **实测（2026-12-26）**：`MyEnrollmentSchema` 两个字段都是 `.nullable()`
      ⇒ 键**必在**、值可 `null`；
      `EnrollmentSchema` **一字未改**（`dto-drift` 里另加了一条断言
      「`EnrollmentDto` 不含 `activityTitle` / `activityStartsAt`」把它钉住）。

- [x] 1.2 契约文档同步：`packages/shared` 的契约注释 + `docs/api/README.md` 里
      「我的报名」的字段表补两项。
      **验证**：`grep -n "activityTitle" docs/api/README.md` 命中。
      **实测**：`docs/api/README.md` 新增「### 我的报名列表（0015）」一节
      （含 JSON 样例 + 四条口径说明）⇒ `grep` 命中 **3 处**。

## 2. 后端（`apps/api`）

- [x] 2.1 `enrollment.repository.ts`：「按用户取报名」的查询**一次 join 活动表**，
      带出标题与开始时间（⚠️ **禁止**逐条查询；design D6）。
      **验证**：读模型单测断言**查询次数不随记录数增长**
      （或：断言一次查询里已带出两个字段）。
      **实测**：`listByUser` 改成 `include: { activity: { select: { title, scheduledAt } } }`；
      单测断言 `findMany` **只被调用 1 次** 且 `include.activity.select` 就是那两列。

- [x] 2.2 `enrollment.service.ts`：把两列映射进 DTO；
      活动不存在时给 `null`（**不是空字符串**）。
      **验证**：单测覆盖「活动被删 ⇒ 字段为 null」。
      **实测**：新增 `toMyEnrollment()` 映射函数；单测「活动已被删除 → 标题与时间是
      **null**」✅，且 `dto-drift` 里另有一条断言把它钉住。

- [x] 2.3 `dto/enrollment.dto.ts`：**新建** `MyEnrollmentDto`（**`EnrollmentDto` 一字不改**），
      双写这两个字段（class-validator + Swagger 注解）。
      **验证**：`apps/api/test/dto-drift.spec.ts` 加一条断言
      （`MyEnrollmentSchema` 字段 == `MyEnrollmentDto` 字段），
      **故意改坏一处确认它会红**。
      **实测**：`dto-drift` 加了 3 条（字段一致 / 活动被删为 null / `EnrollmentDto` 未被污染），
      全绿；**故意删掉 DTO 里的 `activityStartsAt`** ⇒
      「我的报名：toMyEnrollment 返回的字段与 MyEnrollmentDto 声明的一致」
      **当场红**（`1 failed, 39 passed`）⇒ 守卫真的咬得住 ⇒ 已还原（`40 passed`）。

## 3. 前端（`apps/app`）

- [x] 3.1 `apps/app/src/pages/profile/index.vue`：「我参与的」列表项显示
      **活动标题 + 开始时间**（不再是 `activityId.slice(0, 8)`）；
      `activityTitle` 为 `null` 时显示占位「**该活动已下架或不存在**」
      （**不编造、不用 id 前 8 位**）。
      **验证**：e2e 断言页面里出现活动标题、**不出现** id 前 8 位；
      另加一条：活动不存在时显示那句占位、且**不出现** id 前 8 位。
      **实测**：展示规则抽成 `apps/app/src/utils/enrollment-view.ts` 的纯函数
      （**能单测** ——「活动被删」那一态在页面里内联的话很难测到），
      `apps/app/test/enrollment-view.spec.ts` 覆盖：
      标题是活动标题 / 活动被删给占位且**不含** id 前 8 位 / 时间是本地时区。
      e2e 断言页面里出现活动标题、**不出现** id 前 8 位 ✅。

- [x] 3.2 同上：列表项**整行可点击** → `uni.navigateTo('/pages/activity-detail/index?id=…')`。
      **验证**：e2e 点击后落到该活动的详情页（URL 与页面内容都对得上）。
      **实测**：e2e 点标题 ⇒ URL 含 `id={activityId}` 且详情页 `.hero__title`
      就是那个活动的标题 ✅。

- [x] 3.3 同上：报名状态**中文**映射（`confirmed` → 已确认、`attended` → 已参加、
      `pending` → 待确认、`cancelled` → 已取消）。
      **验证**：e2e 断言页面里是中文状态、**不出现**英文枚举。
      **实测**：映射表放 `apps/app/src/constants/enrollment-status.ts`
      （**前端唯一一份**，与 `activity-status.ts` 同构；design D3「文案属前端，
      不进共享包」）。单测四个状态全对；e2e 断言页面里是「待确认」、
      **不出现** `pending` ✅。

## 4. 生成与同步

- [x] 4.1 `pnpm codegen`（契约 → `openapi.json` → `packages/api-client`），
      **不手改**生成物。
      **验证**：`git diff packages/api-client` 只有生成物变化。
      **实测**：`pnpm codegen` 退出码 0 ⇒ 「已生成 `packages/api-client/src/generated/types.ts`
      （77 个类型）」；`git status packages/api-client openapi.json` ⇒
      **只有** `openapi.json` 与 `packages/api-client/src/generated/types.ts` 变化
      （生成物一个都没手改），新类型 `MyEnrollmentDto` 已在生成物里。

## 5. 测试

- [x] 5.1 后端单测：读模型带上活动信息；活动不存在 ⇒ `null`；一次查询。
      **实测**：`apps/api/test/enrollment.spec.ts` 加两组共 **6** 条
      （读模型：一次查询 / 按报名时间倒序；服务：带标题与时间 / 被删为 null / 只查一次）。

- [x] 5.2 e2e（`tests/e2e/c06-profile.spec.ts` 或新文件）：
      个人中心「我参与的」显示标题 + 中文状态 + 点击跳详情页。
      **实测**：新文件 `tests/e2e/c12-profile-my-enrollments.spec.ts`（**没动** `c06`）
      —— `1 passed` ✅。四条断言：标题出现 / **不出现** id 前 8 位 /
      状态是中文且**不出现** `pending` / 点进去落到那个活动的详情页。

- [x] 5.3 `pnpm lint` · `pnpm typecheck` · `pnpm test` 全绿；
      `node scripts/spec-validate.mjs` 与 `openspec validate --all --strict` 通过。
      **验证**：贴真实输出与退出码（**不许只写「通过」**）。
      **实测（2026-12-26）**：

      | 检查                            | 结果                                                                 |
      | ------------------------------- | -------------------------------------------------------------------- |
      | `pnpm lint`                     | ✅ 退出码 0                                                          |
      | `pnpm typecheck`                | ✅ 退出码 0                                                          |
      | `pnpm test`                     | ✅ 退出码 0 —— `apps/api`: 33 suites / **710** tests passed；`apps/app`: **188** passed |
      | `node scripts/spec-validate.mjs` | ✅ 「1 个 change，15 份规格 / ✅ 全部通过」                            |
      | `openspec validate --all --strict` | ✅ `Totals: 16 passed, 0 failed (16 items)`                        |

## 6. 文档同步

- [x] 6.1 `docs/portfolio/README.md` §2.4：去掉「已知毛刺」那段
      （**修完就不该再挂着已知毛刺**），改成「显示活动标题 + 可点进详情」。
      **实测**：§2.4 改成 ✅「现在显示活动标题、且点得进去」+ 说明**活动被删**时的占位。

- [x] 6.2 `docs/notes/pitfalls.md`：本轮踩到的坑当场记
      （症状 / 根因 / 修法 / 教训 四段式）。
      **实测**：新增「**一个 schema 被两个语义共用时 ⇒ 拆开，不是复用**」一条
      （含「归因是 `b38b727`，**不是新回归**」的定位过程）。

- [x] 6.3 `docs/plan/roadmap.md`：跨模块待办表登记本轮；
      若 roadmap 有模块表需要加行，按表头列名补。
      **实测**：跨模块待办表里**没有**这一条（作品集 README 原先说「登记在
      roadmap 的技术债表里」，**实际并没有** —— 那句话本身就不准）⇒
      改在**模块总表**的 `0008c-2-c-profile` 行（拥有「我参与的」那一栏的模块）
      末尾追加「✅ 后续修（`0015`，2026-12-26）」一段。

## Workflow follow-up

- 实现完成后走 `/opsx:apply` → 验证 → `/opsx:archive 0015-profile-enrollment-info`
  （把 `enrollment` 的新 Requirement 与 `c-end-profile` 的修改并入主 specs）。
- 归档**必须等用户明确发话**。

---

## 7. 实现中撞到的**既有缺陷**（已用独立 commit 修，**单独列出**）

- [x] 7.1 **一行报名记录的紧急联系人密文解不开 ⇒ `GET /enrollments/mine` 整个 500**
      ⇒ 个人中心**整页**显示「服务暂时不可用」，连**正常**的报名也看不到。
      ⚠️ **不是 0015 引入的**：改动前的 `listMine` 里那句 `decryptContactName`
      **一模一样**（已用 `git stash` 比对验证：还原后**同样 500**）。
      根因是**本地演示库里那几行旧数据**是用**另一个密钥**加密的（密钥轮换）。
      **修法**：**逐行降级** —— 解不开的那一行姓名给 `null`，其余行照常；
      口径与 `hostContactPhone` **完全一致**（那边早就 catch 了）。
      **验证**：单测两条（解不开 ⇒ `null` 且**不抛** / 解得开 ⇒ 照常返回明文）；
      实测修前 `GET /enrollments/mine` → **HTTP 500**，修后 → **HTTP 200**。
      ⚠️ **单独成一个 commit**（可独立回退）⇒ 详见那条 commit 的说明。
