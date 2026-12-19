# 归档前自测报告 · 0011-b-end-ui-completion

> 依据 [`harness/conventions/pre-archive-qa.md`](../../../harness/conventions/pre-archive-qa.md)。
> 自测时间：2026-12-18（本轮 apply 收尾）。
> 环境：Windows 10 Pro / 8GB / Docker Desktop（数据盘已迁 D:\DockerData）/ PostgreSQL 16 容器。
>
> **硬约束遵守情况**：本轮自测**没有**新建任何临时测试文件、**没有**改任何既有测试的标题或断言。
> 既有 `admin-dashboard.spec.ts` 的改动**只有两处**：① 给 mock 补上 service 新调的三个 Prisma 方法
> （`matchLog.findMany` / `activity.findMany` / `activity.groupBy`）② 新增用例。
> 改的都是**业务代码**去满足规格，没有为了「让检查通过」去动断言。
> 临时产物：无。

## 一、spec delta 的 11 条 Scenario 逐条覆盖

| #    | Scenario                                 | 覆盖它的测试                                                                                                                                                                                       | 判定 |
| ---- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| R1-1 | **趋势正常展示**                         | api 单测「恒 30 项」「窗口是今天往前 29 天」「同一天同一用户只算 1 个人」「发布数按天归并」；admin vitest「渲染 30 个日刻度」「两条序列各 30 个点」「真实数值原样渲染」；e2e b02「趋势 30 个刻度」 | ✅   |
| R1-2 | **近 30 天无任何数据**                   | api 单测「无数据的日期补 0，不缺项」；admin vitest「无数据的日期是 0（不是缺项、不是 NaN）」                                                                                                       | ✅   |
| R1-3 | **趋势数据源失败**                       | admin vitest「失败时给失败占位，一个图形都不画」；页面层 `page.tsx` 的 `failed` 分支 → `<FailedHint>`（代码审查）                                                                                  | ✅   |
| R1-4 | **未登录访问趋势数据**                   | e2e b02「未登录请求看板与用户统计 → 401」（真打 `/admin/dashboard`）                                                                                                                               | ✅   |
| R2-1 | **分布正常展示**（各项之和 = 活动总数）  | api 单测「按品类分组返回，各项之和 = 活动总数」；admin vitest「每个品类一段，data-value 之和 = 中心总数」；**e2e b02「环图各扇区 data-value 之和 = `GET /admin/activities` 的 total」**            | ✅   |
| R2-2 | **库中没有任何活动**                     | api 单测「一个活动都没有 → 空数组」；admin vitest「空数据 → 空态占位，**不画空环**」                                                                                                               | ✅   |
| R2-3 | **分布数据源失败**                       | admin vitest「失败时给失败占位，不画扇区」                                                                                                                                                         | ✅   |
| R3-1 | **统计正常展示**                         | api 单测「总数与平均信用分都来自真实聚合」；admin vitest「总数与平均分都渲染真实数值」；**e2e b02「用户统计卡与 `/admin/users/stats` 真实返回一致」**                                              | ✅   |
| R3-2 | **库中没有任何用户**（平均分不得显示 0） | api 单测「空库 → 平均分是 null（不是 0）」；admin vitest「null → 显示无数据占位，且整块里只有一个 0」                                                                                              | ✅   |
| R3-3 | **统计数据源失败**（列表行为不受影响）   | admin vitest「失败 → 失败占位，且不画任何数字」；`users/page.tsx` 统计**独立 try/catch**（统计失败不影响列表，代码审查）                                                                           | ✅   |
| R3-4 | **未登录访问用户统计**                   | e2e b02 同 R1-4（真打 `/admin/users/stats`）                                                                                                                                                       | ✅   |

**判定**：11 条 Scenario **全部有覆盖**，**无 P0**。

## 二、三个「不编数字」红线的机械守卫

- ✅ **`trend` 恒 30 项**：shared 契约 `z.array(...).length(30)` + 单测「29 / 31 都拒绝」
  - e2e「刻度数 = 30」—— 三层。
- ✅ **平均分 `null` ≠ `0`**：契约 `z.number().nullable()` + 单测「允许 null 但拒绝 NaN」
  - admin 单测「整块里只有一个 0」+ e2e「null 时页面显示暂无数据、不含 0.0」。
- ✅ **失败时不画图形**：admin 单测断言失败分支**没有 `<svg>`、没有 `data-tick`/`data-segment`**。

## 三、顺带修掉的 `pnpm dev` 缺陷（roadmap 归属 0011）

| 检查           | 实测                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 守卫能抓住回归 | 删掉 `apps/app` 的 `dev` → `scripts/check-dev-scripts.mjs` **EXIT=1** 并点名「pnpm 会静默跳过、退出码 0」；恢复后 EXIT=0 |
| 修好之后真能起 | `pnpm --filter @citybuddy/app dev` → H5 **5173** `ready in 4256ms`（跑完已杀进程）                                       |
| 文档同步       | README ×2、CLAUDE.md、runbook、交接单索引、0009a 交接单 §3 —— **与配置同一个提交**                                       |

## 四、验证总表（本轮真实输出）

| 项                                 | 结果                                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------- |
| `pnpm typecheck`                   | ✅ EXIT=0                                                                       |
| `pnpm lint`                        | ✅ EXIT=0（含新守卫 `check-dev-scripts.mjs`）                                   |
| `pnpm test`                        | ✅ **995 passed**（shared 132 / admin 58 / app 165 / api 640；原 946，**+49**） |
| `pnpm test:e2e --workers=1`        | ✅ **72 passed / 2 skipped / 0 failed**（原 69 + 2 skipped，**+3**）            |
| `openspec validate --all --strict` | ✅ **15 passed / 0 failed**（14 份主规格 + 0011 delta）                         |
| `git status`                       | 干净；`.env` 被 gitignore（**未进版本库**，只有 `.env.example`）                |

## 五、盲区（🛡️）

1. **趋势的「某一天真实匹配数」没有 e2e 级断言** —— e2e 断言的是刻度数与环图之和，
   「某天的 `matchUsers` 等于库里那一天的真实去重用户数」目前只有 api 单测（mock）覆盖。
   要在 e2e 里断言得先构造**固定时间**的 `match_logs` 行（e2e 环境里时间戳由用例自然产生）。
2. **`GET /admin/users/stats` 的 403（非运营角色）没有专门用例** —— 类级
   `@Roles("operator", "admin")` 覆盖了它，但 `admin-auth.spec.ts` 的 `RolesGuard` 用例
   没有点名这个新端点。
3. **「平均信用分不含人工纠偏」没有单测** —— 契约与文档都写明了口径
   （`users.credit_score` 列均值，人工纠偏在另一张表、逐条生效），但没有造出
   `credit_adjustments` 有记录时均值不变的断言。
4. **admin 页面层的「取数失败」分支只有组件级断言** —— e2e 无法在不 mock 的前提下让后端失败；
   `page.tsx` / `users/page.tsx` 的 `failed` 分支靠代码审查。

**Action Items**（无 P0；以下三条已写进交接单与 tasks.md）：

1. **[P2]** 补「人工纠偏不参与平均分」的单测（`credit_adjustments` 有记录时均值不变）。
2. **[P2]** 把 `GET /admin/users/stats` 加进 `admin-auth.spec.ts` 的 `RolesGuard` 用例（非运营 → 403）。
3. **[P2]** 趋势的逐日数值断言下沉到 e2e（需要构造固定时间的 `match_logs`）。

## 六、判定

**无 P0** → 按约定**直接执行归档**（`openspec archive 0011-b-end-ui-completion -y`），
三条 P2 Action Item 落进交接单「别改回去」与后续排期。
