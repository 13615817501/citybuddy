# 0011-b-end-ui-completion 收尾交接（2026-12-18）

> 写法约定见 [`_template.md`](_template.md) 与
> [`harness/conventions/session-handoff.md`](../../harness/conventions/session-handoff.md)。
> 已写进归档件 `design.md` / `qa-report.md` 的只指路，不重抄。

**状态**：分支 `feat/0011-b-end-ui-completion`，6 commit（合并 main 1 + 0011 五笔），
工作区干净，**已推送**，**已归档**（`openspec/changes/archive/2026-12-18-0011-b-end-ui-completion/`，
规格并入 `openspec/specs/b-end-admin-console/` —— **3 条 Requirement 加进既有能力**，
**主 specs 仍是 14 份**（本 change 不新增能力目录）。
**下一步第一件事**：开 PR（保留提交历史、**不 squash**）→ 合并进 `main`。

## 0. 三十秒版

B 端「运营与数据看板」（稿 B02）与「用户管理」（稿 B05）此前**只画了契约里有真数的部分** ——
趋势大图与品类环图因后端没有聚合而空缺，用户页的统计卡同理。本轮按
「**先补后端聚合与契约字段，再让前端画真图**」把它做完：

- **后端**：`GET /admin/dashboard` 新增 `trend`（近 30 天按日，**恒 30 项**、东八区日界、
  **后端补零**）与 `categoryDistribution`（全量活动按品类分组，各项之和 = 活动总数）；
  新增 `GET /admin/users/stats`（注册用户总数 + 平均信用分，**空库为 `null`**）。
- **契约**：进 `packages/shared`（`AdminDashboardSchema` / `AdminUserStatsSchema`），
  `pnpm codegen` 同步 api-client，**DTO 与 Zod 双写防漂移**有测试守着。
- **前端**：`packages/ui` 新增**手写 SVG** 的 `line-chart` / `donut-chart`（零图表依赖）；
  看板页与用户页渲染趋势图 / 环图 / 统计卡 —— **空数据给空态、取数失败给失败占位，
  任何情况不画编造的图形**。
- **顺带**（roadmap 归属 0011）：**`pnpm dev` 从来不起 C 端 H5** 已修 + 加机械守卫。

验证：typecheck ✅ · lint ✅ · 单测 **995**（原 946，+49）· e2e **72 passed / 2 skipped**
（原 69，+3）· `openspec validate --all --strict` **15/15** · 归档前自测 **P0 为空**。

## 1. 执行顺序

1. 契约（shared）→ `pnpm --filter @citybuddy/shared test`（132）
2. 后端聚合 + DTO + 双写防漂移 → `pnpm --filter @citybuddy/api test`（640）
3. `pnpm codegen`（**要数据库在跑**，见 §3）→ api-client 重新生成
4. `packages/ui` 两个图表组件 → admin 看板页 / 用户页 → admin vitest（58）
5. e2e b02 追加**数值断言** → `pnpm test:e2e --workers=1`（72 passed）
6. 顺带修 `pnpm dev` + 机械守卫 → `node scripts/check-dev-scripts.mjs`
7. 文档 → `openspec validate --all --strict` → `openspec archive 0011-b-end-ui-completion -y`

五笔提交（**PR 不 squash**）：`34e4467` 后端契约与接口 · `c12e48b` 前端 UI 与测试 ·
`78e5255` fix(dev) · `b84ef21` docs(0011) · 收尾提交（交接单 + 归档）。

## 2. 别改回去的（本轮新增，标清踩过还是预防）

1. **不要把 `averageCreditScore` 的 `null` 兜成 `0`**（预防）：`null` = 「还没有用户、
   算不出平均分」，`0` = 「平均分真的是 0」。兜成 0 用户页就会显示「平均 0 分」——
   那是在编数字。契约用 `z.number().nullable()`，单测守着「整块里只有一个 0」。
2. **不要把趋势的补零挪到前端**（预防）：日期口径只在一处实现。CI 在 UTC、本地在 UTC+8，
   两端各补一遍迟早差一天；契约已钉死 `trend` 恒 30 项。
3. **不要用 `toISOString().slice(0,10)` 当日历日**（踩过）：那是 **UTC 日期**，
   东八区 08:00 之前会算成「前一天」—— 点数对得上但日期错位，**看起来还挺合理所以更难发现**。
   用 `dayKey()` / `startOfToday()` 那套 +8 偏移。
4. **不要给看板加聚合而忘了补测试里的 mock**（踩过）：mock 是
   `as unknown as PrismaService`，**typecheck 抓不到**「service 调了 mock 里没有的方法」，
   症状是**十个用例集体 `TypeError`**。加字段先补 mock。
5. **不要在契约里内联嵌套对象却不导出**（踩过）：双写防漂移测试要**逐层**比对字段集合，
   内联的 `z.object({...})` 没有名字就引用不到（`TS2305`）。嵌套对象也导出成命名常量。
6. **不要用通配 `--filter "./apps/*"` 写根 `dev`**（预防）：pnpm 对**缺脚本的包静默跳过、
   退出码 0** —— 少起一个服务**没有任何报错**，症状只是「5173 从来没人监听」。
   现在根 `dev` 显式列三个服务，`scripts/check-dev-scripts.mjs` 守着（实测删掉
   `apps/app` 的 `dev`，守卫当场红）。
7. **不要把 `docs/api/README.md` 的改动留到下一个提交**（预防）：接口改了文档没改，
   没有任何自动检查会发现，但面试官会照文档跑一遍（config-docs-sync 约定）。

## 3. 易错点（只留最容易踩的）

- **`pnpm codegen` 要数据库在跑** —— OpenAPI 生成器会**把 Nest 应用整个起一遍**，
  Prisma 连不上就报「生成失败」，容易被当成 codegen 工具坏了。详见
  `docs/notes/pitfalls.md` 2026-12-18 第一条。
- **`pnpm --filter ... dev` 对缺脚本的包静默跳过** —— 详见
  `docs/notes/pitfalls.md` 2026-12-13 那条（0011 已补脚本 + 守卫，并订正了它的「如何修复」段）。
- **`degraded: true` ≠ AI 挂了** —— 本轮 e2e 时 AI 服务（8765）没起，调试台走的是降级路径，
  用例仍全绿；**演示前预热一两次**。

## 4. 环境 / 启动坑（只留会阻塞的）

- **C 盘曾被 Docker 数据盘占满**（2026-12-18）：`docker_data.vhdx` 25.4 GB 在 C 盘，
  导致 `tsc` OOM、Docker 引擎起不来（`0xc00000fd`）。**已把 Docker 数据盘迁到
  `D:\DockerData`**（卷与种子数据完好）。⚠️ **在 Docker 内部 prune 不会把空间还给宿主** ——
  vhdx 文件不会自动缩小；要还空间只能迁盘或压缩（需管理员）。
- **e2e 本地要 `--workers=1`** —— 这套用例共用开发码账号与数据库，并行跑会假失败。
- e2e 会留**孤儿 api 进程**占着 3000（`node --enable-source-maps …\dist\main`），
  跑完 `netstat -ano | grep :3000` 检查并 `taskkill //PID <pid> //T //F`。

## 5. 外部依赖（缺了会阻塞演示）

- `NPM_REGISTRY` / `PRISMA_ENGINES_MIRROR` / `PIP_INDEX_URL`：本机到官方源不可达，
  **三个都要**在 `.env` 里覆盖，缺一个 `--build` 就要 52 分钟起。
- **演示账号**：`haolin.lin@citybuddy.internal` / `CityBuddy#Enterprise`（seed）。
- ⚠️ **4 个演示镜像被 `docker image prune -a` 清掉了**（`citybuddy/{api,admin,ai-service,h5}:local`）
  —— 要跑容器化演示需重建。

## 6. 参考索引（不重抄，只指路）

- 方案与取舍：`openspec/changes/archive/2026-12-18-0011-b-end-ui-completion/design.md`
  （D1 端点形态 · D2 契约归属 · D3/D4 两个图表组件 · D5 聚合与补零 · **D7 `pnpm dev` 修复**）
- 归档前自测：同目录 `qa-report.md`（11 条 Scenario 逐条、4 条盲区、**P0 为空**、3 条 P2 Action Item）
- 任务与验证证据：同目录 `tasks.md`（18/18，每条带实测数字）
- 坑：`docs/notes/pitfalls.md` 2026-12-18 那四条 + 2026-12-13 那条（已订正）
- API 文档：`docs/api/README.md`「B 端（operator / admin）」下的 0011 段

## 7. 下一会话开场白（0009b 作品集文档）

```
读 docs/handoff/2026-12-18-0011-b-end-ui-completion-收尾交接.md 的「三十秒版」与 §2。
0011（B 端 UI 补全）已归档（规格并入 openspec/specs/b-end-admin-console/，
3 条 Requirement 加进既有能力，主 specs 仍是 14 份），
随 PR 合并进 main。

接下来做 0009b（作品集文档）：README 讲清问题、架构与取舍、ADR ≥3、评测报告有数、demo 可跑。
开工前先读 docs/plan/roadmap.md 第 17 行与「需求账本」——
⚠️ pnpm plan 读不到 ③ 表（归 0009b，要先决定 6 列表怎么塞进 7 列渲染）。
⚠️ 本机 C 盘曾被 Docker 数据盘占满（已迁 D:\DockerData）；4 个演示镜像被 prune 掉了，
   要做 demo 截图/录屏得先重建镜像。
```

## 8. 0011 合并前验收修复（2026-12-18 / 12-19，PR #10 未合并前补的）

PR #10 开着的时候做了一轮**验收修复**，分两笔提交（都在本分支，
**不 squash**、不重新归档 0011）：

### 8.1 `fix(admin-users)` —— 用户列表分页 · 操作列对齐 · 解封闭环 · 脏数据清理

- **分页**：`GET /admin/users?page=&pageSize=&keyword=` → **`{ list, total }`**
  （此前是裸数组 + `take: 100` 截断，第 101 条以后的人**根本列不出来**）。
  契约进 `packages/shared`（`AdminUserSchema` / `AdminUserPageSchema`），
  DTO 与 Zod 双写防漂移已补测；`pnpm codegen` 已同步 `openapi.json` 与 api-client。
  前端用共享的 `TablePager`（翻页后视口回到表格顶部）；**搜索/清空 → 页码重置为 1**
  （表单只提交 keyword，URL 里不带 page）。
- **操作列**：左对齐 + 固定宽度 + 不换行；「信用纠偏 / 封禁 / 解封」三个按钮
  同高同圆角（`h-8 rounded-full`）。
- **解封闭环**：新增 `POST /admin/users/:id/unban`（`BANNED → ACTIVE`，
  **同时清空 `bannedUntil`**）；已封禁行显示**柔和绿色**「解封」按钮 +
  二次确认 + Toast「解封成功」。
  ⚠️ **此前只有封禁没有解封** —— 运营封错一个人就永远回不来（只能改库）。
- **封禁到期时间**：从「手输 ISO 字符串的文本框」改成
  **日期 + 时间选择器**（复用 `CustomDatePicker` / `CustomTimePicker`，精确到分钟）
  - 「永久封禁」勾选框 + 1 天/7 天/30 天快捷项；本地时区展示、提交转 ISO/UTC，
    过去时间被拦住（纯函数在 `apps/admin/src/lib/ban-expiry.ts`，有单测）。
- **手机号形态统一**：有号 `138****8000`、其余一律 `-`（此前混着 `****` / `—` / `-`）。
- **脏数据清理**：新增 `pnpm db:cleanup-test-users`（**默认只打印不删**，
  `--yes` 才删）—— 按昵称标记清掉 e2e/冒烟账号（本次本地库 487 → 476）。
  ⚠️ **不是 migration**（迁移会在生产库上跑）。

### 8.2 `fix(admin-breadcrumb)` —— 面包屑按菜单层级

- 去掉「控制台」根前缀（它没有对应页面，是死链）；面包屑改由**侧边栏同一份配置**
  （`apps/admin/src/lib/nav-config.ts`）推导，**层级与侧边栏必然一致**；
  父级可点（进它的第一个子页面，不是死链），末级不可点 + 深色加粗，分隔符 `>`。
- 顺带：侧边栏版本号 `v3.1` → **`v1.0`**。

### 8.3 `fix(admin-user-detail)` —— 纠偏后列表不更新 + 用户详情抽屉

**① 纠偏后列表不更新（真 bug，根因在后端）**：
`CreditService.effectiveScores()` 取有效信用分时，查询是「新的在前」
（`createdAt desc`），循环里却**无条件覆盖** → 最后写入的是**最旧**的那条 →
「最新一次纠偏」不生效（运营看到分数纹丝不动，接口直接调也一样）。
改成**只认第一条**（最新的那条）再盖到自动分上。
⚠️ 这条口径是**全局**的（用户列表 / 活动详情 / 个人中心 / 检索排序共用），
单测补了「多条调整 → 取最新」的三例（回退修复会红）。

**② 用户详情抽屉（事后追溯的入口）**：

- 新增 **`GET /admin/users/{id}`**（**只读**）→ 基础信息 + **全部信用纠偏记录**
  （时间 / 绝对值 / 调整前后分数 / 原因 / 有效期 / 状态 / 操作人）；
- 契约进 `packages/shared`（`AdminUserDetailSchema` / `AdminCreditAdjustmentSchema`），
  DTO 双写防漂移已补测，`pnpm codegen` 已同步 openapi 与 api-client；
- 操作列**最后**一列加「**详情**」按钮 → 右侧 Drawer；
  抽屉顶部是**昵称 + 掩码手机号**（避免调错人），手机号**始终掩码**
  （完整号码要单独权限 + 审计，本期不给）；
- ⚠️ **列表接口不返回纠偏历史**（列表要分页）→ 抽屉**按需取**；
- 过期与撤销的记录**也在列表里**（不删）—— 状态徽章说清
  「生效中 / 已过期 · 已回归自动算分 / 已撤销」；
- **用户 ID 降级到面板底部**：小字 + 等宽 + `truncate` + 「复制 ID」按钮
  （基础信息区只留运营要看的字段）；
- ⚠️ **封禁/解禁记录没画** —— 库里**没有**封禁流水表，不造假。

**③ 纠偏表单**：**原因必填**（红星 + 留空提交被拦 + 红字挂在控件正下方 +
聚焦第一个错字段）；每次打开弹窗**重置**（信用分回当前值）。

**④ 演示库脏数据清理**（**默认只打印不删**，`--yes` 才删）：

- `pnpm db:cleanup-test-users` —— 补上 `用户{4 位十六进制}` 这个形状
  （此前**一个都清不掉**：e2e 每次用新手机号建号）；
- `pnpm db:cleanup-test-credit-adjustments` —— 删测试纠偏记录
  （判据：挂在 e2e 账号下 / 原因带测试标记），连带 `credit_records` 一起删。
- ⚠️ **两个都不是 migration**（迁移会在生产库上跑）。

## 9. 留给后续的 Action Item（无 P0）

1. **[P2]** 补「人工纠偏不参与平均信用分」的单测（`credit_adjustments` 有记录时均值不变）。
2. **[P2]** 把 `GET /admin/users/stats` 加进 `admin-auth.spec.ts` 的 `RolesGuard` 用例（非运营 → 403）。
3. **[P2]** 趋势的逐日数值断言下沉到 e2e（需构造固定时间的 `match_logs`）。
4. **[已做 · 2026-12-19]** **用户列表分页** —— PR #10 合并前补上了
   （`GET /admin/users` 返回 `{ list, total }`，见 §8.1）。
   ⚠️ **`GET /admin/users` 的响应形状变了**（裸数组 → `{ list, total }`）——
   外部消费方若有，请同步改。
5. **[已拍板]** **争议工单 / 申诉流永久砍掉**（Owner 2026-12-13）—— 任何后续 change 不得再立项。
6. **[技术债]** `apps/admin` 缺自己的 `eslint.config.mjs` → Next 规则一条没生效；
   补它会冒存量违规，**必须独立成 change**（仍在 roadmap 台账）。
