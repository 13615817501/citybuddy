# Tasks：评价与信用分（0006c-rating-and-credit）

> **分组顺序**：契约 → 数据模型 → 后端（评价 / 算分 / 展示 / 排序）→ 测试 → 端到端 → 文档。
> 每组**自带**该组要求的测试与文档。
>
> **本次没有 AI 组、没有前端组**：`0006c` 不碰 `apps/ai-service`；
> C 端页面（个人中心页、活动详情评价区）归 `0008c` / `0008b`。
>
> **口径与取舍见 [`design.md`](design.md)**：D1 数据模型 · D2 履约率输入源 ·
> D3 信用分公式 · D4 有效信用分 · D5 资格判定 · D6 排序闭环 · D7 展示口径 · D8 顺延预案。
>
> ⚠️ **时间不够就砍第 8 组**（变动历史），**砍的时候必须同时把 F4 从
> `specs/activity-feedback/spec.md` 里撤掉** —— 不带着未实现的 Requirement 归档。

## 1. 契约（`packages/shared`）

- [x] 1.1 新增 `ReviewSchema` / `Review`：
      `id` / `activityId` / `revieweeId` / `revieweeNickname` / `rating`（1–5，可空）/
      `comment`（≤200，可空）/ `attended`（boolean）/ `createdAt`；
      注释写明「短评只在给出的人与收到的人两端可见」。
      **验证**：`pnpm --filter @citybuddy/shared test` 通过，
      新增断言：缺 `rating` 但 `attended=false` 时 schema 仍校验通过。
- [x] 1.2 新增 `RatingSummarySchema` / `RatingSummary`：
      `average`（number \| null）/ `count`（number）——
      注释写明「`average` 为 `null` 表示暂无评价，前端显示「暂无评价」而不是 0」。
      **验证**：shared 单测断言字段集合恰好两项。
- [x] 1.3 新增 `UserCreditProfileSchema` / `UserCreditProfile`：
      `creditScore`（有效信用分）/ `ratingAverage` / `ratingCount` /
      `fulfillmentRate` / `attendedCount` / `absentCount`。
      **验证**：shared 单测断言字段集合。
- [x] 1.4 `ActivitySchema` 新增 `hostRatingAverage`（number \| null）与
      `hostRatingCount`（number）—— **纯新增字段，非破坏性**。
      **验证**：`pnpm --filter @citybuddy/shared test` 通过；
      `apps/api/test/dto-drift.spec.ts` 补一条断言（字段集合与 DTO 一致）。
- [x] 1.5 `ErrorCode` 新增 `ACTIVITY_NOT_ENDED`（422）、
      `REVIEW_TARGET_NOT_ENROLLED`（422）、`REVIEW_NOT_FOUND`（404），
      注释写明各自的触发场景。
      **验证**：shared 单测通过。

## 2. 数据模型与迁移（`apps/api/prisma`）

- [x] 2.1 `schema.prisma` 新增 `Review` / `CreditAdjustment` / `CreditRecord`
      三张表与 `CreditChangeSource` 枚举（`AUTO` / `MANUAL`），
      字段与关系按 `design.md` D1。
      ⚠️ **只改 `schema.prisma`，不手写 DDL**。
      **验证**：`pnpm --filter @citybuddy/api prisma validate` 通过。
- [x] 2.2 **生成 Prisma 迁移**：`pnpm exec prisma migrate dev --name add_review_and_credit --schema apps/api/prisma/schema.prisma`
      （在**仓库根**跑 —— `.env` 在根目录，Prisma 从 cwd 读它），
      确认生成的 SQL 只建这三张表 + 一个枚举 + 必要的外键与索引。
      ⚠️ **本次先做了 baseline**：本地库的迁移历史是空的（当初用 `db push` 建的），
      `migrate dev` 一上来就要 **reset 整个库**（会丢 14 个用户 / 39 个活动 / 14 条报名）——
      用 `prisma migrate resolve --applied <迁移>` 把已有 7 个迁移标成已应用，
      再跑 `migrate dev` 就只生成新增这一个。详见 `docs/notes/pitfalls.md`
      「本地库是用 `db push` 建的，`migrate dev` 会要求重置库」。
      **验证**：`apps/api/prisma/migrations/20261116123255_add_review_and_credit/migration.sql`
      只含三张表的 CREATE + 一个枚举 + 索引 + 外键，**没有 ALTER 任何已有表**；
      `git diff` 确认**没有改动任何已合并的迁移文件**；库内数据条数不变。
- [x] 2.3 `User` 模型补上反向关系（`reviews` / `creditAdjustments` / `creditRecords` /
      作为评价人 / 作为操作员），`Activity` 补 `reviews`。
      **验证**：`prisma generate` 通过（⚠️ 需要**先停掉正在跑的 API** ——
      Prisma Client 的 query engine DLL 被进程占着，`generate` 会报 EPERM），
      `pnpm --filter @citybuddy/api build` 不报类型错。

## 3. 后端 —— 评价采集（`apps/api/src/modules/activity-feedback/`）

- [x] 3.1 新建模块骨架：`activity-feedback.module.ts` / `.service.ts` / `.repository.ts`
      / `dto/`，并在 `app.module.ts` 注册。
      **验证**：`pnpm --filter @citybuddy/api build` 通过，服务能起。
- [x] 3.2 `ReviewRepository` 实现：
      `upsertReview()`（一活动一人一条，**靠 `@@unique` 兜底并发**，不「先查后写」）、
      `findByActivityAndReviewee()`、`listByReviewee()`、
      `listByReviewerAndActivity()`、`statsByReviewee()`（均分 / 条数 / 到场 / 未到场）。
      **验证**：单测断言 `upsert` 走的是唯一键而不是「查了再写」。
- [x] 3.3 `ActivityFeedbackService.submit()` —— **资格判定**按 `design.md` D5：
      非团长 → `ACTIVITY_NOT_HOST`（403）；`now < endsAt` → `ACTIVITY_NOT_ENDED`（422）；
      活动 `CANCELLED` / `OFFLINE` → 对应 409；
      目标无报名记录或 `status = CANCELLED` → `REVIEW_TARGET_NOT_ENROLLED`（422）。
      ⚠️ 「已结束」用 **`endsAt`**（`now >= endsAt` 即已结束，**恰好相等也算**），
      与 `deriveActivityStatus()` 的 completed 判定同一套口径。
      **验证**：单测逐条构造五种拒绝，断言「状态码 + 错误码」二元组。
- [x] 3.4 提交语义：`attended` 默认 `true`；`attended=true` 时 `rating` 必填（1–5），
      `attended=false` 时 `rating` 可省略（标记未到场）。
      **验证**：单测断言「打星 + 未到场」两种组合都能落库，且互斥规则被守住。
- [x] 3.5 **评价提交后同步触发一次信用分重算**（不引队列，见 `design.md` D8）。
      **验证**：单测断言提交评价后 `users.credit_score` 被更新。
- [x] 3.6 控制器：
      `PUT /activities/:activityId/reviews/:revieweeId`（提交 / 覆盖评价）、
      `GET /activities/:activityId/reviews`（团长视角：自己给出的评价列表）、
      `GET /users/me/ratings`（本人视角：自己收到的评价列表）。
      每个 DTO 补 `@ApiProperty({ description: "中文说明" })`。
      **验证**：`pnpm --filter @citybuddy/api test` 通过。

## 4. 后端 —— 信用分计算与人工纠偏（`apps/api/src/modules/activity-feedback/credit.service.ts`）

- [x] 4.1 实现 `CreditService.computeAutoScore()`：**严格按 `design.md` D3 的公式**
      （基准分 60、评价项 `(R-3)*10*confidence`、履约项 `(F-1)*25`、
      报名项 `min(N_join,10)`、`clamp(0,100)`；零评价零未到场 → 恒 60）。
      ⚠️ **`N_join` 是「已确认到场次数」，不是报名记录条数** ——
      写成报名条数会让「爽约的人分数反而高」。
      **验证**：单测**逐行断言 `design.md` D3 的样例表**（60 / 63 / 90 / 50 / 62 / 42 / 35）。
- [x] 4.2 `CreditService.effectiveScore(userId)` / `effectiveScores(userIds)`：
      有效信用分 = 有效期内的人工调整 ?? `users.credit_score`（`design.md` D4）。
      ⚠️ **口径只有这一处实现** —— 排序、活动详情、个人中心、运营后台都调它，
      不许在调用点各写一遍「取调整再判过期」。
      **验证**：单测覆盖「调整在有效期内 → 用调整值」「已过期 → 用自动分」两条路径。
- [x] 4.3 `AdminService.adjustCreditScore()` 改造：
      入参从 `{ delta, reason }` 改为 `{ score, reason, expiresInDays? }`
      （**绝对值**，clamp 到 0–100），写入 `credit_adjustments`（带 `expiresAt`），
      **不再直接改 `users.credit_score`**。
      **验证**：单测断言「调整 85 → 有效信用分 85（不是 60+85）」，
      并断言 `users.credit_score` 未被改动。
- [x] 4.4 `AdminService.listUsers()` / 看板返回的信用分改用**有效信用分**。
      **验证**：单测断言有效期内的人工调整会出现在列表里。
- [x] 4.5 `admin.controller.ts` 的调整接口补 DTO 与 `@ApiProperty` 注解
      （现在用的是内联 `{ delta, reason }` 字面量，Swagger 里没有字段说明）。
      **验证**：启动后端打开 `http://localhost:3000/api/docs`，该接口的字段有中文说明。

## 5. 后端 —— 展示（活动详情 / 个人中心 / 他人档案）

- [x] 5.1 `ActivityRepository` 查询活动时**顺带取团长的评价汇总**（均分 / 条数），
      `toActivity()` 映射出 `hostRatingAverage` / `hostRatingCount`。
      ⚠️ 均分**保留一位小数**、`null` 表示暂无评价。
      **验证**：单测断言「无评价 → `null` 而非 0」。
- [x] 5.2 新增 `apps/api/src/modules/user/`：
      `GET /users/me`（个人中心：资料 + 有效信用分 + 评价汇总 + 履约率）与
      `GET /users/:id`（他人档案：昵称 / 头像 / 有效信用分 / 评价均分 / 条数，
      **不含手机号、紧急联系人、偏好标签**）。
      **验证**：单测断言 `/users/:id` 的响应里**没有**任何联系方式类字段。
- [x] 5.3 DTO 与 Swagger 注解补齐；`packages/shared` 的契约与 DTO 字段集合对齐。
      **验证**：`apps/api/test/dto-drift.spec.ts` 全绿。

## 6. 后端 —— 排序闭环（`apps/api/src/modules/discovery/retrieval/`）

- [x] 6.1 `loadCorpus()` 额外拉一次**当前有效的人工调整**（一条查询 + 一个 Map），
      用它**覆盖**语料里的 `hostCreditScore`（`design.md` D6）。
      **验证**：`apps/api/test/retrieval.service.spec.ts` 补一条：
      两位局长自动分相同、其中一位被人工上调 → 上调那位的活动排更前。
- [x] 6.2 **不改** `rrfFuse()` / `sortStructured()` 的排序结构
      （信用分本来就在重排信号里，改结构是 `0003` 的事）。
      **验证**：既有 retrieval 单测全绿。
- [x] 6.3 活动详情里团长的信用分改用**有效信用分**（人工纠偏在有效期内时展示调整值）。
      **验证**：单测断言有效期内 / 过期后两种情况。

## 7. 测试（`apps/api/test/`）

- [x] 7.1 新建 `apps/api/test/activity-feedback.spec.ts`：
      资格判定五种拒绝、重复评价覆盖、标记未到场、取消未到场标记（改评分即覆盖）、
      均分保留一位小数、`clamp` 边界（0 与 100）。
      **验证**：`pnpm --filter @citybuddy/api test` 全绿。
- [x] 7.2 信用分公式的**样例表逐行断言**（`design.md` D3 那张表直接抄成用例）。
      ⚠️ 「10 次报名全未到场 → 35」这一行必须钉住 ——
      它是「报名数 = 到场次数」这个口径的护栏。
      **验证**：单测断言七个样例值逐一相等。
- [x] 7.3 人工纠偏：有效期内优先 / 过期后回归 / 绝对值语义 / 0–100 clamp。
      **验证**：单测逐条断言。
- [x] 7.4 `packages/shared/test/feedback.spec.ts` 补契约断言（新 schema 的字段集合、
      `rating` 可空规则、「到场却没打分」非法、短评长度、三个新错误码）。
      **验证**：`pnpm --filter @citybuddy/shared test` 全绿。

## 8. 信用分变动历史（F4）—— ⏳ **顺延点**

> **roadmap 第 181 行的降级动作**：「0006c 缩到「算分+展示」，**变动历史表顺延**」。
> 本组是**唯一允许整组砍掉**的组。`credit_records` 表**随第 2 组的迁移一起建好**
> （不额外花时间），砍的是**写入逻辑**与**查询接口**。
>
> ⚠️ **砍掉本组时必须同时**：
> ① 从 `specs/activity-feedback/spec.md` 的 delta 里删掉
> 「记录信用分变动历史」这条 Requirement；
> ② 在 `tasks.md` 里写明「F4 顺延到 XXX 模块」；
> ③ 在交接单的「别改回去」里留一条：**不要以为变动历史已经实现了**。
> 否则就是「归档时声称已实现，代码里没有」。

- [x] 8.1 自动重算时写一条 `credit_records`（`source = AUTO`，含前后值、变动值、原因、时间）。
      **验证**：单测断言重算后多了一条 AUTO 记录且前后值正确。
- [x] 8.2 人工调整时写一条 `credit_records`（`source = MANUAL`，含原因与到期时刻）。
      **验证**：单测断言 MANUAL 记录带 `expiresAt`。
- [x] 8.3 `GET /users/me/credit-records`（本人看自己的变动历史，倒序）。
      **验证**：单测断言倒序与字段完整性。

## 9. 契约生成与跨端产物

- [x] 9.1 跑 `pnpm codegen` 重新生成 `openapi.json` 与 `packages/api-client`
      （**禁止手改生成物**），连跑两遍确认没有漂移。
      **验证**：`git diff --exit-code` 对 `openapi.json` 与
      `packages/api-client/src/generated` 都为空。
- [x] 9.2 确认 `packages/api-client` 的新增路径常量与 `apps/admin`（B 端）
      没有因为「信用分调整接口入参变更」而编译失败。
      **验证**：`pnpm build` 全仓通过。

## 10. 端到端 —— 冒烟（`apps/api/scripts/smoke-discovery.mjs`）

- [x] 10.1 造一个**已结束**的活动（**直接写库**：把 `ends_at` 改到过去），
      真发一条评价 → 断言评价落库、**信用分变了**、活动详情里的
      `hostRatingAverage` / `hostRatingCount` 对得上。
      ⚠️ 造「已结束的活动」只能直接写库（发局接口拒掉开始时间在过去的活动）。
      **验证**：`pnpm --filter @citybuddy/api smoke` 输出里对应行是 `[  ok  ]`。
- [x] 10.2 冒烟补一条**越权**断言：非团长评价 → 403 `ACTIVITY_NOT_HOST`。
      **验证**：冒烟输出里对应行是 `[  ok  ]`。
- [x] 10.3 冒烟补一条**未结束不能评价**断言 → 422 `ACTIVITY_NOT_ENDED`。
      **验证**：冒烟输出里对应行是 `[  ok  ]`。

## 11. 文档与收尾

- [x] 11.1 `docs/api/README.md`：
      接口清单补 5 个新端点（评价提交 / 团长的评价列表 / 我收到的评价 /
      `/users/me` / `/users/:id`）；错误码表补 `ACTIVITY_NOT_ENDED`、
      `REVIEW_TARGET_NOT_ENROLLED`、`REVIEW_NOT_FOUND`；
      **信用分调整接口的入参变更（增量 → 绝对值 + 有效期）单独标注**。
      **验证**：清单与控制器路由逐条核对一致。
- [x] 11.2 `docs/plan/roadmap.md`：模块总表第 7 行标成「✅ 已实现并归档」+ 一句话结果；
      可顺延表第 194 行的 `0006c` 行更新为已完成（若第 8 组顺延，在这里写明顺延了什么）。
      **验证**：改动在文件里且与实现一致。
- [x] 11.3 归档前自测（`harness/conventions/pre-archive-qa.md`）：
      逐条对 spec 的 Scenario 核，写 `qa-report.md`（贴真实输出；
      缺覆盖的 Scenario 如实列为 Action Item，**不临时补测试**）。
      **验证**：报告里每条 Scenario 都有结论，且有真实的命令输出。
- [x] 11.4 踩坑当场记入 `docs/notes/pitfalls.md`（**当场**记，不事后补写）。
      **验证**：本次踩到的坑都有「现象 / 原因 / 如何定位 / 如何修复」四段。
- [x] 11.5 写收尾交接单 `docs/handoff/YYYY-MM-DD-0006c-rating-and-credit-收尾交接.md`
      （按 `_template.md` 的 6 节；「别改回去」每条带**为什么**并标清「踩过 / 预防」），
      并在 `docs/handoff/README.md` 登记一行 + 更新顶部「当前模块」。
      **验证**：索引里能查到这份交接单。

## Workflow follow-up

- 归档前跑 `openspec validate --all`。
- 归档：`/opsx:archive 0006c-rating-and-credit`
  （增量合入 `openspec/specs/activity-feedback/spec.md` 与 `openspec/specs/trust-safety/spec.md`）。
- 归档后按 `AGENTS.md` §2 的强制工作流收尾：勾完 `tasks.md`、跑冒烟、
  `openspec validate` 通过、归档、更新 roadmap 与交接单索引、提交。
- 合并进 `main` 并推送；本地 feature 分支删除，远程分支保留作开发留痕。
