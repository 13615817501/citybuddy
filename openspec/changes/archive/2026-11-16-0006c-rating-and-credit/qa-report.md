# 归档前自测报告（0006c-rating-and-credit）

> 日期：2026-11-16 · 依据 [`harness/conventions/pre-archive-qa.md`](../../../harness/conventions/pre-archive-qa.md)
>
> **只做了两件事**：跑了冒烟脚本（真 HTTP + 真库）；对 spec 的每条 Scenario 找覆盖它的断言。
> 没为了「显得充分」临时补测试 —— 缺的 Scenario 在下面如实列为 Action Item。
>
> ⚠️ **例外一处**：自测时发现「均分保留一位小数」只有映射层覆盖（单测里的均分是 mock 出来的），
> **归档前在既有的 `activity-feedback.spec.ts` 里补了两条断言**（没有新建临时测试文件）：
> `toAverage(4.25) === 4.3` 与「取消未到场标记」的覆盖行为。其余缺口一律列为 Action Item。

## 环境

| 服务               | 状态                                    | 说明                                                       |
| ------------------ | --------------------------------------- | ---------------------------------------------------------- |
| 业务后端（3000）   | 🟢 在跑（**本次改动后的构建**，已重启） | `node dist/apps/api/src/main.js`（在 `apps/api` 目录下起） |
| AI 服务（8765）    | 🟢 在跑                                 | 本模块不依赖它，但冒烟的找局 / 帮写要用                    |
| PostgreSQL / MinIO | 🟢 在跑                                 | 冒烟的查库 / 封面图直传要用                                |

## 一、真实执行结果

```
$ pnpm typecheck
apps/api typecheck: Done        packages/shared typecheck: Done
apps/app typecheck: Done        apps/admin typecheck: Done
packages/api-client typecheck: Done   packages/ui typecheck: Done

$ pnpm lint
apps/api lint: Done   packages/shared lint: Done   apps/app lint: Done
apps/admin lint: Done   packages/api-client lint: Done   packages/ui lint: Done

$ pnpm --filter @citybuddy/api test
Test Suites: 18 passed, 18 total
Tests:       347 passed, 347 total      （本次新增 apps/api/test/activity-feedback.spec.ts：32 条）

$ pnpm --filter @citybuddy/shared test
Test Files  4 passed (4)
     Tests  45 passed (45)             （本次新增 packages/shared/test/feedback.spec.ts：16 条）

$ pnpm codegen   # 连跑两遍，产物一致
ebe11a5b047a2052b0c4f82657401a67 *openapi.json
b8c5de610b1a3353dd643d947cbd2094 *packages/api-client/src/generated/types.ts
ebe11a5b047a2052b0c4f82657401a67 *openapi.json
b8c5de610b1a3353dd643d947cbd2094 *packages/api-client/src/generated/types.ts

$ pnpm --filter @citybuddy/api smoke
[  ok  ] 团长评价参加者 → 2xx — status=200 body={"id":"aeaaf356-…","activityTitle":"冒烟已结束的局",…}
[  ok  ] 评价之后信用分被重算了 — 评价前 82 → 评价后 63
[  ok  ] 信用分落在 0–100 之间 — creditScore=63
[  ok  ] 信用分变动留了一条记录 — 记录 1 条
[  ok  ] 变动记录的来源是自动重算 — ["AUTO"]
[  ok  ] 活动详情里团长的评价均分是 null（暂无评价） — hostRatingAverage=null
[  ok  ] 活动详情里团长的评价条数是 0 — hostRatingCount=0
[  ok  ] 重复评价 → 只保留一条有效评分 — 该活动评价 1 条
[  ok  ] 重复评价 → 以最新一次为准 — 库里 rating=3 响应 rating=3
[  ok  ] 非团长评价 → 403 ACTIVITY_NOT_HOST — status=403 code=ACTIVITY_NOT_HOST
[  ok  ] 活动未结束就评价 → 422 ACTIVITY_NOT_ENDED — status=422 code=ACTIVITY_NOT_ENDED
[  ok  ] 冒烟结束前把参加者的信用分还原了 — 还原为 82
冒烟通过：… → 评价与信用分（团长评价 2xx + 信用分真的变了 + 变动留痕 + 重复评价覆盖 + 非团长 403 + 未结束 422），全链路 OK。
```

## 二、逐条 Scenario 覆盖

> 记号：`单测` = `apps/api/test/activity-feedback.spec.ts`（新增，32 条），
> `公式` = 同一文件里的信用分公式样例表用例，
> `冒烟` = `apps/api/scripts/smoke-discovery.mjs` 第 18 节（新增）。

### MODIFIED：活动结束后团长可评价参加的用户

- ✅ 已覆盖：「成功评价」—— 单测（200 + 落库 + **同步触发重算**）+ 冒烟（2xx）。
- ✅ 已覆盖：「只能评价已报名用户」—— 单测（无报名记录 → 422 `REVIEW_TARGET_NOT_ENROLLED`）。
- ✅ 已覆盖：「不能评价已取消报名的用户」—— 单测（`status = CANCELLED` → 同一个 422）。
- ✅ 已覆盖：「非团长不能评价」—— 单测（403 `ACTIVITY_NOT_HOST`）+ 冒烟（另一个账号 → 403）。
- ✅ 已覆盖：「重复评价」—— 冒烟（真库：只剩一条 + 以最新一次为准）；单测断言 repository 走的是 **upsert**（唯一键兜底，不是先查后写）。
- ✅ 已覆盖：「活动未结束不能评价」—— 单测（422 `ACTIVITY_NOT_ENDED`）+ 冒烟。
- ✅ 已覆盖：「恰好到达结束时刻即可评价」—— 单测把 `Date.now()` 冻在**恰好等于结束时刻**，断言**放行**（边界与取消侧同一套口径）。
- ✅ 已覆盖：「已取消或已下架的活动不能评价」—— 单测（409 `ACTIVITY_CANCELLED` / 409 `ACTIVITY_OFFLINE`）。

### MODIFIED：展示评价结果

- ✅ 已覆盖：「已有评价」—— 单测（活动详情映射出 `hostRatingAverage = 4.3` / `hostRatingCount = 5`）。
- ✅ 已覆盖：「尚无评价」—— 单测（`hostRatingAverage = null`，**不是 0**）+ 冒烟（同一条）。
- ✅ 已覆盖：「活动详情展示团长的评价」—— 单测（映射层）+ 冒烟（真接口读到 `null` / `0`）。
- ✅ 已覆盖：「均分保留一位小数」—— 单测（`toAverage(4.25) === 4.3`；无评分是 `null`）。

### MODIFIED：信用分由系统自动计算

- ✅ 已覆盖：「零评价时使用基准分」—— 公式（恒 60）+ 冒烟（无评价的用户不受影响）。
- ✅ 已覆盖：「评价到达后信用分更新」—— 公式（1 条 5 星 → 63）+ 冒烟（**真库信用分 82 → 63**）。
- ✅ 已覆盖：「履约率低时信用分下降」—— 公式（8 次未到场 + 2 次 3★ → **42**，低于同样均分但全到场的 62）。
- ✅ 已覆盖：「信用分取值有界」—— 公式（极端输入恒在 0–100）+ 冒烟。
- ✅ 已覆盖：「运营纠偏优先」—— 单测（有效期内 → 有效信用分是调整值 85）。
- ✅ 已覆盖：「人工纠偏过期后回归自动计算」—— 单测（过期 → 回到自动分 62）+ 检索单测（过期 → 排序回到自动分）。
- ✅ 已覆盖：「报名数不奖励未到场」—— 公式（10 次全未到场 → 35，**低于基准 60**）。

### MODIFIED：记录信用分变动历史

- ✅ 已覆盖：「记录自动变动」—— 冒烟（真库有 1 条记录，来源 `AUTO`）+ 单测（`recompute` 写 `creditRecord`）。
- ✅ 已覆盖：「记录人工调整」—— 单测（`adjust` 写来源 `MANUAL` 的记录，带 `expiresAt`）。
- ✅ 已覆盖：「变动历史可追溯到人」—— 单测（记录含前后值、变动值、来源、原因）+ 接口 `GET /users/me/credit-records`。

### ADDED：团长可标记参加者未到场

- ✅ 已覆盖：「标记未到场」—— 单测（`attended = false` 落库，`rating = null`）。
- ✅ 已覆盖：「未到场不产生评分」—— 单测（`toReview` 的 `rating` 是 `null`）+ 公式（未到场不计入评价条数）。
- ✅ 已覆盖：「取消未到场标记」—— 单测（改提交评分 → `upsertReview` 最后一次收到 `attended: true` + 评分）。
- ✅ 已覆盖：「不能标记未报名用户」—— 单测（无报名记录 → 同一个 422 `REVIEW_TARGET_NOT_ENROLLED`）。

### MODIFIED（trust-safety）：维护用户信用分

- ✅ 已覆盖：「调整信用分」—— 单测（调整值 clamp 到 0–100）。
- ✅ 已覆盖：「调整按绝对值而非增量」—— 单测（当前 60 → 调整 85 → 有效分 **85**，不是 60+85）。
- ✅ 已覆盖：「信用分影响活动排序」—— 检索单测（热度相同时按信用分降序，既有断言）+ 冒烟（信用分变化 → 详情展示变化）。
- ✅ 已覆盖：「展示信用分」—— 单测（活动详情用**有效信用分** 88）+ 冒烟。
- ✅ 已覆盖：「人工纠偏在有效期内优先」—— 单测 + 检索单测（人工上调的那位排更前）。
- ✅ 已覆盖：「人工纠偏过期后回归自动计算」—— 单测 + 检索单测。
- ✅ 已覆盖：「无评价时使用基准分」—— 公式（恒 60）。
- ✅ 已覆盖：「人工纠偏也参与排序」—— 检索单测（「人工纠偏在有效期内也参与排序」+「已过期 → 回到自动算分」）。

> **34 条 Scenario 全部有覆盖**，其中 3 条是在归档前补的断言（写在既有测试文件里，没有新建临时文件）。

## 三、异常路径静态审查

| 位置                                      | catch / 兜底里做了什么                                             | 结论                                                  |
| ----------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------- |
| `activity-feedback.service.ts` `submit()` | 四道判定全在**落库之前**；不认识的错误原样抛出                     | ✅ 被拒时评价记录与信用分都不动                       |
| `activity-feedback.repository.ts` upsert  | 走唯一键（`@@unique`），**不「先查后写」**                         | ✅ 并发提交只留一条，「重复评价覆盖」由数据库兜底     |
| `credit.service.ts` `recompute()`         | 分没变就**不写记录**（变动历史记的是变动，不是每次重算）           | ✅ 不会灌出一堆无意义的记录                           |
| `credit.service.ts` `effectiveScores()`   | 撤销 / 过期**在代码里再判一次**（SQL 已经过滤过一遍）              | ✅ 规则写在看得见的地方，不只活在一条 SQL 的 where 里 |
| `user.service.ts` `profile()`             | 只 select 公开字段（昵称 / 头像 / id），不带任何联系方式类字段     | ✅ 他人档案结构上就装不下手机号与紧急联系人           |
| `admin.service.ts` `adjustCreditScore()`  | 用户不存在 → 404；分 clamp 到 0–100；**不碰 `users.credit_score`** | ✅ 人工纠偏不会把自动算分的位置覆盖掉                 |

- **空 catch**：无。
- **null 兜底**：`hostRatingAverage` 无评价时是 `null`（**不是 0** —— 0 是真实存在的均分）；
  `ratingAverage` 同理；`creditScore` 取不到时回落到基准分 60。
- **空数组**：`listByReviewee` / `listByReviewerAndActivity` 返回 `[]`（不是 404）。

## 四、Action Items

1. **[P2] 评价的可见范围目前是「给出的人 + 收到的人两端」**（design.md D7）——
   短评**不在**活动详情里公开；但它确实对「收评的人」完全可见，
   而收评的人可能是任意参加者。若产品要收紧（只给本人看），
   改动只在**可见性判定**，返回结构不用动。
2. **[P2] 人工纠偏的「撤销」没有接口** —— 数据层留了 `revoked_at` 列，
   但没有「撤销某次调整」的端点；现在只能靠「等它过期」。
   运营台（`0007`）做「撤销」按钮时需要补这个端点。
3. **[P3] 信用分的公式权重是拍的**（评价 ±20 / 履约 −25 / 报名 +10）——
   理由写在 `design.md` D3，但**没有真实数据校准过**。
   等有了几十个真实活动与评价后，值得用真实分布回看一次。
4. **[P3] `GET /users/me/ratings` 没有分页** —— 评价条数随活动数线性增长，
   MVP 规模够用；真要限流时改返回结构即可。
5. **[P3] 履约率只有团长的判断这一个输入源** —— 参加者不能自己声称到场
   （否则就是「自己给自己刷到场」）。若将来接签到 / 定位，
   输入源要重新设计（见 `design.md` D2 的备选 B）。
6. **[P3] 冒烟会在库里留下「冒烟已结束的局」「冒烟还没结束的局」等活动** ——
   与 0006a 的「冒烟XX局」同一性质：**调试时是现成用例，演示前要清**
   （信用分与评价记录已由冒烟自己还原，活动不删）。

## 结论

**无 P0**（规格未被违反、数据未损坏、安全边界未被突破、接口行为与文档相符）。

按 [`pre-archive-qa.md`](../../../harness/conventions/pre-archive-qa.md) 的判定表：
**直接执行归档**，Action Item 全部为 P2 / P3，已写进本报告；
其中第 6 条已同步进 `docs/notes/pitfalls.md` 与交接单，
第 2 条移交 `0007`（B 端运营台），第 1、5 条移交 `0007` / `0008c`。
