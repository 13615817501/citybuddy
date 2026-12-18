# Tasks

## 1. 契约（packages/shared）

- [x] 1.1 `packages/shared/src/contracts/admin.ts` 新增 `AdminDashboardSchema`（收编既有 11 个标量 +
      `trend`：恰 30 项 `{ date(YYYY-MM-DD), matchUsers, publishedActivities }` 按日升序 +
      `categoryDistribution`：`{ category, count }[]`）与 `AdminUserStatsSchema`
      （`totalUsers: number`、`averageCreditScore: number | null` —— null 表示无用户，语义区别于 0）；
      `index.ts` 导出
- [x] 1.2 shared 单测：trend 非 30 项 / 日期格式错 / 负数一律拒绝；`averageCreditScore` 允许 null
      但拒绝 NaN；`pnpm --filter @citybuddy/shared test` 绿
- [x] 1.3 `pnpm codegen` 同步 `packages/api-client`（禁止手改 generated），全仓 typecheck 过

## 2. 后端（apps/api）

- [x] 2.1 `admin.service.dashboard()` 返回新字段：近 30 天趋势（**东八区日界**，与既有 `startOfToday()`
      同口径；**后端补零**保证恒 30 项）+ 品类分布（activity 按 category 聚合）。实现前先量
      matchLog 行数：万行内用窗口查询 + 内存归并；超阈值改并行 groupBy 或
      `date_trunc(... AT TIME ZONE 'Asia/Shanghai')`（design.md D5）
- [x] 2.2 新增 `GET /admin/users/stats`：`user.count()` + `_avg.creditScore`（空库 → null）；
      与其它 admin 端点同一运营角色守卫，未登录 401、非运营 403
- [x] 2.3 DTO 对齐契约：新增/修改 `@ApiProperty` 元数据与 Zod shape 一致（dto-drift 测试过）；
      admin 前端侧沿用 `AssertSameKeys` 编译期绑定（design.md D2）
- [x] 2.4 api 单测：固定时刻注入断言 30 天窗口边界（沿 `admin-dashboard.spec.ts` 先例）；
      无数据日期补 0；品类各项之和 = 活动总数；空库 `averageCreditScore` 为 null；
      `/users/stats` 未登录 401；`pnpm --filter @citybuddy/api test` 绿

## 3. AI 侧（apps/ai-service）

（本 change 无任务 —— 不触碰检索与 AI 行为。）

## 4. 前端（packages/ui + apps/admin）

- [x] 4.1 `packages/ui` 新增 `charts/line-chart.tsx`：手写 SVG 双序列折线、30 个日刻度、
      hover 原生 `<title>`，几何常量对齐 `grouped-bar-chart`；如用 hooks 必须带 `"use client"`
      （`check-ui-client-boundary.mjs` 会拦）
- [x] 4.2 `packages/ui` 新增 `charts/donut-chart.tsx`：SVG 圆弧分段、中心总数、
      `fillByGroup` 色板由调用方传入；空数据不绘制任何图形（空态由调用方渲染）
- [x] 4.3 admin 看板页：删除本地 `DashboardStats` 改从 `packages/shared` 导入；渲染趋势卡与
      品类环图卡 —— 环图空数据给空态占位文案，取数失败给失败占位 + 提示（沿用 ErrorBanner 模式），
      **任何情况不渲染编造图形**
- [x] 4.4 admin 用户页：顶部渲染「注册用户总数 / 平均信用分」两张统计卡；
      `averageCreditScore` 为 null 时显示无数据占位（**不得显示 0 分**）
- [x] 4.5 守卫全过：新卡片不引入 `overflow-y-auto` / 固定高度（`check-b-end-layout.mjs`），
      自然流布局；表头吸顶/分页既有规范不回退

## 5. 测试

- [x] 5.1 admin vitest（沿 `ai-debug-view.test.tsx` 先例）：看板趋势渲染 30 个刻度、环图空态、
      失败占位；用户页统计卡 null 占位、数值非 NaN
- [x] 5.2 e2e b02 追加**数值断言**（不靠肉眼）：趋势图刻度数 = 30；环图各扇区 `data-value`
      之和 = 页面展示的活动总数；用户页统计卡数值与 `/admin/users/stats` 真实返回一致
- [x] 5.3 全量验证：`pnpm test`（shared/api/admin/app 全部包）+ `pnpm test:e2e` +
      `openspec validate 0011-b-end-ui-completion --strict` 全绿，贴真实输出；smoke 受影响则重跑

## 6. 文档

- [x] 6.1 `docs/api/README.md`：dashboard 响应新增字段示例 + `GET /admin/users/stats` 条目
      （config-docs-sync 约定：与接口改动**同一提交**）
- [x] 6.2 `docs/plan/roadmap.md`：稿 B02/B05 的缺口行标注关闭（趋势/环图/统计卡），
      「争议工单/申诉流」标注**永久砍掉**（Owner 2026-12-13 拍板）；用户列表分页欠账单列待办
- [x] 6.3 踩坑当场记 `docs/notes/pitfalls.md`；收尾时更新 `docs/handoff/`（交接单 + 索引）
