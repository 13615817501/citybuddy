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
>
> ⚠️ **执行期的两处偏离（已写回 proposal.md / design.md）**：
> ① **评测没有重跑** —— 2026-12-19 的产物**已随 0012 合进 main 并被 git 跟踪**
> （28 条 query、干净库），本轮**不重跑、不覆盖**；
> ② **密钥状态变了** —— 2026-12-19 记的「两个模型密钥均 401」**已过期**
> （2026-12-21 复测两个 `/models` 都返回 200），
> 但**仍不重跑**（理由：口径诚实 > 数字新鲜，见 proposal Impact）。

## 1. `plan-status` 改造与机械守卫（design D6）

> **排第一**：它不依赖任何其他组，且是 roadmap 明确挂着「归 0009b」的欠账 ——
> 早修早让 `pnpm plan` 说真话，后面的自测要用它核对状态。

- [x] 1.1 重写 `scripts/plan-status.mjs` 的表格解析：**扫描全文所有以 `| # | 模块 |`
      开头的表**，逐表按**该表自己的表头列名**取值（不再硬编码「第一个表」、
      不再要求「≥7 格」、不再按下标取列）。
      **验证**：`node scripts/plan-status.mjs` 的输出里**同时出现**①②③ 表与后置表里的模块
      （旧脚本只列得出 ① 表的 11 行）；③ 表的「覆盖」列按它自己的列名读出来。
      **实测**：改后输出 **23 行**（① 11 + ② 9 + ③ 2 + 后置 1），合并 main 后复验仍为 23 行。

- [x] 1.2 输出渲染按表分组（①②③ 与后置各成一段），并**保留每张表自己的列**；
      同时修掉现有输出的一个**标签错位**：脚本把「涉及设计稿」列印成了「依赖」、
      「人日」列印成了「排期」—— 按 roadmap 的真实表头纠正。
      **验证**：输出里「设计稿」列显示的确实是 C01/C04 这类设计稿编号，
      「人日」列显示的是 1.7 / 2.0 这类人日。

- [x] 1.3 新增 `scripts/check-plan-status.mjs`（机械守卫），断言三件事：
      ① roadmap 里的**每个模块**都出现在状态输出里，且模块行数对得上；
      ② 输出的模块 id 集合与 roadmap 完全一致（不许凭空多出）；
      ③ 存在「tasks 全勾选但未归档」的 change 时，输出**不得**出现「全部模块已归档」。
      **验证（已实测的回归）**：造一个「任务全勾选但目录未归档」的假 change + 破坏 ③ 表表头 ⇒ 守卫**当场红**（退出码 1）并逐条指出漏掉的 4 个模块；
      删掉假 change、恢复 roadmap 后守卫绿。
      ⚠️ **守卫刻意不 import 被测解析器的切表逻辑**（判据不同源）——
      用同一份解析器算期望值的话，「解析器瞎了守卫也跟着瞎」，永远绿。

- [x] 1.4 根 `package.json` 加 `plan:check` 脚本，并把守卫接进**根 `pnpm lint`**
      （与 `scripts/check-dev-scripts.mjs` 同级 —— 那是「少起一个服务没有任何报错」的同类问题）。
      **验证**：`pnpm lint` 退出码 0，输出里出现
      「✓ `pnpm plan` 核对通过（23 个模块行）」。

- [x] 1.5 更新 `docs/plan/roadmap.md` 的「跨模块的待办（别漏）」表：
      把「`pnpm plan` 读不到 ③ 表」那条标记为**已修**（写清修法与日期），
      并把 ③ 表的 0009b 行状态更新为「进行中 → 已实现」。
      **验证**：`grep -n "pnpm plan" docs/plan/roadmap.md` 命中已修说明。

## 2. ADR ×4（design D2 / D5）

> **选题按 Owner 拍板**：从 5 个候选里取 4 条，**Docker 一键启动不成篇**
> （它是交付基建的使用方式，不是技术取舍 → 写进 README「怎么跑起来」）。

- [x] 2.1 写 `docs/adr/0002-hybrid-retrieval-shape.md`
      （**混合检索的形状**：结构过滤是候选集约束而非第三路打分 + 用 RRF 不用加权求和）。
      MUST 含：背景 / 决策 / 至少一个被否决的备选方案 / 后果（含代价）；
      MUST 引**实测数字**：rank-then-filter 的 Recall@10 = 0.608、纯结构 = 0.920、
      结构通道单独 MRR = 0.453（出处：`apps/api/src/modules/discovery/retrieval/retrieval.service.ts`
      顶部注释 + 0003 归档件 `design.md` D1/D2）+ 2026-12-19 五路实测。
      **验证**：文中每个引用位置都能打开核对；数字与代码注释**逐字一致**。

- [x] 2.2 写 `docs/adr/0003-degraded-contract-and-hallucination-boundary.md`
      （**降级契约与幻觉防护的边界**：守卫不放松，宁可降级也不展示含虚假数字的理由；
      `degraded` / `match_logs.engine` 不得假生成）。
      MUST 引 `docs/eval/report.md` §4.2 的逐条归因表：
      **被守卫挡掉的数字里「真·编造」= 0 条**（两次采样），
      压倒性多数来自候选自己的 `scheduled_at`（月份 33 条、开始时刻 19 / 11 条）
      ⇒ **该改的是 prompt，不是守卫**。MUST 写明「放松守卫 = 拆掉 PRD 红线」这条否决理由。
      **验证**：归因表里的数字与 `docs/eval/report.md` 原文**逐字一致**。

- [x] 2.3 写 `docs/adr/0004-contract-single-source-and-codegen.md`
      （**契约的唯一来源与防漂移**：跨端字段只在 `packages/shared` 定义 +
      DTO 与 Zod 双写 + `dto-drift` 测试机械守 + `pnpm codegen` 生成客户端类型）。
      MUST 解释「**为什么双写而不是单一来源**」：
      NestJS 的 DTO 需要 class-validator（运行时校验）、Zod 需要 `z.infer`（编译期类型），
      运行时职责不同，**单一来源会牺牲其中一边**；双写 + 漂移测试是代价最小的折中。
      MUST 引：`packages/shared/src/contracts/`（10 个契约文件）、
      `apps/api/test/dto-drift.spec.ts`、`pnpm codegen` 生成 api-client。
      **验证**：文中提到的三个位置都能打开核对；双写的**两边职责**在文中说清。

- [x] 2.3b 写 `docs/adr/0005-dual-field-encryption-and-concurrent-upsert.md`
      （**敏感字段的双字段存储与并发建号**：AES-256-GCM 密文 + HMAC-SHA256 摘要各司其职
      —— 唯一索引只能挂在**确定性**那一列；HKDF 按数据域派生互不连坐；
      建号走 `upsert`（`ON CONFLICT`）而非「先查后写」）。
      MUST 引：`apps/api/src/common/crypto/phone-crypto.ts` 的实现注释、
      `apps/api/prisma/schema.prisma` 里「密文列刻意不加唯一约束」那条、
      `apps/api/src/modules/auth/auth.service.ts` 的 `upsert`。
      **验证**：三个位置都能打开核对；「为什么不用 bcrypt / 裸 SHA-256 / 密文挂唯一索引」写进备选方案。

- [x] 2.4 两处索引同步：`docs/adr/README.md` 的「现有」表补 4 条；
      `docs/architecture/decisions.md` 的速查表补 4 条
      （**ADR 0001 自己要求的两处索引** —— 漏一处就等于没按它执行）。
      **验证**：`grep -c "000[2345]" docs/adr/README.md docs/architecture/decisions.md`
      各 ≥3；两处的链接指向**真实存在的文件**。

## 3. 评测当前基线（design D3 / D4）

> ⚠️ **本轮没有重跑评测**（理由见文首「执行期的两处偏离」）：
> 规则口径用**已跟踪**的 2026-12-19 产物，AI 口径用**引用 2026-11-15 存档**。
> 任务清单相应改写为「**核对 + 如实标注**」，不是「跑一遍」。

- [x] 3.1 核对**已跟踪**的规则版基线 `evals/results/2026-12-19-baseline-keyword.json`
      （随 0012 合进 main）：**28 条 query**（25 上海 + 3 杭州）、
      **R@10 = 0.8286 / MRR = 0.6319**、noMatch 误召回 3、saturated 21。
      **不重跑、不覆盖**（它正是干净库产物）。
      **验证**：`git ls-files evals/results/2026-12-19-baseline-keyword.json` 有输出；
      报告里的数字与文件内字段**逐字一致**。

- [x] 3.2 核对**已跟踪**的五路策略实测 `evals/results/2026-12-19-retrieval.json`
      （`intentMode: "rules"`、28 条）：structured / sparse / dense /
      hybrid-structured-sparse / hybrid-all 的 Recall、MRR、NDCG、误召回。
      **验证**：报告表格逐行与文件内 `results` 字段一致。

- [x] 3.3 写 `docs/eval/baseline-2026-12.md`（**当前基线**，面向读者）：
      每个数字给**三件套**（口径说明 + 复现命令 + 原始产物文件路径）；
      **本轮实测**与**引用 2026-11-15 存档**的数字**分表列出**、用列名区分；
      末尾写一句「**这些数字能证明什么、不能证明什么**」（本文件 §6 列了 5 条「不能证明」）。
      **验证**：报告里每个数字都有对应的命令与文件路径，且**文件确实存在**。

- [x] 3.4 AI 相关口径写「**本轮未重跑，引用 2026-11-15 存档**」+ 存档日期 + **真实原因**
      （不是「密钥 401」—— 2026-12-21 复测两个 `/models` 都返回 200，
      不重跑的理由是「重跑要清库重灌，会让同一份产物出现两种口径」）；
      并标注 **25 条 vs 28 条 query、不可直接横比**。
      **验证**：`grep -n "2026-11-15" docs/eval/baseline-2026-12.md` 命中且带日期与原因。

- [x] 3.5 `docs/eval/report.md`（2026-11-15 存档件）**正文一个字不改**，
      只在**顶部加一行**指向当前基线的链接。
      **验证**：`git diff docs/eval/report.md` 只增那一行；
      存档件里的原始数字（如「不限速时守卫拦截率 0%」）**全部保留**。

## 4. demo 脚本与截图（design D7）

- [x] 4.1 写 `docs/portfolio/demo-tour.mjs`（Playwright 驱动真实应用）：
      覆盖 B 端（看板 → 调试台 → 用户纠偏 → 活动审核）与
      C 端（登录 → 广场 → AI 找局 → 个人中心）+ 375px 窄屏，
      每步**截图并落到 `docs/portfolio/screenshots/`**。
      MUST 可**单独重跑**（幂等：固定开发码 ⇒ 同一个账号；截图覆盖写）。
      **验证**：`node docs/portfolio/demo-tour.mjs` 退出码 0，
      `docs/portfolio/screenshots/` 里产出 **9 张**截图。
      ⚠️ **提交路径必须是 `screenshots/`** —— 原 `demo-assets/` 被
      `.git/info/exclude` 排除（本地规则），README 嵌图会全是死链。

- [x] 4.2 截图清单（实际产出 9 张）：
      C 端 `01-c-plaza` / `02-c-discovery` / `03-c-profile` / `04-c-plaza-375`；
      B 端 `05-b-dashboard` / `06-b-ai-debug` / `07-b-ai-debug-rrf` /
      `08-b-user-detail` / `09-b-activities`。
      **每张截图的画面内容与演示数据一致**（活动标题、团长昵称、信用分、统计数字对得上）。
      **验证**：逐张打开检查过；数字与 `apps/api/prisma/seed.ts` 的种子数据一致。

- [x] 4.3 演示环境：走**宿主机栈**（api 3000 / admin 3001 / app 5173 / ai 8765 全部起起来），
      手册里写明**容器栈与宿主机栈二选一**。
      ⚠️ **本轮没有重建容器镜像** —— 宿主机栈已足够产出截图；
      镜像的可运行性由 0009a 的归档验收覆盖（四个镜像构建并真跑起来过）。
      **验证**：四个入口在截图时均可达（脚本启动前自检，不可达就退出非 0）。

- [x] 4.4 ⚠️ **降级的诚实处理**：找局屏**当前走降级路径**（守卫挡下模型写的数字 +
      请求级 5s 预算耗尽），截图**照实拍**，演示手册里写清根因与修法。
      **验证**：演示手册 §2.3 有专门一节；截图里能看到降级提示；
      **不跳过这一屏、不假装成完整能力**（降级提示可见本身就是规格要求的能力）。

- [x] 4.5 写 `docs/portfolio/README.md`（演示手册）：**可照着执行**的每一步，
      含**演示账号**（`haolin.lin@citybuddy.internal` / `CityBuddy#Enterprise`）、
      每步的**预期结果**（看到什么、数据是多少）、注意事项
      （AI 需预热、第一次匹配容易撞 5s 请求级预算）、以及
      「这个演示**没有**做到的事」一节（线上未部署 / 小程序未构建 / 种子数据）。
      **验证**：照着文档从头走一遍能走完（自己当读者走了一次）。

## 5. README 重写（design D1 / D8）

> 排在后面：它要引用 ADR（组 2）、评测数字（组 3）、demo 素材（组 4）——
> **引用不存在的产物会写出死链**。

- [x] 5.1 重写 `README.md` 的**开篇**（前 300 字内回答）：产品是什么、
      面向谁、**解决什么问题**、**完整闭环**（表达需求 → AI 匹配 → 看局 → 报名 →
      线下见面 → 评价 → 信用分回流 → 更好的匹配）。
      **验证**：开篇**不出现** harness / spec / workflow 等工程结构术语作为第一句。

- [x] 5.2 补「架构」一节：一张简化图（指向 `docs/architecture/system-context.md` 的完整版）+
      一张「一次找局发生了什么」的时序图 + 四层职责一句话。
      **验证**：图里的服务名与 `docker-compose.yml` 的 service 名一致。

- [x] 5.3 补「关键取舍」一节：四条 ADR **各一句话**（结论 + 为什么）+ 链接。
      **验证**：四条链接都能打开；每句话与 ADR 的「决策」段一致。

- [x] 5.4 补「效果如何」一节：**当前基线的关键数字**（带日期）+ 口径一行 + 指向
      `docs/eval/baseline-2026-12.md`。
      **验证**：README 里的数字与基线报告**逐字一致**（R@10 0.8286 / MRR 0.6319 /
      五路 0.9000 / 0.7571 / 0.8604 / 误召回 0）。

- [x] 5.5 补「演示」一节：入口 + 截图（C 端 2 张 + B 端 3 张，README 里**不放**全部 9 张）。
      **验证**：图片路径能打开（`docs/portfolio/screenshots/` 已跟踪）。

- [x] 5.6 **降位而非删除**：原有的「三层理念」「产品要点」「技术栈」「快速开始」
      「目录速览」「工作流」「命令」全部保留，**重排顺序**（工程方法论降为独立一节）。
      ⚠️ **不删有用的东西** —— harness/spec/workflow 三层是本项目的真实差异点。
      **验证**：逐条比对旧 README 的段落，**确认无一段被删**（`git diff` 人工过了一遍）。

- [x] 5.7 README 里每个功能描述都能在 `openspec/specs/`（14 份）或 `packages/shared`
      找到对应条目；**写不出来的功能不写**。
      **验证**：抽查 5 条功能描述，逐条给出对应的 spec 条目或契约文件。

## 6. 收尾验证与文档同步

- [x] 6.1 `pnpm lint`（含新守卫 `check-plan-status.mjs`）· `pnpm typecheck` ·
      `pnpm test` 全绿；`node scripts/spec-validate.mjs` 通过；
      `npx openspec validate --all --strict` 全过。
      **验证**：贴真实输出与退出码（**不许只写「通过」**）。

- [x] 6.2 `docs/plan/roadmap.md` ③ 表的 0009b 行更新为「已实现、待归档」，
      「总计」按**状态**更新（①②③ 全部已归档，剩后置 1.0）；
      「跨模块的待办」表里本轮处理的条目状态更新。
      ⚠️ **人日不按实际重算** —— 本轮没有逐项记录实际耗时，**没有数据就不编**。
      **验证**：`node scripts/plan-status.mjs` 输出与 roadmap 表格一致（23 个模块行）。

- [x] 6.3 本轮踩到的坑**当场**记入 `docs/notes/pitfalls.md`（本轮 6 条：
      `pnpm plan` 漏读一张表 / 写死的日期让看板全是 0 / `.git/info/exclude` 让嵌图死链 /
      旧记录里的「密钥 401」已过期 / C 端降级的两个真实原因 / Playwright 打 uni-app 与 Next.js 的三个坑）。
      **验证**：新增段落含「现象 / 根因 / 如何修复 / 教训」四段式（与该文件既有条目同构）。

- [x] 6.4 **归档前自测**（`harness/conventions/pre-archive-qa.md`）：
      按 spec 的 5 条 Requirement 逐条走查，报告写进 `qa-report.md`，
      **P0 必须为空**。
      **验证**：报告里每条 Requirement 都有对应的走查结论与证据。

## Workflow follow-up

- `/opsx:archive 0009b-portfolio-docs` —— 归档并把
  `portfolio-documentation` 的 5 条 Requirement 并入主 specs（**主 specs 14 → 15 份**）。
- 归档**必须等用户明确发话**（见 `docs/handoff/` 的会话交接约定）。
