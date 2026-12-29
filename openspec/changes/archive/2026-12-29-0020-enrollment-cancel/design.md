# Design

## Context

现状：报名状态 `Enrollment.status` 的枚举里**早就有** `cancelled`，但**没有任何写路径**——
它只是数据模型里的「预留值」：名单（`listByActivity`）与导出（`listForExport`）都过滤掉它，
「我的报名」（`listByUser`）会带出、前端再过滤。也就是说，取消状态**读侧已支持**，
缺的只是「怎么把一条报名置成 cancelled」。

动机与范围见 `proposal.md`。报名侧的关键正确性护栏（`enrollWithQuota`）已经存在：
一条 `UPDATE enrollment_count = enrollment_count + 1 ... WHERE status NOT IN (...) AND scheduled_at > now AND enrolled_count < capacity`
同语句完成「资格判定 + 占名额」，Postgres `READ COMMITTED` 下天然是 compare-and-swap。
取消侧要**复用同一套护栏思路**，只是方向相反（减一）。

## Goals / Non-Goals

**Goals:**

- 让报名者能在**活动开始前**取消自己的报名，名额**原子地**释放且可被他人复用。
- 满员活动因取消回到可报名时，`FULL` 状态正确回退到 `OPEN`，**不覆盖**「已取消/已下架」。
- 与报名侧共享同一套并发护栏，杜绝双释放 / 漏释放。
- 取消对本人、团长、其他报名者**立即可见**（名单、详情、导出都因读侧过滤而自动生效）。

**Non-Goals:**

- 不做开始后取消（团长审批 / 违约 / 信用分惩罚）——另开 change。
- 不做报名状态机扩展（`confirmed → cancelled` 之外的流转维持现状）。
- 不动「我参与的」口径——取消后该项本就应消失（见 proposal Out of Scope）。
- 不做批量退出、不做取消通知（平台内消息后置 MVP+）。

## Decisions

### D1. 端点形态：`DELETE /enrollments/activities/:activityId`

取消的对象是「某用户对某活动的一次报名」，可识别符是 `(activityId, userId)` 这个自然键
（报名表就是这个主键）。选 `DELETE /enrollments/activities/:activityId`，与报名
`POST /enrollments/activities/:activityId`（创建）**同路径不同方法**，语义对称
（同路径已用于名单的 `GET`，无冲突）。

备选：

- `DELETE /enrollments/:enrollmentId`——需要前端先知道 `enrollmentId`；
  但报名记录 id 是 UUID、前端详情页手里只有 `activityId`，得先多查一次才拿得到 id。
- `POST /enrollments/activities/:activityId/cancel`——把「取消」当 RPC 动词，
  语义上是状态变更而非资源删除；但报名记录本就要保留（状态置 `cancelled`，不是删行），
  `DELETE` 在这里是「取消生效」的惯用表达，且与创建对称。两者都能用，选 `DELETE` 更贴近
  「同资源增删」的 REST 直觉。

### D2. 时间边界沿用「活动开始时刻」`scheduledAt`

「开始前可取消、开始后不可」的边界，直接用活动的 `scheduledAt`，与报名截止口径**完全一致**。

备选：

- **取消一直可用（含开始后）**——开始后再取消会造成「名单里报名了但人没来」的空占，
  且团长已按名单准备、人数有下限；不释放、不许中途退出更简单更稳。MVP 不做。
- **开始前 N 小时截止**——给团长「留 N 小时准备」；但 N 是多少没有依据、
  徒增一条新口径，先不做（记入 Open Questions）。

复用 `scheduledAt` 正好让**取消与报名的准入一条线**：活动被顶成不可报名时，
已经有 `ENROLLMENT_CLOSED`；取消侧用同一时刻，两个接口不会口径打架。

### D3. 名额释放：与报名对称的「带护栏的减一条语句」

取消侧的写作核心与报名侧对称（design D2 的那条 `UPDATE`），只是方向相反：

```sql
UPDATE activity
   SET enrolled_count = enrolled_count - 1
 WHERE id = :id
   AND status NOT IN ('CANCELLED','OFFLINE')  -- 只对「正常」活动释放
   AND scheduled_at > :now                    -- 开始前才允许取消（D2）
   AND enrolled_count > 0                     -- 下限护栏：不会减少成负数
```

> ⚠️ **枚举值以库里为准**：活动的 `ActivityStatus` 是
> `DRAFT/OPEN/FULL/ONGOING/COMPLETED/CANCELLED/OFFLINE` ——
> **没有 `ACTIVE`**。所以「正常活动」写成 `status NOT IN ('CANCELLED','OFFLINE')`
> （与报名侧**字面同款**），满员回退是 `FULL → OPEN`。
> （本节初稿写的 `status IN ('ACTIVE','FULL')` 是不存在的值，已按真实枚举更正。）

**为什么不「先查后写」**：与报名侧同一个理由——`READ COMMITTED` 下并发无效，会 lost update。
一条 `UPDATE ... WHERE enrolled_count > 0` 天然是 CAS：有人并发取消时按新版本重判 `WHERE`，
抢不到的更新 0 行。`enrolled_count > 0` 这条护栏**必须**带——它保证取消永远不会把人数减成负数，
这是与报名侧「`enrolled_count < capacity` 防超占」对称的「防超减」。

#### ⚠️ D3.1 顺序：**先抢取消权、再释放名额**（实现时纠正了初稿）

初稿写的是「先减名额、再把报名置 `cancelled`」。**这个顺序会双释放**：
两个并发的取消请求都读到「报名还没取消」，都减一次名额 ——
`enrolled_count > 0` 护栏挡不住这个（人数 5 → 3，而只取消了一人），
直接违反 proposal 的「不重复释放名额」。

所以实际顺序是：

1. **先 CAS 抢占取消权**：`UPDATE enrollment SET status='CANCELLED'
WHERE activity_id=? AND user_id=? AND status <> 'CANCELLED'` ——
   **只有把报名改成「已取消」成功的那一个请求**才有资格去动名额；
   抢不到的那个拿到 `ENROLLMENT_CANCELLED`（幂等）。
2. 再释放名额（上面那条带护栏的 `UPDATE`）。
3. 再回退 `FULL → OPEN`（**要带 status 护栏** `status='FULL'`，
   否则「并发里活动被取消」会被回退语句悄悄覆盖回去 —— 与 `enrollWithQuota`
   里那个「满员转 full 也要带取消护栏」是同一个坑）。

**取消与状态回退放在同一事务**：事务内任何一步失败都会**整体回滚**
（包括那一步「置为已取消」），所以不会出现「报名已取消但名额没释放」的半截状态。

### D4. 幂等与各种拒绝一律先读后报

`(activityId, userId)` 上同时存在「多次取消」「未报名就取消」「活动已取消仍取消」等情形。
做法是**一次事务内**：

1. 读活动（不存在 → `ACTIVITY_NOT_FOUND`；已取消/下架 → 对应错误）。
2. 读报名（无记录 → `ENROLLMENT_NOT_FOUND`；已 `cancelled` → `ENROLLMENT_CANCELLED`，幂等返回）。
3. 释放名额 + 置 `cancelled` + 回退 `FULL`（D3）。

备选的**纯 CAS 无前置读**方案（只靠 `UPDATE 0 行` 区分所有拒绝）也能做，但
会把「为什么被拒」变成一次事后重读，代码可读性差些；报名侧已经验证过「护栏 + 读原因」
这个组合（`reasonOf`），取消侧沿用同款，保持一致。

### D5. 前端入口：详情页报名成功态 + 二次确认

入口放在活动详情页「用户已经报名过」那个状态（`c-end-activity-detail`），
只有**活动开始前 (scheduledAt > now) 且非发起人**才显示「取消报名」。
点击弹二次确认（uni-app `showModal`），确认后调 `DELETE`，成功后**本地更状态到可报名 / 已取消**并刷新名单。
开始后、活动已取消/下架、报名已取消**一律不显示**（与服务端判定一致，避免注定失败的请求）。

备选：把入口也放「我参与的」列表项里。不做——「我参与的」只显示未取消的报名（0015 口径），
放入口没有载体；且取消是低频操作，详情页足够。

## Risks / Trade-offs

- **[并发取消 + 并发报名的名额一致性]** → 释放用带 `enrolled_count > 0` 护栏的单条 `UPDATE`，
  与报名侧 `enrollWithQuota` 同款 CAS；事务内完成「减一 + 状态 + 回退」，天然原子。
- **[满员回退误覆盖「已取消/已下架」]** → 回退 `FULL→OPEN` 的 `UPDATE` 带
  `status = 'FULL'` 护栏（与 `enrollWithQuota` 的满员转 full 同款）。
- **[并发重复取消双释放名额]** → 先 CAS 抢占取消权、只有赢家才减名额（D3.1）。
- **[数据一致性依赖事务]_在开启事务前已完成 `scheduledAt` 与状态的初判 → 护栏在事务内**
  → 全部判定都放事务里的 `UPDATE ... WHERE`，前置读只用于「区分原因」（同 `reasonOf`），
  判定不作为放行唯一依据。
- **[前端显示与服务端判定口径漂移]** → 前端可见性规则与 D2 同源（`scheduledAt > now`），
  并把「开始后隐藏入口」写进 `c-end-activity-detail` 规格；e2e 覆盖「开始后无入口」。
- **[取消把 activity 的 enrolledCount 减到 0 时遗留 FULL=false 但 OPEN]**
  → 本就不算问题：`OPEN` + 名额空就是「还没报满」的正常态，无需特判。

## Migration Plan

- **数据模型**：`Enrollment.status` 已有 `cancelled` 枚举、`activity.enrolled_count` 是既有列、`ActivityStatus` 枚举含 `FULL`/`OPEN`/`CANCELLED`/`OFFLINE`——**无需任何迁移**。本 change 只加一个写路径 + 一段护栏逻辑。
- **部署**：后端加端点（无 schema 变更）；前端加入口。后端先发，前端后发，二者之间旧前端不显入口、不破坏。
- **回滚**：撤前端入口即可让用户看不到取消（后端端点仍在但无人调用）；后端端点可安全保留（无副作用、可幂等拒绝）。无数据迁移可回滚，风险点仅在并发正确性，由 `enrollWithQuota` 同款护栏兜底。

## Open Questions

- 是否需要「开始前 N 小时截止取消」让团长有稳定准备窗口？（当前 MVP 用 `scheduledAt` 作唯一边界；对应需求的运营诉求可另开 change。）
- 取消是否计入用户信用分 / 违约次数？（MVP 不做，另开 change；本 change 只在规格里保留 `cancelled` 状态，不引入惩罚字段。）
