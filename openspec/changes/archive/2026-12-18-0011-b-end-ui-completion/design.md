# Design

## Context

- 看板页（`apps/admin/src/app/(console)/page.tsx`）现状：**一次** `apiFetch(adminPaths.dashboard)`
  取回 11 个标量后渲染 KPI 卡；`DashboardStats` 类型**本地定义**在
  `apps/admin/src/components/dashboard-cards.tsx`（违反「跨端字段只在 shared 定义」约定，本次归位）。
- 用户页（`users/page.tsx`）现状：`GET /admin/users` 返回**裸数组** `UserRow[]`，无任何聚合字段。
- `packages/ui` 已有**手写 SVG、零图表依赖**的先例：`charts/grouped-bar-chart.tsx`
  （0010a 评测快照用，几何参数移植自 `docs/eval/build-dashboard.mjs`），且受
  `check-ui-client-boundary.mjs` 守卫（用 hooks 必须 `"use client"`，禁止依赖 next）。
- 后端日界先例：`admin.service.ts` 的 `startOfToday()` 等**固定东八区**（CI 在 UTC，
  本地在 UTC+8，「今日」必须两地同义）—— 30 天趋势的「按日」沿用同一日界。
- 主 spec 已有「B 端列表强制分页」，但用户列表是**已知欠账**（裸数组）——本 change 不碰它，
  设计上要给未来的分页改造留出合并路径（见 D1）。

## Goals / Non-Goals

**Goals:**

- 看板新增两块真实聚合：近 30 天按日趋势（匹配用户数 / 发布活动数）、品类分布环图。
- 用户页新增两张统计卡：注册用户总数、平均信用分（空库给占位，不把 0 当平均分）。
- 看板响应契约进 `packages/shared`，admin 前端类型从 shared 导入，`pnpm codegen` 同步。
- 图表组件进 `packages/ui`（手写 SVG，沿用 grouped-bar-chart 的边界与风格）。

**Non-Goals:**

- 争议工单 / 申诉流（**永久砍掉**，Owner 2026-12-13 拍板，任何后续 change 不得复活）。
- 通道健康度与 RRF 融合监控（0010a 调试台已有评测快照，看板侧常驻监控另行评估）。
- 种子局运营卡（0007c 发布页已覆盖操作入口，看板保留既有 `officialSeedCount` 标量）。
- 用户列表分页（既有欠账，单独排期）。
- 任何数据库结构变更、任何检索/AI 行为改动。

## Decisions

### D1 聚合的端点形态：扩展 dashboard + 用户统计独立端点

**选择**：趋势与品类分布**并入 `GET /admin/dashboard` 响应**（新增字段）；
用户统计走**新端点 `GET /admin/users/stats`**。

- 备选 A（全并入 dashboard）：用户页为了两张卡要拉整包看板数据，语义错位；否决。
- 备选 B（趋势/品类独立端点）：看板页从 1 次取数变 3 次，网络瀑布变长，MVP 数据量下
  独立缓存/按需加载的收益为零；否决。
- 备选 C（用户统计并入 `GET /admin/users` 响应）：要把响应从数组改成对象 —— **破坏性**，
  且与未来分页改造（数组 → `{ list, total }`）撞车；否决。
- **演进路径**：未来用户列表做分页、响应形状反正要改成 `{ list, total }` 时，可把 stats
  并入该响应并下线 `/users/stats`（契约届时按破坏性变更流程走）。

### D2 契约归属：packages/shared 新增两个 schema

**选择**：`packages/shared/src/contracts/admin.ts` 新增 `AdminDashboardSchema`
（含既有 11 个标量 + `trend[]` + `categoryDistribution[]`）与 `AdminUserStatsSchema`；
admin 前端删除本地 `DashboardStats`，改为 `z.infer` 导入；跑 `pnpm codegen` 再生成 api-client。

- 备选（维持前端本地类型）：正是现状，违反工程约定第一条；否决。
- 字段全部 **additive**：既有字段不改名不删除，旧消费方不受影响，无需版本前缀。
- `trend` 的形状定为 `{ date: string(YYYY-MM-DD); matchUsers: number; publishedActivities: number }[]`，
  **固定 30 项、按日升序**（见 D5 补零决策）。

### D3 趋势图组件：packages/ui 新增 line-chart（手写 SVG）

**选择**：新增 `packages/ui/src/charts/line-chart.tsx`，手写 SVG 折线（双序列、
30 个日刻度、hover 原生 `<title>` 提示），几何风格对齐 grouped-bar-chart（同套 padding/字号常量）。

- 备选 A（引入 recharts/echarts 等三方库）：与 ui 包「零依赖手写 SVG」先例冲突，包体与
  供应链成本不值；否决。
- 备选 B（复用 grouped-bar-chart 画 30 天柱状）：30 组×2 序列的柱子密到不可读，且稿 B02
  的趋势大图是折线形态；否决。
- 守卫：组件带数据 props、无 hooks 则可不加 `"use client"`；一旦加交互 state 必须加指令
  （`check-ui-client-boundary.mjs` 会拦）。

### D4 环图组件：packages/ui 新增 donut-chart（手写 SVG）

**选择**：新增 `packages/ui/src/charts/donut-chart.tsx`，SVG 圆弧（stroke-dasharray 或 path 弧）
按品类占比分段，中心留总数，hover `<title>` 给品类名+数量；**空数据不绘制环，由调用方渲染空态占位**
（spec 已定：不画空环图）。

- 备选（堆叠条代替环图）：不符合稿 B02 的品类环图形态；否决。
- 品类色板沿用 0010a 评测卡的做法：组件收 `fillByGroup` 映射，颜色由调用方（admin）决定，
  ui 包不内置业务语义色。

### D5 聚合实现：Prisma groupBy 直查 + 后端补零

**选择**：

- 趋势：`matchLog.groupBy(by:[userId], where:{每日窗口})` 逐日成本太高 —— 改为
  `matchLog.findMany({ where: 30天窗口, select: { createdAt, userId } })` 后在服务端按
  东八区日界归并去重（MVP 量级千行，内存归并简单且可测）；活动数用 `activity.groupBy` 或同法归并。
  ⚠️ 实现时若 matchLog 行数已上万，退化为 30 次 `groupBy` 并行或 SQL `date_trunc`（东八区偏移
  `AT TIME ZONE 'Asia/Shanghai'`）——两个方案都在 tasks 里留了验证点。
- 品类分布：`activity.groupBy(by:[category], _count)`，直接映射。
- 用户统计：`user.count()` + `user.aggregate({_avg: { creditScore }})`；`_avg` 为 null（空库）
  时响应 `averageCreditScore: null`，前端据此渲染占位 —— **null 与 0 语义不同，契约里分开**。
- **补零在后端**：契约保证 `trend` 恒为 30 项（无数据的日期计 0），前端只管渲染，
  日期逻辑不进前端（契约测试好写，也避免两端各补一遍不一致）。

- 备选（Redis 缓存聚合结果）：MVP 演示库量级下是负资产（多一个失效问题）；不做。
  **演进触发条件**：单次 dashboard 聚合 > 500ms 时再评估缓存或物化。

### D6 数据模型 / 迁移 / 回滚

- **数据模型：零变更**，所有聚合由既有表（match_logs / activities / users）推导，无 Prisma 迁移。
- **回滚**：契约 additive —— 回滚即还原代码，新字段消失、旧字段不动，前后端可独立回退；
  无数据库回滚需求。

### D7 顺带修掉「`pnpm dev` 静默不起 C 端 H5」（roadmap 归属 0011）

**背景**：roadmap「跨模块的待办」表把这条明确归给 `0011` ——
`apps/app` 只有 `dev:h5` / `dev:mp-weixin` / `dev:app`，而根 `dev` 用
`--filter "./apps/*"` 的通配写法 ⇒ pnpm **静默跳过、退出码 0**，5173 从来没人监听。
0009a **只改了三处文档**，刻意没补脚本（裸 `dev` 该默认哪个平台是 C 端的决定）。

**选择**：三件事一起做。

1. **`apps/app` 补裸 `dev`**（`= uni`，与 `dev:h5` 同命令）——
   裸 `dev` 的默认平台**定案为 H5**（H5 是兜底交付形态，PRD 的主形态是微信小程序，
   但小程序要真机 + 预览版号，本地开发流是 H5）。同一条命令、不引第二份配置。
2. **根 `dev` 从通配改成显式列三个服务**：
   `pnpm --parallel --filter @citybuddy/api --filter @citybuddy/admin --filter @citybuddy/app dev`。
   通配写法会让**任何**缺 `dev` 的新包静默混进来；显式列 = 少一个服务是**看得见的改动**。
3. **加机械守卫** `scripts/check-dev-scripts.mjs`（接入根 `pnpm lint`）：
   ① 根 `dev` `--filter` 列出的每个包都必须有 `dev` 脚本；
   ② 三个服务一个都不能少；
   ③ `apps/app` 的裸 `dev` 必须与 `dev:h5` 同命令。
   —— **pnpm 对缺脚本的包是静默跳过、退出码 0，只有守卫能抓住这种「少起一个服务」**。
   实测：把 `apps/app` 的 `dev` 删掉，守卫当场红（EXIT=1）。

**为什么不用「根 dev 显式列 + 不给 apps/app 补 dev」**：那样根 dev 会显式引用一个
**没有 `dev` 脚本**的包 —— 同样静默跳过，且这次是「自己写的命令引用自己没写的脚本」，
比通配更让人以为它跑起来了。

**边界**：`pnpm dev:app`（单独起 H5）保留 —— 有人只想起 C 端时还用得上；
AI 服务是 Python 项目、不在 workspace，`pnpm dev` 起不了它，`pnpm dev:ai` 不变。

## Risks / Trade-offs

- **手写两个图表组件的成本**（各 0.5–1 天）：换来零依赖与风格统一；grouped-bar-chart 已验证
  该路线可行，几何常量可复用。
- **日界时区**：趋势的「日」必须与看板既有「今日」口径一致（东八区）；CI（UTC）与本地（UTC+8）
  跑同一断言要同义 —— 单测用固定时刻注入（沿 `admin-dashboard.spec.ts` 先例）。
- **平均分的 null/0 语义**：契约若用 0 表示「无用户」，前端就会把占位画成「平均 0 分」——
  已在 D5 钉死为 null，契约测试要覆盖。
- **趋势内存归并的上限**：matchLog 上万行后 `findMany` 全量拉取会变慢；D5 已给退化方案，
  tasks 里留「行数阈值检查」一条，避免上线后才发现。
