# Tasks

> 分组顺序按 [`design.md`](design.md) 的依赖关系，不是 config.yaml 的字面顺序。
> **本轮无 Prisma schema 变更、无接口契约变更** ⇒ 无「生成迁移」任务。
> 按 `config-docs-sync` 约定，**文档同步就地放在各组内**（同一提交完成）。
>
> ⚠️ **两条硬纪律贯穿全轮**：
> ① **数字必须是真的** —— 评测报告里每个数字要么本轮实测、要么标注「引用存档 + 日期」，
> **不许拿旧数字冒充新数字**（design D4）。
> ② **不写代码支持不了的承诺** —— README 里每个功能描述都要能在
> `openspec/specs/` 或 `packages/shared` 里找到对应条目（design Risks 第 1 条）。

## 1. `plan-status` 改造与机械守卫（design D6）

> **排第一**：它不依赖任何其他组，且是 roadmap 明确挂着「归 0009b」的欠账 ——
> 早修早让 `pnpm plan` 说真话，后面的自测要用它核对状态。

- [ ] 1.1 重写 `scripts/plan-status.mjs` 的表格解析：**扫描全文所有以 `| # | 模块 |`
      开头的表**，逐表按**该表自己的表头列名**取值（不再硬编码「第一个表」、
      不再要求「≥7 格」、不再按下标取列）。
      **验证**：`node scripts/plan-status.mjs` 的输出里**同时出现**①②③ 表与后置表里的模块
      （当前脚本只列得出 ① 表的 11 行）；③ 表的「覆盖」列按它自己的列名读出来。

- [ ] 1.2 输出渲染按表分组（①②③ 与后置各成一段），并**保留每张表自己的列**；
      同时修掉现有输出的一个**标签错位**：脚本把「涉及设计稿」列印成了「依赖」、
      「人日」列印成了「排期」—— 按 roadmap 的真实表头纠正。
      **验证**：输出里「设计稿」列显示的确实是 C01/C04 这类设计稿编号，
      「人日」列显示的是 1.7 / 2.0 这类人日（当前是反的）。

- [ ] 1.3 新增 `scripts/check-plan-status.mjs`（机械守卫），断言三件事：
      ① roadmap 里的**模块表数量** == 状态命令列出的**模块组数**；
      ② 每个模块表里的**每一行**都出现在输出里（按 change id 比对）；
      ③ 存在「tasks 全勾选但未归档」的 change 时，输出**不得**出现「全部模块已归档」。
      **验证（已实测的回归）**：造一个「任务全勾选但目录未归档」的假 change，
      守卫**当场红**、退出码非 0；删掉假 change 后守卫绿。

- [ ] 1.4 根 `package.json` 加 `plan:check` 脚本，并把守卫接进**根 `pnpm lint`**
      （与 `scripts/check-dev-scripts.mjs` 同级 —— 那是「少起一个服务没有任何报错」的同类问题）。
      **验证**：`pnpm lint` 退出码 0；临时把守卫改坏，`pnpm lint` **当场红**。

- [ ] 1.5 更新 `docs/plan/roadmap.md` 的「跨模块的待办（别漏）」表：
      把「`pnpm plan` 读不到 ③ 表」那条标记为**已修**（写清修法与日期），
      并把 ③ 表的 0009b 行状态更新为「进行中」。
      **验证**：`grep -n "pnpm plan" docs/plan/roadmap.md` 命中已修说明。

## 2. ADR ×3（design D2 / D5）

- [ ] 2.1 写 `docs/adr/0002-hybrid-retrieval-shape.md`
      （**混合检索的形状**：结构过滤是候选集约束而非第三路打分 + 用 RRF 不用加权求和）。
      MUST 含：背景 / 决策 / 至少一个被否决的备选方案 / 后果（含代价）；
      MUST 引**实测数字**：rank-then-filter 的 Recall@10 = 0.608、纯结构 = 0.920、
      结构通道单独 MRR = 0.453（出处：`apps/api/src/modules/discovery/retrieval/retrieval.service.ts`
      顶部注释 + 0003 归档件 `design.md` D1/D2）。
      **验证**：文中每个引用位置都能打开核对；数字与代码注释**逐字一致**。

- [ ] 2.2 写 `docs/adr/0003-hallucination-guard-boundary.md`
      （**幻觉防护的边界**：守卫不放松，宁可降级也不展示含虚假数字的理由）。
      MUST 引 `docs/eval/report.md` §4.2 的逐条归因表：
      **被守卫挡掉的数字里「真·编造」= 0 条**（两次采样），
      压倒性多数来自候选自己的 `scheduled_at`（月份 33 条、开始时刻 19 / 11 条）
      ⇒ **该改的是 prompt，不是守卫**。MUST 写明「放松守卫 = 拆掉 PRD 红线」这条否决理由。
      **验证**：归因表里的数字与 `docs/eval/report.md` 原文**逐字一致**。

- [ ] 2.3 写 `docs/adr/0004-contract-single-source.md`
      （**契约的唯一来源与防漂移**：跨端字段只在 `packages/shared` 定义 +
      DTO 与 Zod 双写 + `dto-drift` 测试机械守）。
      MUST 解释「**为什么双写而不是单一来源**」：
      NestJS 的 DTO 需要 class-validator（运行时校验）、Zod 需要 `z.infer`（编译期类型），
      运行时职责不同，**单一来源会牺牲其中一边**；双写 + 漂移测试是代价最小的折中。
      MUST 引：`packages/shared/src/contracts/`（10 个契约文件）、
      `apps/api/test/dto-drift.spec.ts`、`pnpm codegen` 生成 api-client。
      **验证**：文中提到的三个位置都能打开核对；双写的**两边职责**在文中说清。

- [ ] 2.4 两处索引同步：`docs/adr/README.md` 的「现有」表补 3 条；
      `docs/architecture/decisions.md` 的速查表补 3 条
      （**ADR 0001 自己要求的两处索引** —— 漏一处就等于没按它执行）。
      **验证**：`grep -c "000[234]" docs/adr/README.md docs/architecture/decisions.md`
      各 ≥3；两处的链接指向**真实存在的文件**。

## 3. 评测当前基线（design D3 / D4）

> ⚠️ **顺序**：先跑**不依赖 AI** 的规则版基线（一定有结果），
> 再看 AI 口径能不能跑 —— 密钥不可用就走 D4 的「如实标注」路线，**不阻塞**本组。

- [ ] 3.1 跑 `pnpm --filter @citybuddy/api eval:baseline` 产出**本轮**规则版基线
      （**已实测可跑**，产出 `evals/results/2026-12-19-baseline-keyword.json`；
      2026-11-15 存档为 R@10=0.808 / MRR=0.5877，本轮为 R@10=0.80 / MRR=0.5585）。
      **验证**：结果文件存在且 `total=25`；`evals/results/` 里多出 `2026-12-19-*.json`。
      ⚠️ **数字差异要能解释**（种子数据时间锚点顺延 ⇒ 种子活动集合不同）
      —— 在报告里写清，**不许含糊带过**。

- [ ] 3.2 跑 AI 相关口径：`pnpm --filter @citybuddy/api eval -- --intent=llm --save`
      与 `pnpm --filter @citybuddy/api eval:degraded`。
      **前置**：`.env` 里的 `OPENAI_API_KEY` 与 `EMBEDDING_API_KEY` 可用
      —— ⚠️ **本机实测两个均返回 401**（2026-12-19），若补上密钥则重跑，
      否则按 3.4 的降级路线。
      **验证**：结果文件产出且 `intent` 来源为 `llm`（**混合样本不算数**，
      出现规则降级时脚本会告警）。

- [ ] 3.3 写 `docs/eval/baseline-2026-12.md`（**当前基线**，面向读者）：
      每个数字给**三件套**（口径说明 + 复现命令 + 原始产物文件路径）；
      **本轮实测**与**引用 2026-11-15 存档**的数字**分表列出**、用列名区分；
      末尾写一句「**这些数字能证明什么、不能证明什么**」。
      **验证**：报告里每个数字都有对应的命令与文件路径，且**文件确实存在**。

- [ ] 3.4 （密钥不可用时的路线）报告里 AI 相关口径写
      「**本轮未重跑，引用 2026-11-15 存档**」+ 存档日期 + 失效原因（401）；
      **不拿旧数字冒充新数字**。
      **验证**：`grep -n "2026-11-15" docs/eval/baseline-2026-12.md` 命中且带日期与原因。

- [ ] 3.5 `docs/eval/report.md`（2026-11-15 存档件）**一个字不改**，
      只在**顶部加一行**指向当前基线的链接。
      **验证**：`git diff docs/eval/report.md` 只增那一行（或以 diff 形式可见）；
      存档件里的原始数字（如「不限速时守卫拦截率 0%」）**全部保留**。

## 4. demo 脚本与截图（design D7）

- [ ] 4.1 写 `docs/portfolio/demo-tour.mjs`（Playwright 驱动真实应用）：
      覆盖 C 端主链路（找局 → 看局 → 报名 → 评价 → 信用分）与 B 端主链路
      （看板 → 调试台 → 用户纠偏），每步**截图并落到 `docs/portfolio/demo-assets/`**。
      MUST 可**单独重跑**（幂等）。
      **验证**：`node docs/portfolio/demo-tour.mjs` 退出码 0，
      `docs/portfolio/demo-assets/` 里新增 7 张左右截图（见 4.2 的清单）。

- [ ] 4.2 截图清单至少覆盖：C 端找局 / 活动详情 / 报名成功 / 个人中心（信用分），
      B 端数据看板 / AI 调试台 / 用户管理。**每张截图的画面内容必须与演示数据一致**
      （活动标题、用户昵称、统计数字对得上）。
      **验证**：逐张打开检查，画面里的数字与 `apps/api/prisma/seed.ts` 的种子数据一致
      （**不是**设计稿、不是编的数字）。

- [ ] 4.3 演示环境起来：四个演示镜像本轮**已重建完成**（`docker compose --profile full build`
      退出码 0），跑容器栈或宿主机栈均需在文档里写明**二选一**。
      **验证**：`docker images | grep citybuddy` 命中 4 个镜像；
      起栈后四个入口（5173 / 3001 / 3000 / 8765）均可达。

- [ ] 4.4 ⚠️ **AI 不可用时的诚实处理**：若模型密钥仍不可用，
      找局屏走**降级路径**并**照实截图**，在演示文档里标明该屏走的是降级
      （**不跳过这一屏、不假装成完整能力** —— 降级提示可见本身就是规格要求的能力）。
      **验证**：演示文档里该屏有明确标注；截图里能看到降级提示。

- [ ] 4.5 写 `docs/portfolio/README.md`（演示手册）：**可照着执行**的每一步，
      含**演示账号**（`haolin.lin@citybuddy.internal` / `CityBuddy#Enterprise`）、
      每步的**预期结果**（看到什么、数据是多少）、以及注意事项
      （如「AI 需预热，第一次匹配容易超时」）。
      **验证**：**照着文档从头走一遍**能走完（自己当读者走一次）。

## 5. README 重写（design D1 / D8）

> 排在后面：它要引用 ADR（组 2）、评测数字（组 3）、demo 素材（组 4）——
> **引用不存在的产物会写出死链**。

- [ ] 5.1 重写 `README.md` 的**开篇**（前 300 字内回答）：产品是什么、
      面向谁、**解决什么问题**、**完整闭环**（表达需求 → AI 匹配 → 看局 → 报名 →
      线下见面 → 评价 → 信用分回流 → 更好的匹配）。
      **验证**：开篇**不出现** harness / spec / workflow 等工程结构术语作为第一句。

- [ ] 5.2 补「架构」一节：一张简化图（指向 `docs/architecture/system-context.md` 的完整版）+ 四层职责一句话。**验证**：图里的服务名与 `docker-compose.yml` 的 service 名一致。

- [ ] 5.3 补「关键取舍」一节：三条 ADR **各一句话**（结论 + 为什么）+ 链接。
      **验证**：三条链接都能打开；每句话与 ADR 的「决策」段一致。

- [ ] 5.4 补「效果如何」一节：**当前基线的关键数字** + 口径一行 + 指向
      `docs/eval/baseline-2026-12.md`。⚠️ 数字**必须带日期**（防过期漂移）。
      **验证**：README 里的数字与基线报告**逐字一致**。

- [ ] 5.5 补「演示」一节：入口 + 截图两三张（挑最能说明问题的）。
      **验证**：图片路径能打开；README 里**不放**全部 7 张。

- [ ] 5.6 **降位而非删除**：原有的「三层理念」「产品要点」「技术栈」「快速开始」
      「目录速览」「工作流」「命令」全部保留，**重排顺序**（工程方法论降为独立一节）。
      ⚠️ **不删有用的东西** —— harness/spec/workflow 三层是本项目的真实差异点。
      **验证**：逐条比对旧 README 的段落，**确认无一段被删**（可用 `git diff` 人工过一遍）。

- [ ] 5.7 README 里每个功能描述都能在 `openspec/specs/`（14 份）或 `packages/shared`
      找到对应条目；**写不出来的功能不写**。
      **验证**：抽查 5 条功能描述，逐条给出对应的 spec 条目或契约文件。

## 6. 收尾验证与文档同步

- [ ] 6.1 `pnpm lint`（含新守卫 `check-plan-status.mjs`）· `pnpm typecheck` ·
      `pnpm test` 全绿；`node scripts/spec-validate.mjs` 通过；
      `npx openspec validate --all --strict` 全过。
      **验证**：贴真实输出与退出码（**不许只写「通过」**）。

- [ ] 6.2 `docs/plan/roadmap.md` ③ 表的 0009b 行更新为「已实现」，
      「总计」人日按实际重算；「跨模块的待办」表里本轮处理的条目状态更新。
      **验证**：`node scripts/plan-status.mjs` 输出与 roadmap 表格一致。

- [ ] 6.3 本轮踩到的坑**当场**记入 `docs/notes/pitfalls.md`
      （本轮已知：模型密钥 401 的症状与排查；`pnpm plan` 的表结构耦合；
      演示环境起栈的注意事项）。
      **验证**：新增段落含「症状 / 根因 / 修法」三段式（与该文件既有条目同构）。

- [ ] 6.4 **归档前自测**（`harness/conventions/pre-archive-qa.md`）：
      按 spec 的 5 条 Requirement 逐条走查，报告写进 `qa-report.md`，
      **P0 必须为空**。
      **验证**：报告里每条 Requirement 都有对应的走查结论与证据。

## Workflow follow-up

- `/opsx:archive 0009b-portfolio-docs` —— 归档并把
  `portfolio-documentation` 的 5 条 Requirement 并入主 specs（**主 specs 14 → 15 份**）。
- 归档**必须等用户明确发话**（见 `docs/handoff/` 的会话交接约定）。
