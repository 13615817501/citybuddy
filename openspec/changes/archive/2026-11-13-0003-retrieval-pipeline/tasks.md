# Tasks：检索管线（0003-retrieval-pipeline）

> **模块**：AI 找局纵切面 —— 意图提取 → embedding → 三路召回 → RRF 融合 → 带理由的结果
> **能力域**：`activity-discovery`
> **依赖**：`0002-mvp-scope-convergence`（规格已收敛）
> **排期**：W1 后半（D3–D7）
> **产出**：一个能从自然语言返回「带匹配理由的活动列表」的端点 + 一张三路对比表
>
> 本文件的 proposal / specs / design 在开工时用 `/opsx:propose` 生成（结构参照 `0002`）。

## 2026-11-12 范围变更

| 变更                                      | 原因                                                           | 去向                                                     |
| ----------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------- |
| 3.x 向量通道（3.1–3.3）                   | 被 `EMBEDDING_API_KEY` 卡住，留在原地会一直挡着归档            | 拆出 `0016-embedding-and-dense`（后置，有密钥才做）      |
| **并入 3'. 行政区划编码化**（原 `0003b`） | 改变可观察行为（结构过滤维度、理由内容、降级排序），必须落规格 | 并入本 change，取消 `skip_specs`，补 spec delta          |
| 7.3 评测集补到 50 条                      | 25 条已足够支撑方法论；再翻倍不产生新功能，纯消耗              | **有意缩减**（非遗漏），真正有价值的是 7.5 bad case 归因 |

> **「距离」在本 change 内降级为「区域粒度」**：PRD 原要求展示「距你 1.5km」，
> 现改为只展示区域、不出现公里数。理由与取舍见 `design.md` D6，
> P1 升级路径（User.location + 空间索引 + 授权降级 + 老用户补录）写进了 spec delta。

## 进度说明（2026-11-08 核对）

实现与本文件最初的设想**有一处重要偏离**，先说清楚，免得照着勾选产生误解：

> **三路召回 + RRF 落在 `apps/api`（NestJS），不在 `apps/ai-service`（Python）。**
>
> 理由：检索要直接查 pgvector 与活动表，走 Python 服务等于把数据库访问权交给第二个服务，
> 违背 `AGENTS.md` 的「业务规则归 `apps/api`」边界。
> **但这带来一个后果：AI 服务目前只做「意图提取 + 理由生成」，不做召回。**
> 因此本文件的 2.x / 3.x 任务需要重述，4.x 的落点也变了。
>
> **更关键的是：`retrieval.service.ts` 之前只被评测脚本使用，`/discovery` 端点还没接上它** ——
> 端点走的仍是「`activityRepository.findForFallback` 取候选 → 转发 AI 服务打分」的旧路径。
> **这一条已在 `fe21a44` 修掉**：端点现在走三路召回 + RRF。
> 但紧接着踩到了第二个坑 —— **API ↔ AI 服务的契约错配**（字段名、理由的数组/map、时间语义），
> 症状是「预算与时段被静默丢弃、理由全空」；已在 `apps/api/src/modules/discovery/ai-contract.ts`
> 用显式解析层修掉，缺字段直接抛错（详见 `docs/notes/pitfalls.md` 2026-11-08 两条）。

勾选状态按**实际验证过**的来，没验证的一律留空。

## 1. 评测集（先做最小可用版 —— 它定义「什么算好」）

> **只先写 10 条**，用来定方向与评分口径。
> 补到 50 条放在第 7 组 —— 链路跑通后才知道哪些 case 才是真难点，
> 那时候补的才是「有价值的难例」，而不是预先想象的 50 条相似 query。

- [x] 1.0 [P0] **扩充种子活动到 15–20 条**，作为评测的候选集 —— 现在种子里只有 2 个活动，
      无法覆盖「不同类别 / 区域 / 价格档位」的召回对比
      —— 要求：覆盖 4 个以上类别、3 个以上区域、3 档价格、含 1 条已满员与 1 条已结束（验证过滤生效）、
      1 条官方活动（验证冷启动优先）
      —— 验证：`pnpm db:seed` 后 `activities` 表条数在 15–20，类别与区域分布可见
      —— **实际：19 条，7 个类别、5 个区域、4 档价格；018 已满员、019 已结束、001 官方。
      日期锚定「最近的周六 + 固定偏移」以保证星期几稳定，评测才可复现**
- [x] 1.1 [P0] 写**前 10 条**评测 query：覆盖不同类别（运动/探店/户外）、不同时间（周末/晚上）、有/无预算 —— 验证：`evals/queries.json` 中 10 条，每条含 `query` / `expectedActivityIds`（引用 1.0 扩充后的活动 ID）/ `notes`
      —— **实际：25 条（version 2），前 10 条符合要求，另 15 条是跑通后按暴露出的真难点补的**
- [x] 1.2 [P0] 定评分标准：Recall@10 / MRR / NDCG@10 各自的计算方式与合格线 —— 验证：写入评测集 README，评审可照此复算
      —— **实际：`evals/README.md`，含公式表、分类合格线、术语对照表**
- [x] 1.3 [P0] 10 条里必须包含：无解、信息不足、多约束冲突 各 ≥1 条 —— 验证：三类难例各 ≥1 条
      —— **实际：无解 q10/q22/q24；信息不足 q15（模糊量词）；多约束冲突 q21（四约束叠加）+ q24（AND 无解）**

## 2. 意图提取（LLM 结构化输出）

> **落点调整**：意图提取仍在 `apps/ai-service`（这是 LLM 的活，不该塞进 NestJS），
> 但产出的 `Intent` 结构要与 `apps/api` 的 `retrieval/intent.ts` 对齐 ——
> 后者是**规则版基线**（评测器用），前者是**LLM 版**（线上用），两者输出结构必须一致，
> 否则评测跑的是规则版、线上跑的是 LLM 版，对比表就失去意义。

- [x] 2.1 [P0] 定义意图结构：`{ category, district, date, budgetCents, vibe }`，用 tool use 约束输出 —— 验证：模型返回能被 schema 校验，非法输出报错而非静默接受
      —— **实际：与 `retrieval/intent.ts` 的 `Intent` 逐字段对齐（`categories` + `categoryMode`/`district`/`budgetCents`/`earliestHour`/`latestHour`）。
      结构定义在 AI 服务的 `app/schemas/intent.py`（Pydantic）+ `apps/api/src/modules/discovery/ai-contract.ts`（显式解析层）；
      非法输出（如小时越界 25）→ `InvalidIntentOutput` → 降级到规则版，不静默接受。
      `Intent.dateFrom/dateTo` 两侧都没有生产者，属未落地字段，暂不进契约**
- [x] 2.2 [P0] 写 `find-activity.md` prompt（版本化，含意图提取说明与 few-shot） —— 验证：prompt 文件头带 `id/version/updated`
      —— **实际：按「召回在 API 侧、LLM 只做意图+理由」拆成两个版本化 prompt ——
      `extract-intent.md`（v2，意图提取）与 `generate-reason.md`（v1，理由生成）；
      旧的 `find-activity.md`（AI 自己三路打分）已删除**
- [x] 2.3 [P0] 单测：预算/时间/地点/氛围被正确提取 —— 验证：`pytest` 通过，覆盖 ≥6 个提取场景
      —— **实际：`tests/test_intent.py` 覆盖 17 个场景（预算硬上限/中文数字/模糊量词/AND/OR 语义/晚上→18 点/白天→17 点/
      相对日期不转区间/白名单丢弃/非法结构降级/小时越界降级），`uv run pytest` 39 passed**

## 3. 向量通道（语义）

> **当前 dense 通道 Recall@10 = 0.120，因为 `activities.embedding` 全为空 —— 这一组是 dense 通道能不能用的前提。**
>
> **本组已移出本 change**：embedding 被**密钥**卡住，留在原地会一直挡着归档。
> 已拆为独立 change `0016-embedding-and-dense`（后置，有 `EMBEDDING_API_KEY` 才做）。
> PRD 本就允许「embedding 不可用时降级为纯结构化检索」，所以本 change 可以带着空的 dense 通道归档。
> 移出的三条：3.1 接入 embedding、3.2 内容 embedding 管线、3.3 embedding 失败不影响发布。

## 3'. 行政区划编码化（原 `0003b-district-codes`，并入本 change）

> 背景与取舍见 `design.md` D6；规格见 `specs/activity-discovery/spec.md`。
> **加列不删列**：中文名列保留（展示与理由文案用），新增编码列（结构过滤与排序用）。

- [x] 3'.1 [P0] 行政区划字典（编码 ↔ 名称双向可查，GB/T 2260）
      —— 验证：字典能查到上海 16 个区；「临港」映射到 `310115`（浦东新片区是功能区，不是行政区）
      —— **实际：字典放在 `apps/api/src/common/geo/districts.ts`，不是 `packages/shared`** ——
      `@citybuddy/shared` 是只发源码的包（`main: ./src/index.ts`），而 `apps/api` 是 CommonJS
      且 Nest 依赖 `emitDecoratorMetadata`（不能用 tsx 跑）→ 运行时 `require()` 一个 `.ts` 会炸。
      API 侧**不能**在运行时 import 它的值。等 `0009a` 让 shared 产出 JS 后再移过去（见 design.md D6）
- [x] 3'.2 [P0] `Activity` 加 `city_code` / `district_code` 可空列 + 迁移；种子数据 7 个区回填编码
      —— 验证：`pnpm db:migrate` 后 `activities.city_code` 非空；`prisma migrate diff` 输出 empty
      —— **实际：迁移 `20261112140000_add_district_codes` 已应用；19 条活动全部回填（city_code 19/19、
      district_code 19/19）；`prisma migrate diff` 三处检查（status / schema 漂移 / 迁移历史漂移）全部 empty**
- [x] 3'.3 [P0] 结构过滤改为**城市必选、区域可选**：意图里的中文区域名经字典转编码后参与过滤；
      用户常住城市缺失时回落为建号时写入的默认城市
      —— 验证：单测覆盖「只识别到城市 → 只按 city 过滤」「识别到区 → city + district」
      「非法区域值 → 丢弃并告警」
      —— **实际：过滤比的是编码；城市必选（缺省兜底到 `DEFAULT_CITY_CODE`），
      区域可选（不在字典内 → 丢弃该区约束 + 记一条告警）。
      单测覆盖「中文名不同但编码相同仍命中」「城市编码不同被排除」「没带城市时兜底默认城市」**
- [x] 3'.4 [P0] 理由文案与信息流展示用**中文名**（传 AI 服务的候选 `district` 是名称），编码只用于过滤与排序
      —— 验证：AI 理由里出现「浦东」而不是「310115」；**不出现任何公里数**
      —— **实际：理由候选的 `district` 仍是中文名（未传 `distance_m` → AI 侧数值核对会拒掉任何公里数）；
      冒烟断言「结果都落在该区域内」通过（2 条，`districtCode=310115`）**
- [x] 3'.5 [P0] `packages/shared` 契约加 `cityCode` / `districtCode`（保留 `city` / `district` 中文名），跑 `pnpm codegen`
      —— 验证：`git diff --exit-code openapi.json packages/api-client/src/generated` 输出为空
      —— **实际：`pnpm codegen` 之前**根本跑不起来**（脚本用 tsx 起 Nest → esbuild 不支持
      `emitDecoratorMetadata` → DI 失效；且输出路径写到了仓库外面）。
      已改为「先 `nest build` 再用 node 跑编译产物」，路径改为向上找 `pnpm-workspace.yaml`。
      现在重跑 `pnpm codegen` 无漂移 ✓**
- [x] 3'.6 [P0] 取消 `skip_specs`，补本 change 的 spec delta（MODIFIED×3 + ADDED×1）
      —— 验证：`openspec validate 0003-retrieval-pipeline --type change` 通过
      —— **实际：已补（`specs/activity-discovery/spec.md`），含 P1 精确距离升级路径的四步承诺**
- [x] 3'.7 [P0] 单测：区域粒度下理由不出现公里数 —— 验证：模型写「距你1.5km」被数值核对拒绝并回退规则文案
      —— **实际：AI 服务侧的数值核对（`_allowed_numbers`）本来就在拦；
      API 侧新增单测覆盖「区域过滤按编码」「中文名不同但编码相同仍命中」「城市必选」**

## 4. 三路召回与融合（dense / sparse / structured）

> 三路定义与取舍见 `design.md` D1。**热度与信用分不是召回通道**，
> 它们在 RRF 融合之后做加权（重排），见 4.5。
>
> **落点**：`apps/api/src/modules/discovery/retrieval/`（见开头的偏离说明）。

- [x] 4.1 [P0] **dense 语义通道**：pgvector 余弦相似度取 top 50 —— 验证：单测断言返回集合与相似度排序
      —— **单测暴露出一个真 bug：SQL 少了 `ORDER BY`。**
      通道把「数据库碰巧返回的顺序」当成排名写进 `rank`，于是 dense 名次是**偶然的**
      （评测里 dense 的 MRR 只有 0.247，一度被写成「dense 排序弱」的结论）。
      已补 `ORDER BY embedding <=> $q` + 应用层再排一次（n ≤ topK×4，成本可忽略），
      让「排名按相似度」成为通道**自带的语义保证**。
      **补上之后 dense 的 MRR 0.247 → 0.731、NDCG 0.299 → 0.732，召回一点没变（0.880）**
      —— 说明之前的「排序弱」是测量链路的问题，不是向量能力的问题
      （详见 `docs/notes/pitfalls.md` 与 `docs/notes/bad-cases-0003.md` 案例 1）
- [x] 4.2 [P0] **sparse 字面通道：实现 BM25（零依赖，~40 行）**
      语料 = 活动标题 + 描述 + 标签的切词结果；`IDF(q) = ln((N-n(q)+0.5)/(n(q)+0.5)+1)`，
      `score = Σ IDF(q)·(f(q,D)·(k1+1)) / (f(q,D)+k1·(1-b+b·|D|/avgdl))`，k1=1.5、b=0.75
      —— 验证：单测断言「含精确关键词的结果排在前面」「无关词不贡献分数」
      —— **已实现（`retrieval/bm25.ts`，中文按字符二元组切词），评测实测 sparse Recall@10 = 0.608。
      单测已有**（`test/bm25.spec.ts` 12 条：切词、精确关键词优先、无关词不贡献分数、词频饱和…）**
- [x] 4.3 [P0] **structured 结构通道**：SQL 精确过滤（类别/区域/时间/预算）取 top 50
      —— 验证：单测断言预算与时间过滤生效，且**过滤后为空时返回空集而非全量**
      —— **已实现，语义为 AND，评测实测 Recall@10 = 0.920。单测已有**
      （`test/retrieval.service.spec.ts` 的「RetrievalService —— 结构过滤」12 条：
      预算/时段/区域编码/城市必选/类别 AND-OR/过滤后为空返回空集）
- [x] 4.4 [P0] RRF 融合：`score = Σ 1/(k + rank_i)`，k=60 —— 验证：单测断言融合排序符合手算结果
      —— **已实现，单测已有**（`test/retrieval.service.spec.ts`「RRF 融合」3 条：
      手算结果、两路都命中排前面、没有向量时稠密为空）。
      评测实测（基线 4）：hybrid-all Recall@10 = 0.888 / MRR = 0.730 / NDCG@10 = 0.840
- [x] 4.5 [P0] **热度/信用加权（融合后的重排，不是独立召回通道）**
      同分时按 报名人数 desc → 局长信用分 desc
      —— 验证：单测断言高信用分局长的活动在同分时排在前面
      —— **已实现**（`retrieval.service.ts` 的 `rrfFuse`，同分时用报名人数与信用分决胜）。
      RRF 的同分很常见（「稀疏第 3」与「稠密第 3」都是 1/63），不处理的话先后取决于数组插入顺序 ——
      也就是「偶然」。
      **实测指标不变**（关掉重排跑一次，三个指标完全一致）：它的价值是**可复现**，不是**更准**。
      别把它当优化手段 —— 详见 `evals/README.md`「基线 4」结论 3
- [x] 4.6 [P0] **冷启动排序**（规格见 `0001-cold-start-fallback`，归档后并入主规格 `activity-discovery`）：
      候选数少于阈值时进入冷启动排序 —— 官方活动优先，其次按局长信用分降序；候选充足时保持原打分排序不变；
      阈值写进配置（`DISCOVERY_COLD_START_THRESHOLD`，默认 5）
      —— 验证：单测覆盖「候选 3 个走冷启动排序」「候选 8 个保持原排序」「阈值可配」
      —— **已实现**：阈值走配置（`app.config.ts` 的 `DISCOVERY_COLD_START_THRESHOLD`，默认 5），
      `discovery.service.ts` 从 `ConfigService` 读，**不再有硬编码常量**（常量只剩配置读不到时的兜底）。
      单测三条全过（`test/discovery.service.spec.ts`）：
      「候选 3 个走冷启动排序」「候选 8 个保持原排序」「阈值配成 3 时 4 个候选不冷启动」
- [x] 4.7 [P0] **（评测新发现）结构通道内部排序 + 无解闸门**
      评测暴露两个问题：1. structured 通道 MRR 只有 0.453 —— 命中顺序就是插入顺序，没有任何排序信号。
      RRF 只看排名，所以结构通道给谁的高名次纯属偶然，会污染融合结果。2. hybrid 的无解误召回 43/3 **高于** structured 的 40/3 —— RRF 融合本身没有「无解判定」能力，
      需要一个独立 gate：融合分低于阈值即判定无解，返回空集 + 发局引导。
      —— 验证：改造后 hybrid 的无解误召回 ≤ structured，且 structured 的 MRR 明显上升
      —— **两条都做了**：
      ① **无解闸门**：结构过滤**没有区分度**时（意图为空、或只有城市这类不过滤任何东西的维度），
      dense 的命中不算合法结果，且不启用兜底层 → hybrid 的无解误召回 **43/3 → 0/3**；
      ② **结构通道内部排序**：热度（报名人数 desc）→ 信用分 desc → 时间 asc 兜底，
      structured 的 MRR **0.494 → 0.573**、NDCG 0.606 → 0.652（召回不变 0.920）。
      另外结构通道**不再作为打分通道进 RRF**（它只做候选集约束），「污染 RRF」从结构上消除。
      **曾试过用「时间升序」排序**（对齐降级路径的产品承诺），MRR 只有 0.494 —— 不如热度；
      「按时间与区域排序」这条承诺由降级路径（`findForFallback`）兑现

## 5. 理由生成与幻觉防护

- [x] 5.1 [P0] 理由生成：LLM 基于候选生成人类可读理由 —— 验证：理由含具体信息（类别/时间/地点/距离/费用）
      —— **实际：候选来源已接 4.x 的融合结果（`discovery.service.ts` 传 `topCandidates`），
      理由含类别/时间/地点/费用。距离暂缺 —— 用户位置在本模块没有数据源（`distance_m` 恒为 null），
      等 0004 账号有位置后再补**
- [x] 5.2 [P0] 候选 ID 白名单：模型返回候选外的 activityId 直接丢弃 —— 验证：单测覆盖「返回 ghost id 被丢弃」
      —— **已实现并有单测（`test_discards_unknown_candidate_from_model`），API 侧也有一层**
- [x] 5.3 [P0] 事实校验：理由中的数值必须能在候选数据中找到，否则回退规则文案 —— 验证：单测覆盖「编造价格被替换」
      —— **实际：`reason.py` 的 `_check_reason` 做数值核对（费用/距离/报名人数/信用分/标题标签里的数字），
      对不上就回退规则文案；单测覆盖「编造价格」「编造报名人数」**
- [x] 5.4 [P0] 单测：理由不得泄露用户未提供的信息（如未提及预算却出现价格） —— 验证：单测通过
      —— **实际：`test_reason.py` 覆盖价格泄露与距离泄露两条**

## 6. 降级与可观测

- [x] 6.1 [P0] 一级降级：embedding 不可用 → 只走结构与标签两路 —— 验证：单测覆盖，响应标 `degraded=true`
      —— **已实现**：`embedQuery()` 拿不到向量时 `degraded = true`，
      稠密通道拿不到查询向量只能空转，链路继续走稀疏 + 结构。
      端到端标记此前确实漏了（`retrieve()` 支持 `channels` 切换，但响应没接 `degraded`），
      现已补上并有单测（`test/discovery.service.spec.ts`）：
      「embedding 不可用时标记 degraded=true，且稠密通道拿不到向量」
      「embedding 与 LLM 都正常时不标记降级」
- [x] 6.2 [P0] 二级降级：AI 整体不可用 → 纯 SQL 条件筛选 —— 验证：单测覆盖，5s 超时内返回
      —— **已实现（`discovery.service.ts` catch 分支 → `findForFallback`），有单测**
- [x] 6.3 [P0] 记录匹配日志：查询词、意图、三路原始排名与分数、融合结果、降级标记、耗时 —— 验证：日志表可查出任一匹配的完整链路
      —— **实际：`MatchLog` 写 query / intent / recalls(`{channels, fused}`) / engine / degraded / latencyMs；
      `channels` 是三路各自的 `{id, rank, score}` 命中（不是 AI 返回的分数字段），`fused` 是 RRF 融合结果**
- [x] 6.4 [P0] 限流：单用户单位时间上限，超限直接走结构通道 —— 验证：单测覆盖
      —— **已实现**（`apps/api/src/modules/discovery/rate-limit.service.ts`）：
      滑动窗口计数（超限的请求不计入窗口），上限与窗口走配置
      （`DISCOVERY_RATE_LIMIT_MAX` 默认 10、`DISCOVERY_RATE_LIMIT_WINDOW_MS` 默认 60000）。
      **限流闸放在链路最前面** —— 它是成本闸，超限后**一次 AI 都不调**：
      意图走规则版 + 只走结构通道 + 理由走规则文案 + `degraded=true`。
      **白名单**：运营号（`operator` / `admin`）与**非生产环境**（`NODE_ENV !== production`）豁免 ——
      否则本地演示与 B 端调试台每换一个种子活动就要等窗口滚动；豁免也记日志（「为什么没被限流」要能查）。
      单测 9 条（`test/rate-limit.service.spec.ts` + `test/discovery.service.spec.ts`）：
      未超限不拦、超限拦、**按用户分别计数**、窗口过期恢复、超限不继续计数、三类白名单。
      规格同步：主规格「限制 AI 匹配接口的调用频率」已在本 change 的 spec delta 里
      **MODIFIED 重述**并补「豁免限流」Scenario —— 之前本 change 声明不写增量，属遗留缺口，现已补上

## 7. 端到端、评测集定稿与对比表

- [x] 7.1 [P0] `POST /api/v1/discovery` 打通（NestJS → AI 服务 HTTP） —— 验证：真实请求返回带理由的活动列表
      —— **实际：全链路通了。`pnpm --filter @citybuddy/api smoke` 九项断言全绿
      （登录 → 找局 → 意图 → 理由 → 未登录被拒 401）。
      修掉的四件事：① 显式契约层 `ai-contract.ts`（缺字段抛错，意图改用「一天中的小时」，理由按数组解析）；
      ② 构建产物路径修正（`nest start` / `pnpm start` / Dockerfile 之前全是坏的）；
      ③ 补 `JwtStrategy`（之前**没注册任何 passport 策略**，鉴权接口必然 500）；
      ④ Prisma schema 漂移修正（`users.openid` 实际是 NOT NULL，短信登录建号直接失败）。
      实测：query「周末滨江羽毛球，50元以内，新手友好」→ 6 条结果、6 条理由、`intent.budgetCents=5000`**
- [x] 7.6 [P0]（新增）**跨边界契约测试 + 冒烟脚本**：`apps/api/scripts/smoke-discovery.mjs`
      —— 真登录 → 真打 HTTP → 断言关键约束没被丢掉（不是只看 200）
      —— **已建，并已写进 `docs/plan/roadmap.md` 的模块固定收尾项（每个模块都要跑）**
- [x] 7.2 [P0] 用前 10 条跑通评测脚本，确认「什么算好」的口径站得住 —— 验证：10 条都能算出指标，评分标准无需临时调整
      —— **已跑通，25 条全部可算指标**
- [x] 7.3 [P0] **依据跑通过程中暴露的问题**，把评测集补到 50 条（补的是真实的难例，不是预先想象的） —— 验证：50 条齐备且每条都能对应到实际遇到的问题
      —— **有意不做（标注为「有意缩减」，非遗漏）**：25 条已足以支撑方法论与对比表的结论；
      评测集再翻倍不产生新功能、不产生新的可讲点，却是纯消耗。
      真正有价值的是 7.5 的 bad case 归因（能讲的东西）。若后续评测暴露了新的系统性偏差，再按需补。
      **决策已落定并写进本 change 的「2026-11-12 范围变更」表** —— 这条勾的是「决策已做」，不是「50 条已凑齐」
- [x] 7.4 [P0] 跑完整评测，产出**三路对比表**（纯 SQL / 纯向量 / 混合 RRF）× Recall@10 / MRR / NDCG@10 / P95 延迟 —— 验证：表有真实数字，结论有数据支撑
      —— **已产出（见 `evals/README.md`）。P95 延迟尚未采集**
- [x] 7.5 [P1] Bad case 归因 ≥5 例，按「现象 → 可能原因 → 归属通道 → 下一步验证动作」记录 —— 验证：写入 `docs/notes/`，每例有归属判断
      —— **已写入 `docs/notes/bad-cases-0003.md`，共 7 例**：
      ① dense 的「排序弱」是 SQL 缺 `ORDER BY`（**测量/实现缺陷**，MRR 0.247 → 0.731）；
      ② dense 的 0.120 是评测器没给 query 向量化（**测的是空通道**）；
      ③ hybrid 无解误召回 43/3 高于 structured（**融合层没有无解判定能力**）；
      ④ structured 命中顺序 = 插入顺序（**无排序信号**，MRR 0.494 → 0.573）；
      ⑤ q10/q22 结构过滤在无解 query 上退化成恒等变换（**过滤无区分度**）；
      ⑥ q24 的 AND 语义无解（**语义澄清，不是缺陷**）；
      ⑦ 纯向量单独用 54/3 误召回（**语义相似度对「无解」不敏感**）。
      另把①单独写进 `docs/notes/pitfalls.md`（踩坑记录：「指标异常先怀疑测量链路」）

## 8. 接口文档收尾（每个模块固定项）

- [x] 8.1 [P0] `DiscoveryDto` 每个字段补 `@ApiProperty({ description: '中文说明' })`，controller 补 `@ApiOperation` / `@ApiResponse` —— 验证：启动后端后打开 `http://localhost:3000/api/docs`，`/discovery` 的每个字段都有中文说明
      —— **DTO 与 controller 均已补齐**
- [x] 8.2 [P0] 跑 `pnpm codegen` 导出 `openapi.json` 并重新生成 `packages/api-client` —— 验证：`git diff --exit-code openapi.json packages/api-client/src/generated` 输出为空
      —— **实际：`pnpm codegen` 之前根本跑不起来**（脚本用 tsx 起 Nest → DI 失效；输出路径写到仓库外），
      已修。现在重跑无漂移 ✓，`openapi.json` 是**真实产物**（替换掉手写种子，+792/-89），
      `packages/api-client` 的生成器也不再「找不到 Activity schema 就静默跳过」（那是假成功）
      —— **遗留：响应体在 Swagger 里仍没有 schema**（只有 5 个请求 DTO），
      见 roadmap 缺口台账第 ⑦ 条 —— 要给响应体加 DTO 才能让 `Activity` 进 OpenAPI

## 完成定义

- [x] `pnpm --filter @citybuddy/api test` 与 `uv run pytest` 全绿
      —— **实际：API 106 passed（8 suites，含新增的 `discovery.service.spec.ts` 8 条、
      `rate-limit.service.spec.ts` 9 条、`retrieval.service.spec.ts` 新增 8 条）；
      AI 服务 43 passed（含新增的 `test_llm.py` 3 条）**
      —— **顺带修掉一个真 bug**：AI 服务的 `LLMClient` 在上游**明确拒绝**（401/403/400）时
      原样抛出异常，绕过了 `except (UpstreamError, ...)` 的降级路径 → 端点 500 而不是降级。
      现在这类错误转成 `UpstreamFatalError`（不可重试，但仍被 `UpstreamError` 捕获 → 降级）。
      **这不是环境问题**：当时 `ANTHROPIC_API_KEY` 被拒，意图端点直接 500 ——
      「AI 不可用就降级」恰恰在最该生效的时刻失效了
- [x] `openspec validate 0003-retrieval-pipeline --type change` 通过
      —— **实际：已通过（spec delta：MODIFIED×4 + ADDED×1 —— 新增的 MODIFIED 是「限制 AI 匹配接口的调用频率」，
      补上了「豁免限流」Scenario 与可配置窗口，见 6.4）**
- [x] 三路对比表已产出，**口径与位置明确**
      —— **实际：对比表在 [`evals/README.md`](../../../evals/README.md)**（基线 1–4 四张表，
      含评分公式、合格线、术语对照表），原始数字在 `evals/results/*.json`（历史保留，可对比）。
      **不另建 `docs/eval/` 目录** —— 两处维护同一张表必然会漂移；
      作品集里的评测报告（`0009b-portfolio-docs`）会**引用** `evals/README.md`，不复制粘贴一份
- [x] 降级路径两条都有单测覆盖
      —— **实际：一级降级（embedding 不可用 → `degraded=true`、稠密通道缺席）与
      二级降级（AI 整体不可用 → 纯 SQL 条件筛选）均有单测**；
      另有第三条降级路径（限流超限 → 条件筛选 + `degraded=true`）也有单测
- [x] Swagger 注解完整且 `pnpm codegen` 无漂移（8.2）
      —— **实际：请求 DTO 的每个字段都有中文说明，`@ApiOperation` / `@ApiResponse` 已补，`pnpm codegen` 重跑无漂移 ✓**
      —— **显式说明遗留**：**响应体在 Swagger 里仍没有 schema**（只有 5 个请求 DTO）。
      那是 roadmap 缺口台账第 ⑦ 条，归属 **`0004a`**（给 `Activity` 等响应体加 DTO），
      本期**不做** —— 补响应体 DTO 会牵动 `packages/shared` 契约与 api-client 重新生成，
      属于跨模块改动，不应由本 change 顺手带过
- [x] 归档前更新 `docs/plan/roadmap.md` 状态

## QA 复检（2026-11-13 归档后补做）

> **背景**：归档之后按「归档前 QA 自测」的硬性要求回头做了一轮带证据的深测
> （对照主规格逐条 Scenario 核对 + 真实请求 + 真实超时实验）。
> 规格增量与主规格**没有变化** —— 下面两条是**实现向已归档的规格靠拢**，不是改规格。

### P0-1：请求级 AI 预算缺失 → 上游挂死时响应 15 秒（规格上限 5 秒）

- **规格依据**：主规格「AI 响应超时 → 系统在 5 秒后返回降级结果，而不是一直等待」；
  PRD「匹配接口目标 3 秒内；超时（>5s）或不可用时必须降级」。
- **实测（修复前）**：起一个永不响应的 AI 服务桩，真实打一次 `/discovery` →
  **耗时 15103ms**（`MatchLog.latencyMs=15069`）。
- **根因**：5 秒是**每次调用**各自的超时，而一次匹配要调三次 AI
  （意图提取 → 向量化 → 理由生成）→ 3 × 5s = 15s。
- **修复**：改成**请求级预算**（`AI_BUDGET_MS = 5000`）——
  预算在请求开始时算好，三次调用共享；预算耗尽后**不再发起新调用**，直接走规则兜底 + `degraded=true`。
- **实测（修复后）**：同样的桩 → **耗时 5106ms**（预算 5s + 本地处理 ~0.1s）✅
- **回归测试**：`test/discovery.service.spec.ts`「请求级 AI 预算（QA 复检）」
  —— 用可控时钟模拟「第一次调用耗光预算」，断言只调了 1 次 AI、且 `degraded=true`、理由仍由规则文案兜底。

### P0-2：「描述过于宽泛」返回空列表（规格要求返回若干候选）

- **规格依据**：主规格「描述过于宽泛 → 系统仍返回若干候选活动，不因信息不足而报错」。
- **实测（修复前）**：真实打 `/discovery`，query「想找人玩」→ **items=0**，
  摘要「暂时没有满足条件的活动，要不要自己发起一个？」—— 但用户**什么都没说**，不该被当成「无解」。
- **根因**：规则版意图提取对「想找人玩」和「想找人教我游泳」给出**完全一样**的空意图；
  而无解闸门（结构过滤无区分度 → dense 不算命中、不启用兜底层）让两者都返回空。
- **修复**：新增 `retrieval/vagueness.ts` 的 `isVagueQuery()` ——
  **把通用搭配词从 query 里去掉之后，还剩什么**：
  - 「想找人玩」→ 去掉「想找人」「玩」→ 空 → **宽泛** → 启用兜底层，返回候选
  - 「想找人教我游泳」→ 去掉「想找人」「我」→ 「教游泳」→ **具体** → 仍走无解闸门，返回空 + 引导
  - 「想找人一起滑雪」「想找个地方，既能吃饭又能玩桌游」→ 具体 → 仍为空 ✅
- **实测（修复后）**：「想找人玩」→ **items=10**（各条都有理由）；「想找人教我游泳」→ 仍 items=0 ✅
- **回归测试**：`test/retrieval.service.spec.ts`「宽泛 query」3 条 +
  对 25 条评测集逐条跑过判定，**误伤无解用例 0 例**，评测指标**一个数都没变**
  （structured 0.920/0.573、sparse 0.608/0.527、dense 0.880/0.731、hybrid-all 0.888/0.730）。

### P1：补上三条缺失的测试覆盖

- 「记录匹配日志」—— 之前 `matchLog.create` 只被 mock，从没断言过内容。
  现断言：query / userId / intent / recalls.channels / recalls.fused / degraded / latencyMs 七个字段。
- 「理由白名单清空」—— 之前只测了「候选外的 id 被丢弃」，没测「**全被丢弃**」。
  现补：模型全给候选外 id → 规则文案补上（不留空理由）+ 标 `degraded=true`。
- 「请求级预算」—— 见上。

### 顺带修的一处（P2）

`generateReasons` 在白名单过滤后可能**一个理由都不剩**，原来的实现会让结果里出现空理由
（规格「每个结果都要有理由」）。现在缺的理由用规则文案补齐并记一条告警。

### QA 复检后的完整验证结果

| 项                                 | 结果                                              |
| ---------------------------------- | ------------------------------------------------- |
| API 单测                           | **112 passed**（8 suites；比复检前 +6 条）        |
| AI 服务单测                        | **43 passed**                                     |
| `pnpm typecheck`                   | 全绿                                              |
| `pnpm lint`                        | 全绿                                              |
| `openspec validate --all`          | 6 specs + 1 change 全过                           |
| 冒烟（真登录 → 真打 `/discovery`） | **12 项全绿**                                     |
| 超时实验（AI 桩挂死）              | 15103ms → **5106ms**（规格上限 5 秒）             |
| 宽泛 query 实验                    | items 0 → **10**；无解 query 仍为 0               |
| 限流端到端                         | 第 11 次请求被限流 → 条件筛选 + `degraded=true`   |
| 评测指标                           | 与基线 4 **完全一致**（宽泛规则没有影响任何用例） |
