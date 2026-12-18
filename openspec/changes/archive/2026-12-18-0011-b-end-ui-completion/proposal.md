# Proposal

## Why

B 端「运营与数据看板」（稿 B02）与「用户管理与信用纠偏」（稿 B05）当前只画了契约里有真数的部分：
看板只有 KPI 标量卡，设计稿的 **30 天趋势大图**与**品类分布环图**因后端没有对应聚合而一直空缺；
用户页顶部的**注册用户总数 / 平均信用分**统计卡同理。按「设计稿与契约冲突一律不显示、前端绝不编数字」
的红线，这个取舍在当时是对的；但要让 B 端达到设计稿的完成度（作品集演示需要），正确路径是
**先补后端聚合与契约字段，再让前端画真图** —— 本 change 就是把这条路径立项。

## What Changes

- `GET /admin/dashboard` **新增字段（additive，非破坏）**：
  - `trend`：近 30 天按日聚合的时间序列（**恰 30 项**：每日匹配用户数、每日发布活动数），
    供趋势大图渲染；
  - `categoryDistribution`：按活动品类聚合的数量分布，供环图渲染。
  - ⚠️ **口径以 tasks.md / design.md D2 为准**：`trend` 的形状钉死为
    `{ date(YYYY-MM-DD, 东八区), matchUsers, publishedActivities }` —— **两条序列**。
    （初稿这里写的是「每日 AI 匹配数与降级数」，实现时按 spec delta「至少包含匹配
    用户数与新发布活动数」收窄为两条：AI 成功率 / 降级率在看板上已是**当日标量**
    （`aiMatchSuccessRate` / `aiDegradeRate`），再按日铺一套只会多两倍口径要维护。）
- `GET /admin/users` 页面新增聚合来源：**注册用户总数**与**平均信用分**
  （随用户页响应或看板响应返回，归属见 design.md）。
- B 端看板页渲染 30 天趋势图与品类分布环图（数据全部来自上述真实聚合；无数据的日期/品类如实为空或 0）。
- B 端用户管理页顶部渲染「注册用户总数 / 平均信用分」统计卡（设计稿 B05 的卡位，但**只画有真数的两张**）。
- 看板/用户页聚合字段进 `packages/shared` 契约（现状：`DashboardStats` 只定义在 admin 前端，违反
  「跨端字段只在 shared 定义」的约定，本次一并归位），随后 `pnpm codegen` 同步 api-client。

## Capabilities

### New Capabilities

（无 —— 本 change 不引入新能力，只补齐既有能力的展示与聚合。）

### Modified Capabilities

- `b-end-admin-console`：对该既有能力**新增三条 Requirement（delta 用 ADDED，既有需求文本零改动）** ——
  「运营看板展示近 30 天趋势」「运营看板展示品类分布」「用户管理页展示注册用户总数与平均信用分」。
  既有「运营看板展示当日指标」「用户列表、封禁与信用分纠偏」的行为不变，故不用 MODIFIED 重述。

## Out of Scope

- **争议工单 / 申诉流：永久砍掉**（Owner 2026-12-13 拍板）。稿 B05 的「争议申诉待处理」卡与
  申诉审核工作流不在 PRD 范围内，产品域模型里也没有「申诉」实体，**任何后续 change 不得再立项**。
- **通道健康度与 RRF 融合监控**（稿 B02 右下）：不进本 change。0010a 的 `/ai-debug` 调试台已有
  真实数据的评测快照（五路策略对比柱状图），看板侧是否需要常驻监控留待 0009a 之后单独评估。
- **种子局运营卡**（稿 B02「批量冷启动注入」）：0007c 的官方种子发布页已覆盖其操作入口，看板侧
  仅保留既有 `officialSeedCount` 标量，不新增聚合。
- 不改动任何检索/AI 行为；不做数据库结构变更（所有聚合均由既有表推导）。
- **用户列表分页**：既有主 spec「B 端列表强制分页」要求主体列表分页，但 `GET /admin/users`
  至今返回裸数组（0010a 只落了活动列表与匹配记录两处）—— 这是**既有缺口**，不混进本 change，
  单独记入 roadmap 待办，由 Owner 决定排期。

## Impact

- **契约（additive，非破坏）**：`packages/shared` 新增看板聚合 schema（趋势序列、品类分布、用户统计），
  既有字段一个不动、不改名、不删 —— 旧前端消费新响应不受影响，无需版本前缀或兼容期。
  `packages/api-client` 走 `pnpm codegen` 再生成，禁止手改。
- **后端** `apps/api`：`admin.service.dashboard()` 增加按日 groupBy（近 30 天）与按品类 groupBy；
  用户总数/平均信用分为两条轻量聚合。均为只读查询，无迁移。
- **前端** `apps/admin`：看板页新增两张图表卡（复用 `packages/ui` 的图表组件形态，如需环图组件则新增）；
  用户页新增统计卡；`DashboardStats` 类型改为从 `packages/shared` 导入（删除前端本地定义）。
- **性能**：30 天按日聚合在 match_logs 上 groupBy，量级为 MVP 演示库（千行级），无需缓存；
  若未来行数增长，再评估物化或 Redis 缓存（记入 design.md 备选）。
- **文档**：`docs/api/README.md` 的 dashboard 响应示例、roadmap 对应行同步更新（config-docs-sync 约定）。
