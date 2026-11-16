# 0006c-rating-and-credit 收尾交接（2026-11-16）

> **写法约定**（与 [`harness/conventions/session-handoff.md`](../../harness/conventions/session-handoff.md) 一致）：
> 正文 **800–1200 字**（中文 + 英文词计），**上限 1500**；超了先删「易错点」与「环境坑」，
> **「别改回去」永远保留**。验证结果压成一行。已写进 `design.md` / `pitfalls.md` 的内容只写「见 xxx」，不重抄。

**状态**：**已实现、已归档、已合并进 `main` 并推送**（`main` @ `f04616a`，squash 合并）；
本地 feature 分支已删，远程 `origin/feat/0006c-rating-and-credit` **保留作开发留痕**
（含合并前的 8 个细粒度提交）。归档目录：
`openspec/changes/archive/2026-11-16-0006c-rating-and-credit/`（含 `qa-report.md`）。
**下一步第一件事**：开分支 `feat/0008a-c-auth-and-discovery` → 读 `docs/plan/roadmap.md`
模块总表第 8 行（C 端入口与 AI 找局；`0006b` 团长联系方式排在 W4）。

## 1. 执行顺序

1. ~~开分支 `feat/0006c-rating-and-credit` → 读 roadmap 第 7 行~~ —— **已完成**
2. ~~`/opsx:propose` 出四件产物（proposal / 两份 delta / design / tasks）~~ —— **已完成**
3. ~~实现：契约 → 迁移 → 评价采集 → 算分 → 展示 → 排序闭环 → codegen → 冒烟~~ —— **已完成**
4. ~~归档 → `openspec validate --all && /opsx:archive 0006c-rating-and-credit`~~ —— **已完成**
5. ~~合并进 `main` 并推送（squash）~~ —— **已完成**（`main` @ `f04616a`）

## 2. 6 条别改回去（踩过的 / 预防性的，标清）

1. **别把人工纠偏写进 `users.credit_score`**（**踩过**：旧实现就是这么干的）：
   那一列是**自动算分**的位置，人工纠偏写进去就把它覆盖了 ——
   「过期后回归自动计算」从此**不可能实现**（没有第二个值可回归）。
   现在人工调整落 `credit_adjustments`（带 `expires_at`），
   有效信用分 = 有效期内的人工 ?? 自动算分，**过期靠读取时判定**。
2. **别把「报名数」写成报名记录条数**（预防，未踩但易踩）：
   公式里的报名项是**已确认到场的次数**。写成报名条数，
   「报名 10 次却从不参加」的人反而加分 —— 与主规格「履约率低则分低」**直接矛盾**。
   护栏：单测里钉着「10 次全未到场 → 35」。
3. **别用「没评价 = 没到场」凑履约率**（预防）：
   那样会把**团长的偷懒**记在**参加者**头上（团长一个局都不评 → 那局全员被扣分）。
   现在的口径：履约率分母**只算有明确结论的报名**（到场 + 明确未到场），
   没有结论就不进分母 —— 不冤枉人，也不奖励。
4. **别把「过期即失效」只写在 SQL 的 `where` 里**（**踩过**）：
   单测 mock 掉那层查询后，测的就不是生产里在跑的逻辑（保护的是 mock）。
   规则要在**代码里再判一遍**（撤销 / 过期各判一次）——
   顺带：撤销标记用**真值判断**（`if (revokedAt)`），别用 `!== null`
   （`undefined` 会被当成「已撤销」）。
5. **别直接跑 `prisma migrate dev`**（**踩过**，差点丢数据）：
   本地库的**迁移历史是空的**（当初用 `db push` 建的），
   `migrate dev` 一上来就要 **reset 整个 schema**（会删掉 14 个用户 / 39 个活动）。
   先 `prisma migrate resolve --applied <迁移>` 把已有迁移 baseline 掉，再跑。
6. **别把「活动已结束」写成「活动已开始」**（预防）：
   评价窗口按**结束时刻 `ends_at`** 判定（`now >= endsAt`，**恰好相等也算**），
   与 `deriveActivityStatus()` 的 completed 判定**同一套口径** ——
   否则「进行中」的局不能评价，与界面上显示的状态自相矛盾。

> 这一节是交接单唯一不可替代的部分。每条必须带“为什么”，否则下一个会话会手痒去改。

## 3. 易错点（只留最容易踩的 3–5 条）

- **履约率在今天之前根本没有输入源**：`EnrollmentStatus.ATTENDED` 全仓库**无人写入**
  （0006a 的报名只写 `PENDING`），所以「读报名状态算履约率」这条路是死的 ——
  履约率的输入源只能是**团长的到场判断**。详见 `design.md` D2。
- **均分是 `null` 还是 `0`**：`null` 是「暂无评价」，`0` 是真实存在的均分（全是 1 星）。
  展示层两个位置都用 `null`（「暂无评价」）；详见 `design.md` D7。
- **`activity.ts` 与 `trust-safety.ts` 两份 delta**：T1 那一半改的是**运营接口的入参语义**
  （增量 → 绝对值 + 有效期），不是新接口；B 端页面归 `0007`。
- **检索排序结构没动**：信用分**本来就是** `0003` 的重排信号，
  本次只把数据源换成「有效信用分」；详见 `design.md` D6。

## 4. 环境 / 启动坑（只留会阻塞的）

- ⚠️ **库里现在有冒烟造的脏数据**：`冒烟已结束的局`、`冒烟还没结束的局`、
  `冒烟已开始的局`、`冒烟只剩一个名额的局` 等 —— 它们是评价/报名链路冒烟**直接写库**造的
  （发局接口拒掉开始时间在过去的活动，只能写库），**调试时正好当现成的用例**；
  **但演示前必须清掉**，否则广场里会出现「冒烟XX局」。
  信用分、评价记录、变动历史这三样**冒烟自己会还原**，活动不删。
- 改了 `apps/api` 的代码要 **build + 重启**：停 API → `pnpm --filter @citybuddy/api build`
  → 在 **`apps/api` 目录下** `node dist/apps/api/src/main.js`。
- **`prisma generate` 前要先停掉正在跑的 API**：Prisma Client 的 query engine DLL 被进程占着，
  `generate` 会报 `EPERM`（rename 失败）。
- 冒烟需要库里有种子活动，否则「召回到活动」会红 → `pnpm db:seed` + 向量回填。
- 详细见 `docs/notes/pitfalls.md`（顶部有“已推翻”标记，先读再排查）。

## 5. 外部依赖（缺了会阻塞演示）

- `OPENAI_API_KEY`（MiniMax 中转）：AI 帮写与合规判定要调模型，**上游有速率限制**。
- `PHONE_ENCRYPTION_KEY`：紧急联系人与手机号的加密密钥（沿用 0004b）。

## 6. 参考索引（不重抄，只指路）

- 方案与取舍：`design.md`（D1 数据模型 · D2 履约率输入源 · **D3 信用分公式 + 样例表** ·
  D4 有效信用分 · D5 资格判定 · D6 排序闭环 · D7 展示口径 · D8 顺延预案）
- 坑与误诊：`docs/notes/pitfalls.md`（本次新增 2 条：迁移历史为空会 reset 库 / 规则只写在 SQL 里单测测不到）
- 任务清单：`tasks.md`（第 1–11 组全部勾完；第 8 组「变动历史」**没有顺延**，一并做掉了）
- 归档前自测：`openspec/changes/archive/2026-11-16-0006c-rating-and-credit/qa-report.md`
  （34 条 Scenario 全覆盖 + 6 条 Action Item，全 P2/P3）
