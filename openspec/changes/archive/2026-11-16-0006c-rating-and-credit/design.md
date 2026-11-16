# Design：评价与信用分（0006c-rating-and-credit）

> **口径与取舍**。本文只讲**为什么这么定**；验收口径在
> [`specs/activity-feedback/spec.md`](specs/activity-feedback/spec.md) 与
> [`specs/trust-safety/spec.md`](specs/trust-safety/spec.md) 里，
> 两处必须一致 —— 规格与实现对不上就是 P0。

---

## D1 数据模型：三张新表，一次迁移

```prisma
/// 评价 —— 一活动一人一条
model Review {
  id         String   @id @default(uuid()) @db.Uuid
  activityId String   @map("activity_id") @db.Uuid
  /// 评价人 = 团长（发起人）
  reviewerId String   @map("reviewer_id") @db.Uuid
  /// 被评价人 = 参加者
  revieweeId String   @map("reviewee_id") @db.Uuid
  /// 1–5 星；标记「未到场」时可为空
  rating     Int?
  /// 短评，可选
  comment    String?  @map("comment") @db.VarChar(200)
  /// 是否到场 —— **履约率的唯一输入源**（D2）
  attended   Boolean  @default(true)

  activity  Activity @relation(fields: [activityId], references: [id], onDelete: Cascade)
  reviewer  User     @relation("ReviewReviewer", fields: [reviewerId], references: [id], onDelete: Cascade)
  reviewee  User     @relation("ReviewReviewee", fields: [revieweeId], references: [id], onDelete: Cascade)

  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt @map("updated_at")

  /// 「重复评价以最新一次覆盖」由数据库兜底 —— 唯一约束把并发写变成一条
  @@unique([activityId, revieweeId])
  @@index([revieweeId])
  @@map("reviews")
}

/// 人工纠偏 —— 带有效期，过期后自动失效
model CreditAdjustment {
  id         String   @id @default(uuid()) @db.Uuid
  userId     String   @map("user_id") @db.Uuid
  /// 调整后的**绝对值**信用分（0–100），不是增量
  score      Int
  reason     String   @db.VarChar(200)
  operatorId String   @map("operator_id") @db.Uuid
  expiresAt  DateTime @map("expires_at")
  revokedAt  DateTime? @map("revoked_at")

  user     User @relation("CreditAdjustments", fields: [userId], references: [id], onDelete: Cascade)
  operator User @relation("CreditAdjustmentOperator", fields: [operatorId], references: [id], onDelete: Cascade)

  createdAt DateTime @default(now()) @map("created_at")

  @@index([userId, expiresAt])
  @@map("credit_adjustments")
}

/// 信用分变动历史（F4）
model CreditRecord {
  id          String   @id @default(uuid()) @db.Uuid
  userId      String   @map("user_id") @db.Uuid
  delta       Int
  scoreBefore Int      @map("score_before")
  scoreAfter  Int      @map("score_after")
  /// AUTO = 自动重算；MANUAL = 人工调整
  source      CreditChangeSource
  reason      String   @db.VarChar(200)
  /// 人工调整的到期时刻（自动重算为空）
  expiresAt   DateTime? @map("expires_at")
  operatorId  String?  @map("operator_id") @db.Uuid

  user User @relation("CreditRecords", fields: [userId], references: [id], onDelete: Cascade)

  createdAt DateTime @default(now()) @map("created_at")

  @@index([userId, createdAt])
  @@map("credit_records")
}
```

**`users` 表不动** —— 这是刻意的（D4）。`users.credit_score` 的语义收紧为
「**自动算出来的**信用分」；人工纠偏不写这一列，而是落在 `credit_adjustments` 里。

- **迁移方式**：改 `apps/api/prisma/schema.prisma` → `pnpm --filter @citybuddy/api prisma migrate dev`，
  **不手写 DDL**（约定：数据库迁移只走 Prisma）。
- **为什么一张 `reviews` 表同时装「评分」与「未到场标记」**：
  两者是**同一个动作的两面**（团长对「这个人来没来、表现如何」的判断），
  分两张表就要处理「先标记未到场、后又评分」的一致性 —— 现在靠
  `@@unique([activityId, revieweeId])` + upsert 天然覆盖。

---

## D2 履约率的输入源：团长的到场标记

**问题**：F3 要求信用分基于「评价均分、履约率与报名数」计算。
今天**履约率没有任何来源**：

- `EnrollmentStatus` 里有 `ATTENDED`，但**全仓库没有任何代码写入它**
  （`0006a` 的报名只写 `PENDING`；「取消报名」本身还不是功能）——
  所以「读报名状态算履约率」这条路今天是死的；
- 而且 `PENDING` / `CONFIRMED` 也**区分不出**「来了」和「没来」。

**结论**：履约率的输入源必须是**团长的判断** —— 团长是唯一知道「人来了没有」的角色。

**口径**：

| 情况                                   | 到场 | 未到场 | 计入履约率分母 |
| -------------------------------------- | ---- | ------ | -------------- |
| 团长给了星（`rating` 有值）            | ✓    | —      | ✓              |
| 团长显式标记未到场（`attended=false`） | —    | ✓      | ✓              |
| 团长什么也没说（无评价记录）           | ?    | ?      | **✗ 不进分母** |

```
F = N_attend / (N_attend + N_absent)     // 无任何结论时 F 视为 1（不惩罚）
```

**备选 A（不采纳）**：分母用「全部有效报名数」，没评价就当没来。
**为什么不采纳**：这会把**团长的偷懒**记在**参加者**头上 ——
团长一个局都不评，那一局的参加者全被扣履约分。信用分惩罚的是「本人行为」，
不能由「别人的行为」触发。

**备选 B（不采纳）**：接入定位打卡 / 签到。
**为什么不采纳**：定位是隐私红线，且要引入定位 SDK 与合规说明 ——
MVP 阶段用一个「团长点一下」换来的信号，收益远大于成本。

**边界**：`attendee` 的判定只认**团长**，参加者不能自己声称到场 ——
否则「自己给自己刷到场」是最简单的作弊路径。

---

## D3 信用分公式

### 输入

| 符号       | 含义                                           | 来源                                                |
| ---------- | ---------------------------------------------- | --------------------------------------------------- |
| `R`        | 评价均分（1–5，保留一位小数）                  | `reviews` 中 `rating` 非空且 `attended=true` 的记录 |
| `N_rating` | 有效评价条数                                   | 同上                                                |
| `N_attend` | 已确认到场次数                                 | `reviews` 中 `attended=true` 的记录                 |
| `N_absent` | 明确未到场次数                                 | `reviews` 中 `attended=false` 的记录                |
| `F`        | 履约率 = `N_attend / (N_attend + N_absent)`    | D2                                                  |
| `N_join`   | 报名数 = **已确认到场的活动次数** = `N_attend` | 见下方「报名数为什么是到场次数」                    |

### 公式

```
BASE        = 60
confidence  = min(N_rating, 10) / 10          # 样本量置信度 0..1
ratingAdj   = (R - 3) * 10 * confidence       # 评价项：-20 .. +20
fulfillAdj  = (F - 1) * 25                    # 履约项：-25 .. 0
activityAdj = min(N_join, 10)                # 报名项：0 .. +10

creditScore = clamp(0, 100, BASE + ratingAdj + fulfillAdj + activityAdj)

特例：N_rating = 0 且 N_absent = 0  →  60（基准分，不受任何调整）
```

### 为什么是这组权重

| 项         | 幅度                   | 理由                                                                                 |
| ---------- | ---------------------- | ------------------------------------------------------------------------------------ |
| 评价项 ±20 | 均分每差 1 星 ≈ ±10 分 | 评价是**最贵**的信号（要线下见过面才能给），权重应高于履约与活跃，但不足以单独定生死 |
| 履约项 −25 | 全缺席 = −25           | 爽约比「评价一般」更伤信用 —— 这是风控最关心的行为                                   |
| 报名项 +10 | 每场到场 +1，上限 +10  | **到场**才有分（报名没来一毛不给）；上限 10 防止「刷场次」灌分（刷 10 场也就 +10）   |
| 置信度收缩 | 1 条评价只吃 10% 权重  | 一条 5 星不能等于十条 5 星 —— 样本少时**往基准分收拢**，避免新用户/单场评价把分拉飞  |

### 样例（验收用例直接用这几行）

| 场景                           | R   | N_rating | N_attend | N_absent | F   | 算出   | 判定                                |
| ------------------------------ | --- | -------- | -------- | -------- | --- | ------ | ----------------------------------- |
| 全新用户（零评价）             | —   | 0        | 0        | 0        | —   | **60** | 基准分 ✓                            |
| 收到 1 条 5 星，到场 1 次      | 5.0 | 1        | 1        | 0        | 1.0 | **63** | 上调 ✓（+2 +1）                     |
| 10 场全到场、全 5 星           | 5.0 | 10       | 10       | 0        | 1.0 | **90** | 上限附近                            |
| 10 场全到场、全 1 星           | 1.0 | 10       | 10       | 0        | 1.0 | **50** | 低于基准                            |
| 2 场 3★ 全到场                 | 3.0 | 2        | 2        | 0        | 1.0 | **62** | 中性偏上                            |
| 10 次报名，8 次未到场，2 次 3★ | 3.0 | 2        | 2        | 8        | 0.2 | **42** | **低于上一行** ✓（履约率低 → 分低） |
| 10 次报名全未到场（无评分）    | —   | 0        | 0        | 10       | 0.0 | **35** | 爽约惩罚 ✓                          |

**取值范围**：`60 − 20 − 25 + 0 = 15` ~ `60 + 20 + 0 + 10 = 90`，
落在 0–100 内；`clamp` 是**兜底**而不是设计手段（万一将来调权重也不会越界）。

### 「报名数」为什么是**到场次数**而不是报名总数

F3 的原文是「系统 SHALL 基于评价均分、履约率与**报名数**自动计算」。
如果「报名数 = 报名总数」，那么**报名多但从不参加**的人反而拿更多加分 ——
与 F3 的场景（「多次报名但从未实际参加 → 信用分低于同等评价均分的用户」）**直接矛盾**。

所以「报名数」的口径是：**已确认到场的活动次数**（= `N_attend`）。
它是**活跃度与经验**的度量（经验多的人，其评价更值得采信），不是「报名多就了不起」。

> ⚠️ **踩坑预警**：如果实现时把 `activityAdj` 写成「报名记录条数」，
> 「爽约的人分数反而高」这个反直觉的结果就会出现在演示里。
> 单测必须钉住「10 次全未到场 → 35」这一行。

---

## D4 有效信用分 = 有效期内的人工调整 ?? 自动算分

```
autoScore     = users.credit_score                      # 自动算出来的，永远新鲜
manualScore?  = credit_adjustments 中最新且未撤销、未过期的一条
effectiveScore = manualScore ?? autoScore
```

- **人工纠偏不写 `users.credit_score`** —— 写了就等于**覆盖了自动算分的位置**，
  「过期后回归自动计算」就变成不可能（今天的 `AdminService.adjustCreditScore()` 正是这个毛病：
  直接 `user.update({ creditScore })`，增量、无有效期）。
- **过期不需要定时任务**：有效与否在**读取时**判定（`expiresAt > now`）。
  这与仓库既有的「状态不落库、读取时算」的思路一致（`0005a` 的
  `deriveActivityStatus()`）—— 不引入调度器，也不怕服务停机。
- **接口语义变更**（T1 的「按**调整值**变更」）：
  `POST /admin/users/:id/credit-score` 的入参从 `{ delta, reason }` 改为
  `{ score, reason, expiresInDays? }`（`score` 是绝对值，clamp 到 0–100）。
  `apps/admin` 目前**没有调用这个接口**（B 端页面归 `0007`），所以没有兼容期问题。

---

## D5 评价资格判定与错误码

| 判定         | 口径                                       | 错误码（HTTP）                                   |
| ------------ | ------------------------------------------ | ------------------------------------------------ |
| 是不是团长   | `activity.hostId === 当前用户`             | `ACTIVITY_NOT_HOST`（403）                       |
| 活动结束了吗 | `now >= endsAt`（**恰好相等也算**）        | `ACTIVITY_NOT_ENDED`（422）                      |
| 活动可评价吗 | 库里 `status` 不是 `CANCELLED` / `OFFLINE` | `ACTIVITY_CANCELLED` / `ACTIVITY_OFFLINE`（409） |
| 目标报名了吗 | 存在报名记录且 `status != CANCELLED`       | `REVIEW_TARGET_NOT_ENROLLED`（422）              |

**为什么按 `endsAt` 而不是 `scheduledAt`**：`0005a` 的 `deriveActivityStatus()` 用
`endsAt` 判定「已结束」（`now >= endsAt` → completed）。评价窗口必须与**用户看到的
「已结束」**一致 —— 活动 14:00 开始、16:00 结束，用户在 15:00 看到的是「进行中」，
这时就该能评价（人已经在场了）；16:00 之后看到「已结束」，也能评价。
用 `scheduledAt` 会让「进行中」的局不能评价，与界面自相矛盾。

**为什么取消报名的人不可评价**：`EnrollmentStatus.CANCELLED` 的语义是
「这个人没来（或主动退了）」。给他打分既不成立，也会把「报名过」误算成「参加过」。
**取消报名的记录不进履约率分母**（D2）。

**「重复评价以最新一次覆盖」**：靠 `@@unique([activityId, revieweeId])` + upsert，
并发提交也不会产生两条有效评分（数据库层兜底，不是「先查后写」）。

---

## D6 排序闭环：算出来的分要真的进排序

`0003` 的检索里，信用分**已经是**重排信号：

- `rrfFuse()`：RRF 同分时 → 报名人数 desc → **团长信用分 desc**；
- `sortStructured()`：结构通道内部排序 → 报名人数 desc → **团长信用分 desc** → 时间 asc。

而语料加载（`loadCorpus()`）取的是 `host.creditScore`（`users.credit_score`）。

**所以闭环不需要改检索结构，只需要保证「写进去的分」能被读到**：

1. `users.credit_score` 存**自动算分** → 检索照旧读它，自动分直接生效；
2. 人工纠偏在 `credit_adjustments` → `loadCorpus()` 额外拉一次**当前有效的人工调整**
   （一条查询 + 一个 Map），用它**覆盖**语料里的 `hostCreditScore` → 人工纠偏也进排序。

> ⚠️ **别把有效信用分的计算散落到各处**：排序、活动详情、个人中心、运营后台
> 都要用同一个口径 —— 封装成一个 `CreditService.effectiveScore()` / `effectiveScores()`，
> 别在每个调用点各写一遍「取调整再判断过期」（D4 的口径只有一处答案）。

---

## D7 展示口径与契约字段

| 位置         | 端点                                                | 新增字段                                                                                                       |
| ------------ | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 活动详情     | `GET /activities/:id`                               | `hostRatingAverage`（number \| null）、`hostRatingCount`（number）                                             |
| 个人中心     | `GET /users/me`（**新增**）                         | `creditScore`（有效信用分）、`ratingAverage`、`ratingCount`、`fulfillmentRate`、`attendedCount`、`absentCount` |
| 他人档案     | `GET /users/:id`（**新增**，只读公开字段）          | `nickname` / `avatarUrl` / `creditScore` / `ratingAverage` / `ratingCount`                                     |
| 我收到的评价 | `GET /users/me/ratings`（**新增**）                 | 评价列表（含短评）                                                                                             |
| 我给出的评价 | `GET /activities/:id/reviews`（**新增**，团长视角） | 团长自己给出的评价列表                                                                                         |

- **均分保留一位小数**（F2）：`Math.round(avg * 10) / 10`，`null` 表示「暂无评价」
  —— 前端据此显示「暂无评价」而不是 `0`。
- **`GET /users/me` 为什么要新建**：今天**没有**「我的资料」端点
  （`UserProfileDto` 只在登录响应里出现），而 F2 要求「用户档案」展示评价均分与条数。
  登录响应里塞评价汇总不合适（登录时用户还没评价过），所以新建 `/users/me`。
- **短评的可见范围**：给出的人（团长看自己给的）与收到的人（本人看自己收到的）两端可见；
  活动详情**只展示均分与条数**，不展示短评（公开短评与短评风控归 `0007`）。

---

## D8 顺延预案与切分点

roadmap 第 194 行把 `0006c` 列在「可顺延到 W5、不影响 12/01 投递」里，
第 181 行的降级动作写的是「**0006c 缩到「算分+展示」，变动历史表顺延**」。

**本次的落地方式**：

- **必做**（对应降级预案里的「算分 + 展示」）：
  评价采集（F1）→ 自动算分（F3）→ 展示（F2）→ 排序闭环（强约束：算出来的分要进排序）→
  人工纠偏语义修正（T1）→ 评价表与调整表的迁移。
- **可顺延**（顺延判据见 `tasks.md` 第 6 组）：
  - **F4 变动历史的写入**：`credit_records` 表**随迁移一起建**（不额外花时间），
    但「自动重算 / 人工调整时写一条变动记录」的逻辑**可以砍** ——
    砍的时候**必须同时从 spec 增量里撤掉 F4**，不能带着未实现的 Requirement 归档。
  - **`GET /users/me/credit-records`（变动历史查询接口）**：纯展示，可砍。

**不要砍的**：评价写入与信用分计算**必须在同一套代码路径里** ——
评价提交后立刻触发一次重算（同步），把新分写回 `users.credit_score`。
异步重算（队列 / 定时任务）本期不做（仓库里也没有任务队列基建，
`activity` 模块的向量化就是「fire-and-forget + 失败不影响主流程」的先例）。

---

## D9 验证策略（两层，沿用 0006a 的 D7）

- **单测**（`apps/api/test/activity-feedback.spec.ts`）：
  机制层 —— 资格判定的四种拒绝、重复评价覆盖、均分精度、公式的**样例表逐行断言**
  （D3 那张表直接当用例）、人工纠偏有效/过期两条路径。
- **冒烟**（`apps/api/scripts/smoke-discovery.mjs`）：
  真链路 —— 造一个**已结束**的活动（直接写库，`ends_at` 改到过去），
  真发评价 → 断言信用分变了 → 断言**活动详情里的评价均分/条数**对得上。
  ⚠️ 造「已结束的活动」**只能直接写库**（发局接口拒掉开始时间在过去的活动）。
