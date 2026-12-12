# Design

## Context

现有链路（`0003` 交付，本轮**一行不改语义**）：

```
自然语言 → [限流闸] → 意图提取（LLM / 规则降级）→ 向量化
        → 结构过滤约束候选集 → 稀疏 BM25 + 稠密 pgvector → RRF 融合（k=60，同分按热度 → 信用分）
        → 兜底层（通过过滤但无通道命中）→ 冷启动排序（候选 < 阈值）
        → 理由生成（LLM / 规则文案）→ 写 match_logs
```

`DiscoveryService.match()` 是唯一的事实源；`RetrievalService.retrieve()` 已经返回 `channels`（各通道命中 + 排名 + 原始分）、`fused`（RRF 分）、`filteredOut`，但**没有**：被排除的**原因**、兜底层命中、每条结果的**各路贡献分解**、同分 tie-break 标记、RRF 常数的位置（现在是 `rrfFuse` 的默认参数）。

`GET /admin/ai-debug` 只把 `match_logs` 原样吐出来（最近 20 条，`query` 做 `contains` 过滤）—— 运营看到的是 JSON，不是可解释的链路。

约束（来自 `docs/handoff/2026-12-09-0007c-收尾交接.md` §2 与 `config.yaml`）：

- `apps/api` **运行时不能 import `@citybuddy/shared` 的值**（shared 只发 `.ts` 源码）→ 只能用 `import type` + `typeof` 做编译期绑定（见 `apps/api/src/common/constants/activity-capacity.ts`）。
- B 端不引第三方 UI 库，沿用 `apps/admin/src/components/ui/` 的手搓控件；`apps/admin` 依赖 `@citybuddy/shared`，但不依赖 `packages/api-client`。
- 契约改动后跑 `pnpm codegen`；`packages/api-client/src/generated/**` 不手改。

## Goals / Non-Goals

**Goals:**

- 调试台试跑与 C 端匹配**跑同一份检索与排序代码**（同一份 `RetrievalService` / `DiscoveryService`），杜绝「调试台看到的和用户看到的不一样」。
- 试跑**零副作用**：不写 `match_logs`、不消耗 C 端限流额度、不带运营账号的用户上下文。
- 检索层的可解释信息以**新增字段**的方式暴露，既有返回（`filteredOut` / `channels` / `fused`）与 C 端、评测脚本的行为**逐字节不变**。
- 设计稿 B06 里契约没有的维度，在**契约层就不存在**（不是前端判断后隐藏）。

**Non-Goals:**

- 不改 RRF、结构过滤、兜底层、冷启动的任何判定。
- 不把信用分/热度提升为第三路打分通道。
- 不给检索层加可调参数（模型、k、超时）。
- 不在页面里触发评测。

## Decisions

### D1 试跑入口：给 `DiscoveryService` 加 `debugRun()`，不复制链路

`DiscoveryService` 新增 `debugRun(query, { limit })`，内部调用同一个私有 `match()`，通过 `options` 关掉三件事：

| 环节                         | C 端匹配                             | 调试台试跑                                |
| ---------------------------- | ------------------------------------ | ----------------------------------------- |
| 限流闸 `rateLimiter.check()` | 调                                   | **不调**                                  |
| 用户上下文 `userContext()`   | 常住城市 ?? 默认城市；偏好标签进理由 | **恒为 null**（一律默认城市，不引用偏好） |
| `logMatch()` 写 `match_logs` | 写                                   | **不写**                                  |

`debugRun` 把 `match()` 过程中已经算出来的中间量（意图来源、queryVector 是否拿到、理由来源、降级原因、耗时）一并返回。

**为什么不选其它做法：**

- ❌ 在 `AdminService` 里另写一份「意图 → 召回 → 理由」：检索与降级逻辑会被复制成第二份，漂移后症状恰恰是「调试台说通了，用户搜不到」。
- ❌ 给 C 端 `POST /discovery` 加 `debug=true` 参数：把运营能力混进 C 端契约与 C 端权限面。
- ❌ 试跑走 `useAi: false`：调试台就看不到真实链路，只能看降级路径，失去意义。

### D2 检索层用 `explain` 选项增量暴露可解释信息

`retrieve()` 新增 `options.explain?: boolean`（默认 `false`，C 端与评测脚本不传 → 行为不变）。为 `true` 时额外返回：

- `excluded: Array<{ activity; reasons: string[] }>` —— **全部**被排除的活动及原因，两类都算：基础可见性不满足（`status != OPEN` → 「不可报名」、`scheduledAt < now` → 「时间已过」、满员 → 「已满员」）与不满足意图（类别 / 区域 / 预算 / 时段 / 日期区间）。
- `fallback: ActivityRow[]` —— 通过结构过滤但没被任何通道命中、靠兜底层保留的活动。
- `rrfK: number` —— 实际使用的融合常数（把 `rrfFuse` 的默认参数提成模块级常量 `RRF_K = 60`，**取值不变**）。
- `contributions` 与 `tieBreak` 由调试台组装层从 `channels` + `fused` 推出来（见 D3），检索层不重复计算。

**实现手法（用户 2026-12-09 裁决：优先旁路，不动主干）**：**不重构** `isVisible()` / `satisfiesIntent()` 的布尔返回 —— 生产过滤主干保持原样。新增一个**旁路只读方法** `exclusionReasons(activity, intent): string[]`，把同样的判定**再写一遍**成「返回原因列表」的形式，仅在 `explain: true` 时对被排除的活动调用。

这样做的代价是同一套判定存在两份（主干布尔 + 旁路原因），可能漂移；用两条约束守住：

1. **一致性单测**：对一批构造活动，断言 `exclusionReasons(a, intent).length === 0` **恒等于** `isVisible(a) && satisfiesIntent(a, intent)`（两者在同一条用例上结论必须一致）。
2. **主干零改动**：`isVisible` / `satisfiesIntent` 的 diff 为空 → 现有检索单测与 `eval:baseline` 理论上不可能漂移；仍照跑一遍留证。

若旁路方案在实现中发现无法在不重复判定的前提下给出原因（例如下游拿不到 `intent` 的某些中间量），**才**允许退到「主干返回原因数组」的重构方案，且必须满足 tasks 2.2 的逐项对比门槛；**指标一旦抖动立刻回退并告知用户**。

**为什么不把原因塞进既有的 `filteredOut`**：那个字段只含「可见但不满足意图」的，C 端与评测脚本在读它；改它的形状会让评测口径悄悄变化。

### D3 调试台响应契约：`packages/shared/src/contracts/ai-debug.ts`

Zod schema + `z.infer`（跨端唯一事实源）。要点：

- **只包含链路里真实存在的维度**：意图（`categories` / `categoryMode` / `cityCode` / `district` / `districtCode` / `budgetCents` / `earliestHour` / `latestHour` / `source`）、召回（各通道 `channel` / `available` / `unavailableReason` / `hits[{activityId,title,rank,score}]`、`candidateCount`、`excluded[{activityId,title,reasons}]`、`fallbackIds`）、融合（每条 `activityId` / `title` / 关键展示字段 / `channelRanks` / `rrfScore` / `contributions[{channel,rank,term}]` / `tieBreak{enrolledCount,hostCreditScore,applied}` / `matchScore` / `reason` / `reasonSource`）、`degraded` / `degradeReasons` / `coldStart` / `latencyMs` / `config{rrfK,embeddingModel}`。
- 设计稿里有而链路里没有的维度（置信度、sub_category、标签映射号、绝对日期区间、坐标 / 半径 / 距离、vibes、独立信用通道、敏感词拦截率、索引类型、P99）**不写进 schema** —— 前端没有字段可渲染，也就不可能显示。
- `embeddingModel` 取自向量化响应里已有的 `model` 字段；拿不到向量时为 `null`（不写死模型名）。
- 评测快照单独一个 schema（`AiDebugEvalSnapshot`：`date` / `intentMode` / `sampleSize` / 各策略的 `avgRecall` / `avgMrr` / `avgNdcg` / `noMatchFalsePositive` / `totalFalsePositives` / `file`）。

**api 侧绑定**：`apps/api` 只 `import type { AiDebugRunResponse } from "@citybuddy/shared"`，并加编译期断言（`const _check: AiDebugRunResponse = <DTO 映射结果>`）—— 契约改了而 DTO 没跟上则编译不过。**运行时零 import**（交接单 §2.1）。

**admin 侧**：`apps/admin` 可直接 `import type`（Next 侧 workspace 源码可转译），页面按**可选字段条件渲染**，字段缺失就不渲染该区块。

### D4 端点

| 方法   | 路径                   | 用途                                                                                           |
| ------ | ---------------------- | ---------------------------------------------------------------------------------------------- |
| `POST` | `/admin/ai-debug/run`  | 试跑（body：`{ query, limit? }`，校验同 C 端 `DiscoverDto`：1–200 字符，`limit` 1–50 默认 10） |
| `GET`  | `/admin/ai-debug/eval` | 评测快照（读不到返回 `null`，不报错）                                                          |
| `GET`  | `/admin/ai-debug`      | **保留原样**（最近 20 条匹配日志），调试台「最近匹配记录」用                                   |

三个都在 `AdminController` 类级 `@Roles("operator","admin")` 之下。试跑用 `POST` 是因为 query 放 body（避免 URL 编码与访问日志里留下查询词），**不代表它有副作用** —— 它不写任何东西。

### D5 评测快照的读取规则

后端在请求时读 `<repoRoot>/evals/results/`，规则：

1. 只看文件名匹配 `*-retrieval*.json` 的（排除 `baseline-keyword` 与 `degraded*`）。
2. 取文件名日期最新的一份；**同日优先 `-llm-intent`**（线上口径）。
3. 解析失败 / 目录不存在 / 没有任何候选文件 → 返回 `null`，**前端整块不显示**（不返回 0，不抛 500）。

页面强制同时展示**评测日期、意图口径、样本量**（样本量取 `cases[strategy].length`），避免把过期快照当成现状。

**为什么不展示 `degraded*.json` 快照**：那是 2026-11-15 换模型时的理由降级率（技术债 ⑱ 已定性为 prompt 要求写具体时刻、不是模型编数字），展示一个已知过期且根因已定位的比率只会误导；它归 `0009b` 的评测报告。

### D6 前端：Server Component 页面 + 客户端交互组件 + Server Action

- `apps/admin/src/app/(console)/ai-debug/page.tsx`：服务端取评测快照与最近匹配记录（失败则传 `null`，区块不显示），渲染骨架。
- `ai-debug-console.tsx`（`"use client"`）：输入框 + 预置场景 chip + 执行按钮（loading 态防连点）+ 四个区块（意图 / 召回 / 融合表 / 降级条）。
- `actions.ts`：`runAiDebug(query)` —— 调 `apiFetch(adminPaths.aiDebugRun, { method: "POST" })`，返回 `ActionResult<AiDebugRunResponse>`；**不调 `revalidatePath`**（读操作）。
- 导出：客户端把当前响应 `JSON.stringify` 成 Blob 下载，**不需要后端端点**、不落盘。
- `adminPaths` 补 `aiDebugRun` / `aiDebugEval`；`AdminSidebar` 的 `NAV` 补「AI 意图检索调试台」（顺手删掉那段「等 0010a 落地时再加」的注释）。

### D7 降级与理由来源的表示

- `degradeReasons: Array<"intent" | "embedding" | "reason">` —— 分别对应意图降级到规则版、查询向量拿不到（稠密通道缺席）、理由回退规则文案。试跑不走限流，所以**不会有**限流降级。
- `reasonSource: "llm" | "rules" | "unknown"` —— 逐条标注理由来源：
  - `llm`：AI 服务返回，且该批理由响应**未降级**；
  - `rules`：API 侧规则模板补的（AI 不可用 / 白名单丢弃 / 模型漏给）；
  - `unknown`：AI 服务返回但**该批标记了降级** —— AI 服务的幻觉守卫可能已把其中若干条回退成规则文案，而它只给批级 `degraded`、不给逐条来源。标 `unknown` 是为了**不把规则文案呈现为 AI 解释**（2026-12-09 实现时补的第三态，见 spec delta）。
- 整体 `degraded` 沿用现有口径（任一环节降级即 true）。技术债⑧（拆一级 / 二级）**不在本轮**。

### D8 「不显示」的机械守卫

这条规则靠三处一起守，不靠自觉：

1. **契约层**：schema 里没有那些字段（见 D3）。
2. **单测**：断言调试台响应 schema 的键集合里不含设计稿独有维度（置信度 / 距离 / 坐标 / vibes / 信用通道 / 拦截率 / 索引类型 / P99）。
3. **e2e**：跑一次试跑后断言页面文本不含设计稿独有词（「置信度」「km」「HNSW」「P99」「敏感词拦截率」「模拟降级」「RRF k」输入框）。

### D9 页面区块与设计稿的对应关系

| 设计稿 B06 区块                      | 本轮       | 说明                                                                                                                       |
| ------------------------------------ | ---------- | -------------------------------------------------------------------------------------------------------------------------- |
| 顶部状态条（索引类型 / RRF k / P99） | **部分**   | 只留「融合常数 k = 60」与「向量模型名」（真实配置）；索引类型与 P99 不显示                                                 |
| Stage 0 Query 输入 + 预置 chip       | ✅         | 预置 chip 只是填入 query 文本，不带任何参数                                                                                |
| 调参面板（模型 / k / 模拟降级）      | ❌         | 全砍（改检索行为）                                                                                                         |
| Stage 1 意图卡 + 原始 JSON           | ✅         | 卡片只显示真实维度；原始 JSON 展示**后端实际返回的意图对象**                                                               |
| Stage 2 三路召回                     | **改口径** | 通道 A 稀疏 BM25、通道 B 稠密向量、结构过滤作为候选集约束（标明不参与打分）+ 被排除项及原因 + 兜底层；不画「信用加权通道」 |
| Stage 3 RRF 融合表 + 理由预览        | ✅         | 去掉距离；匹配度沿用现有归一化口径                                                                                         |
| 风控与合规校验徽标                   | ❌         | 与检索无关，且无真实数据源                                                                                                 |
| 导出诊断 JSON                        | ✅         | 客户端 Blob                                                                                                                |
| 重新回放 Trace                       | ✅         | 等价于「用同一条 query 再试跑一次」，不做 trace 存储                                                                       |
| （新增）评测快照                     | ✅         | roadmap 要求的「评测数字」                                                                                                 |
| （新增）最近匹配记录                 | ✅         | 复用既有 `GET /admin/ai-debug`                                                                                             |

## Risks / Trade-offs

- **[旁路方法与主干判定重复实现，可能漂移]** → 一致性单测（`exclusionReasons` 为空 ≡ 主干判定为通过）+ 主干零改动；`eval:baseline` 改动前后逐项对比留证；**指标一旦抖动立刻回退并告知用户**（用户 2026-12-09 裁决）。
- **[试跑每次真调 AI（意图 + 向量 + 理由三次调用），运营连点会花钱，也可能被上游 429]** → 用户 2026-12-09 裁决：**不加后端限流**（B 端后台使用频次极低）；前端除按钮防连点外，试跑期间显示全局「AI 分析中…」Loading 遮罩并**禁用整个表单区域**，避免运营以为卡死而连点。
- **[评测快照过期（仓库里最新一份是 2026-11-15）]** → 页面强制展示日期 / 口径 / 样本量；快照缺失时整块不显示；不展示 degraded 快照。
- **[部署镜像里可能没有 `evals/` 目录]** → 读取失败返回 `null`，评测区块不显示，其余功能不受影响。
- **[稠密通道依赖 embedding 密钥（`0016` 未做）]** → 调试台如实显示「稠密通道缺席 + 原因」，这正是要暴露的事实，不做兜底假数据。
- **[同分 tie-break 标记可能漏标]** → 只在最终返回的列表内检测「与相邻结果同分」；被 `topK` 截断掉的同分结果不参与检测，页面上标为「同分（列表内）」。
- **[`explain` 模式对全库逐条算原因，内存开销 O(全库)]** → 与现有 `loadCorpus()` 同量级（它本来就全量载入），仅调试台路径开启，可接受。

## Migration Plan

- **数据库**：无 schema 变更、无迁移（只读现有表 + 读 `evals/results/` 文件）。
- **契约**：`packages/shared` 纯增量；`pnpm codegen` 重新生成 `openapi.json` 与 `packages/api-client`（生成物不手改）。
- **发布顺序**：契约 → api（先合，admin 未上线时端点无人调用）→ admin。三者可同一 PR。
- **回滚**：删掉两个端点与 `/ai-debug` 页面即可；试跑不落库，无数据残留、无需清理。C 端 `/discovery` 在本轮无行为变化，回滚也不影响它。

## Open Questions

- 最近匹配记录是否需要分页 / 按时间筛选 —— 现在只有最近 20 条，运营真用起来可能不够；可在本轮之后按反馈再开。
- 评测快照是否要展示 `degraded` 口径（理由降级率）—— 取决于 `0009b` 评测报告最终怎么定口径。
