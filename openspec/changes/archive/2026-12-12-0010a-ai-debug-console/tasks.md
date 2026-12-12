# Tasks

> 参考：范围与动机见 `proposal.md`，可观察行为见 `specs/`，实现取舍见 `design.md`（D1–D9）。
> **本轮无数据库结构变更** → 没有 Prisma 迁移任务；**`apps/ai-service` 零改动**（第 3 组只做确认）。

## 1. 契约（packages/shared）

- [x] 1.1 新增 `packages/shared/src/contracts/ai-debug.ts`（Zod + `z.infer`）：试跑请求、试跑响应（意图 / 各路召回 / 融合明细 / 降级 / 耗时 / 实际配置）、评测快照三个 schema，并从包入口导出；验证：`pnpm --filter @citybuddy/shared test` 与 typecheck 通过
- [x] 1.2 补契约单测：断言响应 schema 的键集合**不含**设计稿独有维度（置信度 / 距离 / 坐标 / 半径 / vibes / 独立信用通道 / 敏感词拦截率 / 索引类型 / P99），且必填字段缺失时 `parse` 失败；验证：新增单测全绿（design D8 第 2 条）

## 2. 后端（apps/api）

- [x] 2.1 **先存基线**：跑 `pnpm --filter @citybuddy/api eval:baseline` 并把输出存档（改动前指标），供 2.2 对比
- [x] 2.2 检索层**加旁路**（用户裁决：不动主干）：新增只读方法 `exclusionReasons(activity, intent): string[]`，把基础可见性与意图判定以「返回原因列表」的形式实现；**`isVisible()` / `satisfiesIntent()` 的 diff 必须为空**；`rrfFuse` 的默认参数提成模块级常量 `RRF_K = 60`（取值不变）；验证：新增一致性单测断言「`exclusionReasons` 为空 ≡ 主干判定通过」，现有检索单测全绿，且 `eval:baseline` 指标与 2.1 的基线逐项相同（**一旦抖动立刻回退并告知用户**）
- [x] 2.3 `retrieve()` 新增 `explain` 选项（默认关闭），为真时额外返回 `excluded`（含基础可见性与意图两类排除原因）、`fallback`、`rrfK`；验证：新增单测覆盖「explain=true 带原因」「缺省时返回形状与改动前一致」
- [x] 2.4 `DiscoveryService` 新增 `debugRun()`：复用同一个 `match()`，但**不调限流闸、不取用户上下文、不写 `match_logs`**，返回可解释明细 + `degradeReasons` + 逐条 `reasonSource` + `config{rrfK, embeddingModel}`；验证：新增单测断言「试跑前后 `match_logs` 条数不变」「连续试跑不触发限流降级」「规则文案被标为 `rules`」
- [x] 2.5 `admin` 模块补 DTO（class-validator + 每个字段 `@ApiProperty({ description: 中文说明 })`）与两个端点 `POST /admin/ai-debug/run`、`GET /admin/ai-debug/eval`；DTO 用 `import type` + 编译期断言绑定 shared 契约（**运行时零 import shared 的值**）；验证：typecheck 通过、Swagger 里字段都有中文说明、空 / 超长 query 返回 422 `VALIDATION_ERROR`
- [x] 2.6 评测快照读取：按 design D5 的规则读 `evals/results/`（只看 `*-retrieval*.json`、取最新、同日优先 `-llm-intent`；失败返回 `null` 不抛错）；验证：单测覆盖「正常读取 / 目录不存在 / 文件损坏」三种
- [x] 2.7 跑 `pnpm codegen`；验证：提交后 `git diff --exit-code openapi.json packages/api-client/src/generated` 输出为空

## 3. AI 服务（apps/ai-service）

- [x] 3.1 确认本轮 `apps/ai-service` **零改动**（不新增端点、不改 Prompt、不动模型参数）；验证：`git status` 中该目录无改动，且 `cd apps/ai-service && uv run pytest` 全绿

## 4. 前端（apps/admin）

- [x] 4.1 `adminPaths` 补 `aiDebugRun` / `aiDebugEval`；`AdminSidebar` 的 `NAV` 补「AI 意图检索调试台」并删掉那段「等 0010a 落地时再加」的注释；验证：`pnpm --filter @citybuddy/admin lint`（含 b-end-layout 机械守卫）通过
- [x] 4.2 `app/(console)/ai-debug/page.tsx`（服务端取评测快照与最近匹配记录，失败传 `null`）+ `actions.ts` 的 `runAiDebug`（不调 `revalidatePath`）；验证：`pnpm --filter @citybuddy/admin typecheck` 通过，且页面上评测区块 / 历史记录在无数据时不显示
- [x] 4.3 客户端控制台组件：输入框 + 预置场景 chip + 执行按钮（loading 防连点）+ **试跑期间全局「AI 分析中…」遮罩并禁用整个表单区域**（用户裁决）+ 意图区 + 召回区（稀疏 / 稠密 / 结构过滤候选数 / 被排除项及原因 / 兜底层）+ 融合表（各路排名、融合分与分解、同分标记、匹配度、理由与来源）+ 降级条 + 导出 Blob；**所有区块按可选字段条件渲染**；验证：typecheck 与 lint 通过
- [x] 4.4 组件单测（vitest）：字段缺失不渲染、降级条文案、通道缺席显示「缺席」而非空列表、试跑中遮罩出现且表单被禁用、导出内容与响应一致；验证：`pnpm --filter @citybuddy/admin test` 全绿

## 5. 测试与真链路验证

- [x] 5.1 单测全量：`pnpm --filter @citybuddy/shared test`、`pnpm --filter @citybuddy/app test`、`pnpm --filter @citybuddy/api test`；验证：三处全绿并记录真实数字
- [x] 5.2 e2e：新增调试台用例（运营登录 → 输入 query 试跑 → 断言四个区块出现 → 断言页面**不含**设计稿独有词「置信度 / km / HNSW / P99 / 敏感词拦截率 / 模拟降级」→ 断言试跑后历史记录条数不变 → 非运营账号 403）；验证：`pnpm e2e` 全绿（跑前先 `netstat -ano | grep :3001` 确认没有上个会话遗留的 orphan `next dev`，并清 e2e/smoke 脏数据）
- [x] 5.3 smoke：往 `apps/api/scripts/smoke-*.mjs` 加一条「调试台试跑真链路」—— 断言返回明细含各通道命中与融合分、且 `match_logs` 条数不变；验证：`pnpm --filter @citybuddy/api smoke` 全绿（AI 服务跑在 **8765**）
- [x] 5.4 `openspec validate 0010a-ai-debug-console --type change`（并试 `--strict`）；验证：通过

## 6. 文档

- [x] 6.1 同步 `docs/api/README.md`（三个调试台端点）与 `docs/plan/roadmap.md`（第 11 行状态 + 缺口⑥ 状态）；验证：`pnpm plan` 输出与表一致
- [x] 6.2 踩坑当场记入 `docs/notes/pitfalls.md`（本轮确实没有新坑就写明「本轮无新增」，不编）

## Workflow follow-up

- 归档前确认所有 task 已勾选、spec 增量已合入 `openspec/specs/`，再跑 `openspec validate --all && /opsx:archive 0010a-ai-debug-console`。
- 归档后更新交接单（`docs/handoff/`），并按 `harness/conventions/config-docs-sync.md` 复核接口变更是否还有未同步的文档。

## 7. 追加轮次：视觉重构 + 分页 + 恢复上架（2026-12-12 用户指令）

- [x] 7.1 侧边栏重构：一级 5 项 + 「活动审核与风控」可折叠父级（Ant Design Pro 形态：无 bullet、无引导线、选中只靠文字颜色、二级与一级同级项同字号同间距、**直角**）；验证：`admin-sidebar.test.tsx` 6 条 + `b02` e2e 3 条全绿
- [x] 7.2 新建 `packages/ui` 的共享件：`Table` / `TableHead` / `TableCard` / `TableEmpty` / `TableFooter` / `Badge` / `Card` / `CardHeader` / `Drawer` / `Pagination`；admin 接入依赖（`@citybuddy/ui` + tsconfig paths + tailwind content）；验证：`packages/ui` lint + typecheck 全绿
- [x] 7.3 **表格表头强制吸顶**：新建 `Table` / `TableHead`，6 处表格迁移；**关键**：表格外层 `overflow-x-auto` → `overflow-x-clip`（实测 `overflow-x-auto` 会让 sticky 相对外层定位 → 表头飞出屏幕，`y=-446`）；验证：`check-b-end-table-sticky.mjs` 机械守卫 + e2e 数值断言（滚动后表头 `y ≈ 64`）
- [x] 7.4 **自然流 + 视口归位**：撤掉 `min-h` 缓冲区；新增 `FilterTabs` / `TablePager`，切 Tab 与翻页后视口归位到表格顶部（**必须在导航完成后**做 —— 用 `useEffect` 监听 pathname / searchParams，`onClick` 里连等两帧会被 Next 的「导航即归顶」覆盖）；验证：e2e 断言表格顶边 `56 ≤ y ≤ 96`
- [x] 7.5 抽屉规范修复：标题区 `shrink-0` + 不透明底 + `z-10`，内容区 `relative z-0`（自成层叠上下文），表头 `z-20`；验证：e2e 断言表头 `theadTop ≥ 标题区底边`、表头顶边贴滚动容器顶边（差 < 8px）
- [x] 7.6 **B 端主体列表强制分页**：`GET /admin/activities` 改返回 `{ list, total }`（破坏性变更，同步 `packages/shared` 契约 `AdminActivityPageSchema` + `dto-drift` 断言）；验证：api 单测 28 条（含分页 skip/take）、`dto-drift` 24 条
- [x] 7.7 **恢复上架**：`POST /admin/activities/:id/restore`（仅 OFFLINE 可恢复，否则 422；恢复时清下架原因）；前端「管理操作」列对已下架活动给「恢复上架」按钮（**左对齐**，与表头对齐）；验证：api 单测 3 条 + e2e
- [x] 7.8 端口修正：`AI_SERVICE_PORT` 8000 → 8765、代码默认值 8000 → 8765（`app.config.ts` / `ai-service.client.ts` / `backfill-embeddings.mjs`）、`scripts/dev/README.md` 与 `docs/runbooks/local-dev.md` 同步；验证：`pnpm --filter @citybuddy/api eval` 指标与改动前逐项相同
- [x] 7.9 规范沉淀：`harness/conventions/frontend-ui-conventions.md` 追加「表格表头强制吸顶」「抽屉规范」「切数据要视口归位」三节（**未新建文件**）
- [x] 7.10 清理测试脏数据：`apps/api/scripts/clean-test-data.mjs`（删 `冒烟` / `e2e` / `官方冷启验证` 标记的活动及其报名）；挂 `pnpm --filter @citybuddy/api clean:data`；验证：清理后活动表 19 条全是真实业务数据
- [x] 7.11 登录页表单校验改造：关掉原生 `required` 气泡（`noValidate`）→ 接入 `b-end-form-validation.md` 规范（onBlur 格式校验 / 提交拦截 + 聚焦第一个错误字段 / 红字绝对定位 `FieldError` / 红框 `border-rose-500`）；**手机号正则抽成唯一一份**（`@/lib/phone`，守卫 `check-b-end-form-validation.mjs` 不允许 admin 源码出现第二份）；验证：`login-validation.test.ts` 13 条 + e2e 2 条 + 探针实测（红字 `position: absolute`、聚焦 `admin-account`、边框 `rgb(244,63,94)`、无原生气泡）
- [x] 7.12 e2e **全局预热**（`tests/e2e/global-setup.ts` + playwright `globalSetup`）：`next dev` 按需编译，首访某路由要 3–5s（并发更久），e2e 撞上就表现为随机超时（登录等不到跳转、server action 20s+ → 弹窗关不掉）—— **不是产品 bug**，但会让回归结果不可信；预热后再跑
- [x] 7.13 切 Tab / 翻页的**视口归位**改成确定性实现：`router.push(..., { scroll: false })` **关掉 Next 的自动归顶**，归位完全由我们自己做（此前 Next 的归顶与我们的归位抢同一个滚动位置，谁后执行谁赢 —— 实测表格顶边停在 257）；Tab 改用 `button` + `router.push`（`Link` 做不到 `scroll: false`）
