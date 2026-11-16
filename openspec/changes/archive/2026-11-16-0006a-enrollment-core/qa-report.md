# 归档前自测报告（0006a-enrollment-core）

> 日期：2026-11-16 · 依据 [`harness/conventions/pre-archive-qa.md`](../../../harness/conventions/pre-archive-qa.md)
>
> **只做了两件事**：跑了冒烟脚本（真 HTTP + 真库）；对 spec 的每条 Scenario 找覆盖它的断言。
> 没为了「显得充分」临时补测试 —— 缺的 Scenario 在下面如实列为 Action Item。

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
Test Suites: 17 passed, 17 total
Tests:       313 passed, 313 total        （本次新增 apps/api/test/enrollment.spec.ts：31 条）

$ pnpm --filter @citybuddy/shared test
Test Files  3 passed (3)
     Tests  29 passed (29)                （本次新增 packages/shared/test/enrollment.spec.ts：8 条）

$ cd apps/ai-service && uv run pytest
64 passed in 42.08s                      （本模块未改 AI 服务）

$ pnpm codegen   # 连跑两遍，产物一致
已生成 packages/api-client/src/generated/types.ts（25 个类型）
$ git diff openapi.json packages/api-client/src/generated | md5sum   # 跑两遍同哈希
0863c74e9913768501d31971bb9806ca *-
0863c74e9913768501d31971bb9806ca *-

$ pnpm --filter @citybuddy/api smoke
[  ok  ] 报名记录里**记下了同意免责协议的时间** — agreementAcceptedAt=Mon Nov 16 2026 19:21:22 GMT+0800
[  ok  ] 活动已开始 → 报名被拒 — status=422 body={"error":{"code":"ENROLLMENT_CLOSED","message":"报名已截止"}}
[  ok  ] 活动已开始 → 错误码是 ENROLLMENT_CLOSED
[  ok  ] 活动已取消 → 报名被拒（409） — status=409 body={"error":{"code":"ACTIVITY_CANCELLED","message":"活动已取消"}}
[  ok  ] 活动已取消 → 错误码是 ACTIVITY_CANCELLED
[  ok  ] 活动已下架 → 报名被拒（409） — status=409 body={"error":{"code":"ACTIVITY_OFFLINE","message":"活动已被强制下架"}}
[  ok  ] 活动已下架 → 错误码是 ACTIVITY_OFFLINE
[  ok  ] 被拒的报名没有产生报名记录 — 落库 0 条
[  ok  ] 只剩一个名额时并发报名 → **只有一个成功** — 成功 1 个（status=409/201）
[  ok  ] 抢不到名额的那个 → 409 ACTIVITY_FULL — ACTIVITY_FULL 1 个
[  ok  ] 并发之后**没有超占**名额 — enrolledCount=2 status=FULL
[  ok  ] 名额占满后活动转 full — status=FULL
[  ok  ] 按活动列报名人 → 2xx — status=200 body=[{"userId":"ab359b3f-…","userNickname":"冒烟搭子改了昵称","userAvatarUrl":null,"status":"pending","createdAt":"2026-11-16T11:21:22.802Z"}]
[  ok  ] 名单里能看到已报名的人 — 名单 1 人
[  ok  ] 名单**不含**紧急联系人姓名
[  ok  ] 名单**不含**紧急联系人电话
[  ok  ] 名单**不含**入场暗号
[  ok  ] 未登录看名单 → 401 — status=401
冒烟通过：… 全链路 OK。
```

## 二、逐条 Scenario 覆盖

> 记号：`单测` = `apps/api/test/enrollment.spec.ts`（新增），
> `冒烟` = `apps/api/scripts/smoke-discovery.mjs`（新增第 17 节）。

### MODIFIED：必须勾选线下活动安全免责协议

- ✅ 已覆盖：「未勾选协议」—— 单测断言 422 + `AGREEMENT_REQUIRED`，且 `enrollWithQuota` **没被调用**（不落库、不改联系人）。
- ✅ 已覆盖：「已勾选协议」—— 单测（走通报名）+ 冒烟（查库断言 `agreementAcceptedAt` 有值）。
- ✅ 已覆盖：「未勾选协议时不写入任何报名信息」—— 单测断言 repository **完全没被调用** ⇒ 报名记录与账号级紧急联系人都不动。

### MODIFIED：报名需填写紧急联系人

- ✅ 已覆盖：「缺少紧急联系人」—— 单测：两字段都省 + 账号上没存过 → 422 `EMERGENCY_CONTACT_REQUIRED`，`details.missing` 指明两项。
- ✅ 已覆盖：「只提供了紧急联系人姓名」—— 单测：422 + `details.missing = ["emergencyContactPhone"]`。
- ✅ 已覆盖：「只提供了紧急联系人电话」—— 单测：422 + `details.missing = ["emergencyContactName"]`。
- ✅ 已覆盖：「查询报名信息（电话掩码）」—— 单测 + 冒烟（`phone=******`）。
- ✅ 已覆盖：「复用已保存的紧急联系人」—— 单测：两字段都省 + 账号上有 → 复用值写进报名快照（密文落库）。
- ✅ 已覆盖：「修改已保存的紧急联系人」—— 单测：本次填了就以本次为准（repository 收到的是本次值的密文）。
- ✅ 已覆盖：「复用的紧急联系人是报名当时的快照」—— 单测断言复用值写进报名记录；且报名记录**没有任何 UPDATE 路径**（静态审查：全仓只有 `create`，没有 `enrollment.update`）⇒ 事后改账号不会改历史报名记录。

### MODIFIED：原子地校验名额并占用名额

- ✅ 已覆盖：「名额充足」—— 单测（护栏命中 → 报名记录建成）。
- ✅ 已覆盖：「名额已满」—— 单测（护栏 0 行 → 重新读 → `ACTIVITY_FULL`）+ 冒烟（409 `ACTIVITY_FULL`）。
- ✅ 已覆盖：「并发报名同一活动」—— **冒烟真并发**：只剩一个名额时两个不同用户同时报，只有一个 201、另一个 409。
- ✅ 已覆盖：「并发报名不产生超占」—— 冒烟查库：`enrolledCount=2`（没超）+ 报名记录数 = 2。
- ✅ 已覆盖：「重复报名」—— 单测（409 `ENROLLMENT_DUPLICATED`，含唯一约束冲突的映射）。
- ✅ 已覆盖：「报名被拒时不改动已保存的紧急联系人」—— 单测断言 `userEmergencyContact.upsert` **没被调用**。

### MODIFIED：报名截止后不再接受新报名

- ✅ 已覆盖：「活动开始后报名」—— 单测 + 冒烟（422 `ENROLLMENT_CLOSED`）。
- ✅ 已覆盖：「活动已结束后报名」—— 单测（`scheduledAt` 在过去）+ 冒烟（同一条件）。
- ✅ 已覆盖：「活动开始前报名」—— 冒烟（报名返回 201）。
- ✅ 已覆盖：「恰好到达开始时刻即截止」—— 单测把 `Date.now()` 冻结在**恰好等于开始时刻**，断言被拒（与取消侧 `ACTIVITY_ALREADY_STARTED` 同一口径）。

### ADDED：活动不可报名时拒绝报名

- ✅ 已覆盖：「活动已被取消」—— 单测 + 冒烟（409 `ACTIVITY_CANCELLED`）。
- ✅ 已覆盖：「活动已被强制下架」—— 单测 + 冒烟（409 `ACTIVITY_OFFLINE`）。
- ✅ 已覆盖：「可报名的活动正常报名」—— 冒烟（201）。
- ✅ 已覆盖：「已取消的活动优先于时间判定」—— 单测：`CANCELLED` + 开始时刻已过 ⇒ 报 `ACTIVITY_CANCELLED`（**不是** `ENROLLMENT_CLOSED`）。

### ADDED：能按活动查看报名人名单

- ✅ 已覆盖：「查看活动报名人名单」—— 单测（字段齐全）+ 冒烟（能看到已报名的人）。
- ✅ 已覆盖：「名单不含紧急联系人」—— 单测（**键都不存在**）+ 冒烟（响应体不含姓名与电话）。
- ✅ 已覆盖：「名单不含入场暗号」—— 单测 + 冒烟（响应体不含暗号）。
- ✅ 已覆盖：「已取消的报名不在名单里」—— 单测断言查询的 `where` 里有 `status: { not: "CANCELLED" }`。
- ✅ 已覆盖：「活动不存在」—— 单测（404 `ACTIVITY_NOT_FOUND`，与「名单为空」区分开）。
- ✅ 已覆盖：「未登录不能查看名单」—— 冒烟（401）。

> **30 条 Scenario 全部有覆盖**，没有为了「显得充分」临时补写的临时测试文件。

## 三、异常路径静态审查

| 位置                                                 | catch 里做了什么                                                        | 结论                                                             |
| ---------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `enrollment.service.ts` `toHttpError`                | 只翻译**认识的哨兵码**，不认识的**原样抛出**                            | ✅ 不吞错误 —— 静默兜底成 500 会把真因藏起来                     |
| `enrollment.repository.ts` `$transaction` 外层 catch | 只把唯一约束冲突（`P2002`）翻译成 `ENROLLMENT_DUPLICATED`，其余原样抛出 | ✅ 映射在**事务之外** —— 事务内 catch 住语句错误后事务已 aborted |
| `enrollment.service.ts` `enroll()`                   | 三道门槛（协议 / 紧急联系人 / 重复报名）全在**落库之前**                | ✅ 被拒时报名记录与账号级紧急联系人都不动                        |
| `enrollment.repository.ts` `reasonOf`                | 兜底分支返回 `ACTIVITY_FULL`                                            | ⚠️ 保守兜底 —— 宁可报保守的错，也不放行                          |

- **空 catch**：无。
- **null 兜底**：`current?.enrolledCount ?? 0`、`row.user.avatarUrl`（可空，schema 里是 `nullable`）。
- **空数组**：`listByActivity` 返回空数组时接口返回 `[]`（不是 404）—— 活动存在但没人报名，这是正确的。

## 四、Action Items

1. **[P2] 名单的可见范围目前是「任何登录用户」**（design.md D6）——
   名单只有昵称 / 头像 / 状态 / 时间，没有任何联系方式类信息；
   但它确实向所有登录用户暴露了「谁参加了哪个活动」。
   若产品要收紧，改动只在**可见性判定**，返回结构不用动。
2. **[P2] `AGREEMENT_REQUIRED` 的 HTTP 状态从 400 改成 422** ——
   这是**实现向文档对齐**（错误码表一直写的是 422），属于**收紧**。
   前端若按 `error.code` 分支（项目约定）则无影响；
   若有地方按 HTTP 状态分支，要跟着改。
3. **[P3] 紧急联系人「复用」的快照语义靠「报名记录没有 UPDATE 路径」保证**，
   没有专门的回归测试。加一条 `enrollment.update` 的调用要能被审出来。
4. **[P3] 名额护栏用的是本次读到的 `activity.capacity`** ——
   MVP 没有「改名额」这个动作，所以 `capacity` 不变，这个前提成立。
   若将来支持改名额，护栏要改成子查询（`enrolled_count < capacity` 用同表的列），
   否则会出现「改了名额但护栏还用旧值」。
5. **[P3] 名单接口没有分页** —— 活动名额上限 500，全量返回够用；
   真要限流时改返回结构即可。

## 结论

**无 P0**（规格未被违反、数据未损坏、安全边界未被突破、接口行为与文档相符）。

按 [`pre-archive-qa.md`](../../../harness/conventions/pre-archive-qa.md) 的判定表：
**直接执行归档**，Action Item 全部为 P2 / P3，已写进本报告；
其中第 3、4 条已同步进 `docs/notes/pitfalls.md`（当场记的三条：
lost update / 事务 aborted / 安全默认值是逐字段的），
第 1、2 条移交 `0006b` 与 `0008a`。
