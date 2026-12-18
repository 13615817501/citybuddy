# API 文档

## 权威来源

**接口的权威来源是 `apps/api` 的代码 + `packages/shared` 的契约**，不是本文档。

本文档只记录**约定**与**索引**；具体字段看 Swagger：`http://localhost:3000/api/docs`。

## 基础约定

| 项         | 约定                                                                  |
| ---------- | --------------------------------------------------------------------- |
| 前缀       | `/api/v1`（破坏性变更走 `/api/v2`）                                   |
| 资源命名   | 小写 kebab-case 复数：`/activities`、`/enrollments`、`/admin/reports` |
| 动词       | 放在方法上，不放在路径里：`POST /activities/{id}/cancel`              |
| 鉴权       | `Authorization: Bearer <accessToken>`                                 |
| 服务间调用 | `X-API-Key: <AI_SERVICE_API_KEY>`                                     |
| 字段命名   | JSON 层 camelCase；数据库层 snake_case                                |
| 分页       | `?page=1&pageSize=20`，pageSize 上限 100                              |

## 响应格式

成功：

```json
{ "data": {}, "meta": { "page": 1, "pageSize": 20, "total": 100 } }
```

失败：

```json
{ "error": { "code": "ACTIVITY_FULL", "message": "活动名额已满" } }
```

## 错误码

见 `packages/shared/src/contracts/common.ts` 的 `ErrorCode`。前端**按 code 分支**，不按 HTTP 状态猜。

| 码                            | HTTP | 含义                                                         |
| ----------------------------- | ---- | ------------------------------------------------------------ |
| `UNAUTHORIZED`                | 401  | 未登录或令牌失效                                             |
| `ROLE_REQUIRED`               | 403  | 角色不匹配 / 无权访问该资源                                  |
| `VALIDATION_ERROR`            | 422  | 参数校验失败                                                 |
| `STORAGE_SERVICE_UNAVAILABLE` | 503  | 对象存储不可用（封面图直传）                                 |
| `WECHAT_AUTH_FAILED`          | 401  | 微信授权凭证无效 / 已过期 / 已用过                           |
| `WECHAT_SERVICE_UNAVAILABLE`  | 503  | 微信授权服务不可用（上游错误或超时）                         |
| `PHONE_IN_USE`                | 422  | 手机号已归属其他账号                                         |
| `PREFERENCE_TAG_INVALID`      | 422  | 偏好标签不在约定集合内（拒绝，不静默丢弃）                   |
| `EMERGENCY_CONTACT_NOT_FOUND` | 404  | 本人尚未填写紧急联系人                                       |
| `ACTIVITY_NOT_FOUND`          | 404  | 活动不存在或已下架                                           |
| `ACTIVITY_FULL`               | 409  | 名额已满                                                     |
| `ACTIVITY_CANCELLED`          | 409  | 活动已取消                                                   |
| `ACTIVITY_OFFLINE`            | 409  | 活动已被强制下架                                             |
| `ACTIVITY_ALREADY_STARTED`    | 422  | 开始时间必须晚于当前时间 / 活动已开始，取消被拒              |
| `ACTIVITY_NOT_HOST`           | 403  | 不是该活动的发起人（资源归属，非角色不匹配）                 |
| `ACTIVITY_NOT_ENROLLED`       | 403  | **未报名**该活动（查看团长联系方式等「仅报名者可见」的资源） |
| `ENROLLMENT_DUPLICATED`       | 409  | 重复报名                                                     |
| `ENROLLMENT_NOT_FOUND`        | 404  | 报名记录不存在                                               |
| `ENROLLMENT_CLOSED`           | 422  | 报名已截止（活动已开始）                                     |
| `AGREEMENT_REQUIRED`          | 422  | 未勾选《线下活动安全免责协议》                               |
| `EMERGENCY_CONTACT_REQUIRED`  | 422  | 缺紧急联系人姓名或电话（`details.missing` 指明缺哪项）       |
| `MODERATION_REJECTED`         | 422  | 内容未通过合规检测                                           |
| `ACTIVITY_NOT_ENDED`          | 422  | 活动尚未结束，不能评价                                       |
| `ACTIVITY_NOT_DRAFT`          | 422  | 该活动不是草稿，不能执行「发布上线」（0007c）                |
| `HOST_NOT_OFFICIAL`           | 422  | 选定的发布身份不是平台登记的官方身份（0007c）                |
| `REVIEW_TARGET_NOT_ENROLLED`  | 422  | 评价目标未报名（含**已取消报名**的人）                       |
| `REVIEW_NOT_FOUND`            | 404  | 评价记录不存在                                               |
| `USER_BANNED`                 | 403  | 账号被封禁                                                   |
| `USER_NOT_FOUND`              | 404  | 用户不存在                                                   |
| `REPORT_NOT_FOUND`            | 404  | 举报记录不存在（运营侧处理时）                               |
| `AI_UNAVAILABLE`              | 503  | AI 服务不可用（通常已降级，不会直接返回）                    |

> **参数校验失败统一 422 / `VALIDATION_ERROR`**（Nest 默认是 400 / `BAD_REQUEST`，
> 与这张表对不上）。前端按 `error.code` 分支，不按 HTTP 状态猜。

## 接口清单

### C 端

| 方法 | 路径                                       | 说明                                                                                                                                                    | 鉴权 |
| ---- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| GET  | `/health`                                  | 健康检查                                                                                                                                                | 否   |
| POST | `/api/v1/auth/login/sms`                   | 手机号验证码登录（C 端；陌生手机号**自动建号**）                                                                                                        | 否   |
| POST | `/api/v1/auth/login/wechat`                | 微信授权登录（首次授权自动建号；**本次提交的偏好与常住区域总是生效** —— 建号时写入、回访时更新）                                                        | 否   |
| POST | `/api/v1/auth/login/admin`                 | **B 端运营登录**（账号 + 密码；账号须具备 `operator`/`admin` 角色，**绝不建号**；「账号不存在」与「密码错」回同一个 401 `INVALID_CREDENTIALS`，防枚举） | 否   |
| GET  | `/api/v1/geo/districts`                    | 可选的行政区划列表（选常住区用）—— **区划字典只有后端这一份**                                                                                           | 否   |
| GET  | `/api/v1/activities`                       | 活动广场列表（**C 端找局页的「转为筛选」也用它** —— 不调 AI 的条件筛选）                                                                                | 是   |
| GET  | `/api/v1/activities/{id}`                  | 活动详情（含团长的评价均分 / 条数与有效信用分）                                                                                                         | 是   |
| POST | `/api/v1/activities`                       | 发起活动（封面图传 `coverKey`，不传 `coverUrl`；团长联系方式选填）                                                                                      | 是   |
| POST | `/api/v1/activities/copywriting`           | AI 帮写文案（失败时返回用户原本的输入）                                                                                                                 | 是   |
| POST | `/api/v1/activities/cover-upload-url`      | 取封面图预签名上传地址（文件直传对象存储，不经后端）                                                                                                    | 是   |
| GET  | `/api/v1/activities/{id}/host-contact`     | 该活动的团长联系方式（**仅该活动的未取消报名者可见**）                                                                                                  | 是   |
| POST | `/api/v1/activities/{id}/cancel`           | 取消活动（仅发起人；活动开始后不可取消）                                                                                                                | 是   |
| POST | `/api/v1/discovery`                        | AI 找局（自然语言）                                                                                                                                     | 是   |
| POST | `/api/v1/enrollments/activities/{id}`      | 报名                                                                                                                                                    | 是   |
| GET  | `/api/v1/enrollments/activities/{id}`      | 按活动列报名人（**不含**紧急联系人）                                                                                                                    | 是   |
| GET  | `/api/v1/enrollments/mine`                 | 我参与的活动                                                                                                                                            | 是   |
| PUT  | `/api/v1/activities/{id}/reviews/{userId}` | 团长评价参加者（重复提交以最新一次覆盖；活动结束后可用）                                                                                                | 是   |
| GET  | `/api/v1/activities/{id}/reviews`          | 我作为团长给出的评价（某个活动）                                                                                                                        | 是   |
| GET  | `/api/v1/users/me`                         | 个人中心：资料 + 有效信用分 + 评价与履约概况                                                                                                            | 是   |
| GET  | `/api/v1/users/me/ratings`                 | 我收到的评价（含短评）                                                                                                                                  | 是   |
| GET  | `/api/v1/users/me/credit-records`          | 我的信用分变动历史（倒序）                                                                                                                              | 是   |
| PUT  | `/api/v1/users/me/preferences`             | 更新我的偏好标签与常住区域（仅本人；没提交的字段保持原值）                                                                                              | 是   |
| GET  | `/api/v1/users/{id}`                       | 他人档案（**只有公开字段**：昵称 / 头像 / 信用分 / 评价汇总）                                                                                           | 是   |
| GET  | `/api/v1/emergency-contacts/me`            | 我的紧急联系人（**仅本人可见**，返回明文）                                                                                                              | 是   |
| PUT  | `/api/v1/emergency-contacts/me`            | 设置 / 更新我的紧急联系人（加密存储，仅本人可写）                                                                                                       | 是   |
| POST | `/api/v1/reports`                          | 提交举报（被举报对象可以是**活动**或**用户**；原因必填）                                                                                                | 是   |

### B 端（operator / admin）

| 方法     | 路径                                         | 说明                                                                                                              |
| -------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| GET      | `/api/v1/admin/dashboard`                    | 看板：日活、发布量、AI 成功率与降级率 **+ 近 30 天趋势 + 品类分布**（0011）                                       |
| GET      | `/api/v1/admin/activities`                   | 活动审核列表（**强制分页**：收 `page` / `pageSize`，返回 `{ list, total }`，0010a）                               |
| POST     | `/api/v1/admin/activities/{id}/offline`      | 强制下架                                                                                                          |
| POST     | `/api/v1/admin/activities/{id}/restore`      | **恢复上架**（0010a；仅限 `OFFLINE` 状态，否则 422 `VALIDATION_ERROR`；恢复时清掉下架原因）                       |
| GET      | `/api/v1/admin/users`                        | 用户列表（**分页**：`page` / `pageSize` / `keyword` → `{ list, total }`）                                         |
| GET      | `/api/v1/admin/users/stats`                  | **用户统计**（0011）：注册用户总数 + 平均信用分（空库平均分为 `null`，**不是 0**）                                |
| POST     | `/api/v1/admin/users/{id}/ban`               | 封禁用户（`until` 可选 = 临时封禁到期时间，ISO）                                                                  |
| POST     | `/api/v1/admin/users/{id}/unban`             | **解封用户**（2026-12-19）：`BANNED` → `ACTIVE`，同时清空 `bannedUntil`；解封后登录/报名/发局自动恢复             |
| POST     | `/api/v1/admin/users/{id}/credit-score`      | 调整信用分（**绝对值** + 原因 + 有效期；过期后回归自动算分）                                                      |
| GET      | `/api/v1/admin/users/{id}/emergency-contact` | 按用户查询紧急联系人（平台可见）                                                                                  |
| GET      | `/api/v1/admin/reports`                      | 举报列表                                                                                                          |
| POST     | `/api/v1/admin/reports/{id}/resolve`         | 处理举报                                                                                                          |
| GET/POST | `/api/v1/admin/sensitive-words`              | 敏感词库（新增 = upsert，**重复提交即恢复启用**）                                                                 |
| PATCH    | `/api/v1/admin/sensitive-words/{id}`         | 停用 / 启用敏感词（**软禁用** `{ enabled }`；停用后立刻不再触发拦截）                                             |
| GET      | `/api/v1/admin/ai-debug`                     | AI 调试台：最近的匹配日志（最近 20 条）                                                                           |
| GET      | `/api/v1/admin/ai-debug/history`             | **匹配记录分页**（0010a）：收 `query` / `page` / `pageSize`，返回 `{ items, total }`（**同 query 只留最新一条**） |
| GET      | `/api/v1/admin/ai-debug/ai-status`           | **AI 微服务连通状态**（0010a）：真实探测 `/health`，返回 `{ available }`（界面据此显示「纯结构化检索」警告条）    |
| POST     | `/api/v1/admin/ai-debug/run`                 | **调试台试跑**（0010a）：输入 Query，返回意图 / 各路召回 / 融合分 / 理由（**只读，无副作用**）                    |
| GET      | `/api/v1/admin/ai-debug/eval`                | **调试台评测快照**（0010a）：最近一份检索评测结果（**读不到返回 `null`**）                                        |
| GET      | `/api/v1/admin/official-hosts`               | 官方发布身份列表（0007c；**被封禁的不返回**）                                                                     |
| POST     | `/api/v1/admin/activities`                   | **发布官方活动**（0007c；`hostId` 必须是官方身份，否则 422 `HOST_NOT_OFFICIAL`；`status` 收 `draft`/`open`）      |
| POST     | `/api/v1/admin/activities/{id}/publish`      | **草稿发布上线**（0007c；非草稿 422 `ACTIVITY_NOT_DRAFT`，开始时间已过 422 `ACTIVITY_ALREADY_STARTED`）           |
| POST     | `/api/v1/admin/activities/cover-upload-url`  | 官方活动的封面图直传地址（与 C 端同款，0007c）                                                                    |
| POST     | `/api/v1/admin/activities/copywriting`       | 官方活动的 AI 帮写（转调 C 端同一套，0007c）                                                                      |
| GET      | `/api/v1/admin/official-activities/stats`    | 官方活动统计（进行中 / 今日新增 / 草稿 / 已满员，0007c）                                                          |

> ⚠️ **0007c：官方内容同样过合规检测，不豁免** —— 官方活动的标题与描述走**与普通活动
> 完全相同**的敏感词与引流检测，命中即 422 `MODERATION_REJECTED`（发布者身份不影响）。
> `isOfficial` 标记由**服务端**强制写入，调用方**传了也会被拒**（`forbidNonWhitelisted`
> 直接 422 `VALIDATION_ERROR`）—— 不留「运营自己标官方」的口子。
> 草稿**不对 C 端可见**（不进广场列表、不进检索结果、不进推荐）。

> ⚠️ **`POST /admin/users/{id}/credit-score` 的入参在 0006c 变过**（破坏性变更）：
>
> | 版本   | 入参                                | 语义                                                 |
> | ------ | ----------------------------------- | ---------------------------------------------------- |
> | 旧     | `{ delta, reason }`                 | **增量**（在原分上加 delta）                         |
> | **新** | `{ score, reason, expiresInDays? }` | **绝对值**（调整到 score）+ **有效期**（默认 30 天） |
>
> 改动的理由：主规格 T1 写的是「按**调整值**变更」与「人工纠偏**在有效期内**优先」，
> 而旧实现是增量、没有有效期、并且**直接改** `users.credit_score` ——
> 直接改会把「自动算分」的位置覆盖掉，「过期后回归自动计算」就永远不可能实现。
> 现在人工调整落 `credit_adjustments`（带 `expiresAt`），有效信用分在读取时判定，
> **过期不需要定时任务**。
>
> ✅ `0007` 起 B 端「用户管理与信用纠偏」页已按**新语义**接入（绝对值 + 原因 + 有效期）。

> ⚠️ **0007 起的三处行为变化**：
>
> 1. **敏感词库真的生效了** —— `sensitive_words` 表里启用中的词会与代码内置的
>    保底词表**合并**参与发局文案检测（单独出现即拦）。此前这张表是「死控件」：
>    接口能写、规则层不读。词库读取失败时降级为只查静态保底词表，**不阻断发局**。
> 2. **C 端接口限定 `member`/`host` 角色** —— 7 个 C 端控制器加了类级
>    `@Roles("member","host")`，仅有 `operator` 角色的账号调 C 端接口会拿
>    403 `ROLE_REQUIRED`（`account-and-identity` A2 的「运营账号不可用于 C 端」）。
>    `auth` / `geo` / `health` 是 `@Public()`，不受影响；`RolesGuard` 现在也认
>    `@Public()`（此前类级 `@Roles` 会误伤同控制器里的公开方法）。
> 3. **`GET /admin/users` 的 `phone` 返回掩码**（`138****8000`）—— 此前返回的是
>    密文（运营看到乱码）；`keyword` 是**完整手机号**时按 `phone_hash` 摘要精确
>    匹配（密文随机 IV，`contains` 永远匹配不上），否则按昵称模糊搜。
>    ⚠️ **手机号只有两种形态**（2026-12-19）：有号必掩码、其余一律 `-`
>    （没有手机号的微信登录 / 解密失败）。此前混着 `****` 与 `—`，
>    运营会以为「有的号打了码、有的没打」。
> 4. **`GET /admin/users` 已分页**（2026-12-19）—— 响应是 **`{ list, total }`**，
>    `total` 是**过滤后**的总数；`page` 从 1 起、`pageSize` 默认 20（上限 100），
>    越界值夹回合法区间（脏查询串不让接口 500）。
>    ⚠️ **这是破坏性变更**（此前是裸数组）—— 外部消费方需同步改。
> 5. **`POST /admin/users/{id}/unban`**（2026-12-19）—— 解封。
>    此前**只有封禁没有解封**，运营封错一个人就永远回不来（只能改库）。
>    解封会**同时**把 `status` 改回 `ACTIVE` 并**清空 `bannedUntil`** ——
>    留着到期时间的话，令牌校验仍会按「封禁中」处理这个账号。
>    ⚠️ **临时封禁会自己到期**：登录与令牌校验用**同一份**判定
>    （`status === BANNED` 且 `bannedUntil` 在未来）；两处口径不一致时
>    会出现「令牌能用了、登录还进不去」的半封禁状态。

> ⚠️ **0010a：调试台试跑是**只读**的** —— `POST /admin/ai-debug/run` 走的是**与 C 端
> `/discovery` 同一个 `match()`**（同一份检索与排序代码，保证「调试台看到的 = 用户
> 看到的」），但**刻意不产生任何副作用**：
>
> | 环节            | C 端 `/discovery` | 调试台试跑           |
> | --------------- | ----------------- | -------------------- |
> | 限流闸          | 调                | **不调**             |
> | 用户上下文      | 常住城市 + 偏好   | **不取**（默认城市） |
> | 写 `match_logs` | 写                | **不写**             |
>
> 不写日志是硬要求：调试台不是「用户的一次匹配」，写进去会污染看板的 AI 成功率 /
> 降级率口径（需求 T6）。**检索算法本身一行未改** —— 本轮不加通道、不改 RRF、
> 不改结构过滤语义。
>
> 返回的明细里有几处**如实标注**（不编数字）：
>
> - **通道只有两路**（稀疏 BM25 / 稠密向量）—— 结构过滤是**候选集约束**，
>   不参与打分，所以它不是「第三路」，页面单独标注；
> - **通道缺席**（`available: false` + `unavailableReason`）—— 查询向量化失败时
>   稠密通道缺席，显示为「缺席」而不是空列表或 0 分；
> - **理由来源三态**（`llm` / `rules` / `unknown`）—— `unknown` 表示「来自 AI 服务
>   但该批已降级、逐条来源不可分」，不把规则文案冒充成 AI 解释；
> - **被排除的候选带原因**（超出预算 / 区域不符 / 类别不符 / 已满员 / 时间已过 …）。
>
> `GET /admin/ai-debug/eval` 读 `evals/results/` 下最新的一份检索评测产物，
> **读不到返回 `null`**（部署镜像里没有 `evals/` 是正常情况）—— 前端整块不显示，
> 不返回 0、不抛 500。

> ⚠️ **0011：看板的聚合字段（`GET /admin/dashboard`）**
>
> 响应**新增**两个字段（**additive**：既有 11 个标量一个没改、不改名、不删，
> 旧消费方不受影响）：
>
> | 字段                   | 形状                                          | 口径                                                                                                        |
> | ---------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
> | `trend`                | `{ date, matchUsers, publishedActivities }[]` | **恒 30 项**（近 30 天，含当日，按日升序）；`date` 是**东八区日历日**（`YYYY-MM-DD`）；无数据的日期计 **0** |
> | `categoryDistribution` | `{ category, count }[]`                       | **全量活动**按品类分组；各品类 `count` 之和 = 活动总数                                                      |
>
> ```jsonc
> {
>   // …既有 11 个标量不变…
>   "trend": [
>     { "date": "2026-11-19", "matchUsers": 4, "publishedActivities": 1 },
>     // …共 30 项，按日升序…
>     { "date": "2026-12-18", "matchUsers": 7, "publishedActivities": 3 },
>   ],
>   "categoryDistribution": [
>     { "category": "SPORTS", "count": 12 },
>     { "category": "FOOD", "count": 6 },
>   ],
> }
> ```
>
> ⚠️ **日界是东八区**（与看板既有「今日」同一套日界）—— CI 在 UTC、本地在 UTC+8，
> 同一个「近 30 天」在两个环境里必须是同一个意思。
>
> ⚠️ **补零在后端**：契约保证 `trend` 恒 30 项，**前端只管渲染** ——
> 两端各补一遍迟早不一致（前端按本地时区补、后端按 UTC 补 → 差一天）。
>
> ⚠️ **`trend.matchUsers` 与 DAU 同口径**：匿名匹配（`userId = null`）**不算一个人**；
> 同一用户当天匹配多次**只算 1 个**。
>
> **`GET /admin/users/stats`（0011）**：
>
> ```json
> { "totalUsers": 128, "averageCreditScore": 72.5 }
> ```
>
> - `averageCreditScore` 是 `users.credit_score` 列的均值 —— 那是**系统自动算分**的值，
>   **不含人工纠偏**（纠偏是「绝对值 + 有效期」的逐条覆盖，落在另一张表里）；
> - **空库时是 `null`，不是 `0`** —— `null` = 「还没有用户、算不出平均分」，
>   `0` = 「平均分真的是 0」。前端据此显示无数据占位，不显示「平均 0 分」。
>
> ⚠️ **独立端点，不并进 `GET /admin/users`** —— 把裸数组改成 `{ list, total }` 是
> 破坏性变更，而用户列表迟早要分页（主规格「B 端列表强制分页」的既有欠账），
> 那时响应形状反正要改；现在把 stats 塞进去等于提前撞车。

### AI 微服务（apps/ai-service，服务间调用）

| 方法 | 路径                            | 说明                     |
| ---- | ------------------------------- | ------------------------ |
| POST | `/api/v1/discovery`             | 自然语言找局             |
| POST | `/api/v1/discovery/copywriting` | AI 帮写活动文案          |
| POST | `/api/v1/moderation/text`       | 文案合规判定             |
| POST | `/api/v1/moderation/image`      | 封面图合规判定（多模态） |
| GET  | `/health`                       | 健康检查                 |

## 偏好与常住区域（0008a-1）

C 端的「选常住区 / 改偏好」落在两个端点上：

| 端点                               | 作用                                               | 鉴权 |
| ---------------------------------- | -------------------------------------------------- | ---- |
| `GET /api/v1/geo/districts`        | 可选的行政区划列表（城市 + 区域，扁平）—— **公开** | 否   |
| `PUT /api/v1/users/me/preferences` | 更新**本人**的偏好标签与常住区域                   | 是   |

### 区划字典只有一份

字典的唯一事实源是后端的 `apps/api/src/common/geo/districts.ts`（GB/T 2260，上海 + 16 区）。
**前端不复制、不硬编码区名** —— 两份字典会漂移（「临港」归 `310115` 这类约定就查不出来了）。

> `0009a` 让 `@citybuddy/shared` 产出 JS / `.d.ts` 之后，字典可以搬进 shared、这个端点再撤掉。

### 「没提交」与「提交了空」是两件事

`PUT /users/me/preferences` 与 `POST /auth/login/wechat` **同一套语义**：

| 请求体                               | 效果                                                 |
| ------------------------------------ | ---------------------------------------------------- |
| 不带 `preferenceTags`                | 偏好**保持原值**                                     |
| `preferenceTags: []`                 | **清空**偏好                                         |
| 不带区域编码                         | 区域**保持原值**                                     |
| `preferenceTags: ["不在集合内的值"]` | **422 `PREFERENCE_TAG_INVALID`**（拒绝，不静默丢弃） |
| 区域编码无法识别                     | **422 `VALIDATION_ERROR`**                           |

### 登录时提交的偏好与常住区域**总是**生效

`POST /auth/login/wechat` 的建号与回访两个分支语义一致：
**提交了就写，没提交就保持原值**。
⚠️ `0004a` 时不是这样（`update` 分支不写这些字段）——
那会让「改了常住区再授权一次」的新值被**静默丢弃**（系统收下了、没报错、也没生效）。

## C 端广场页与详情页（0008b）

C 端的「活动广场」（设计稿 C02）与「活动详情」（设计稿 C05）**没有新增任何端点**，
本模块**纯前端**（不动 `apps/api`、不改契约、无迁移）：

| 端点                                       | 页面上的哪一处                         | 鉴权 |
| ------------------------------------------ | -------------------------------------- | ---- |
| `GET /api/v1/activities`                   | 广场列表（分页 + 类目筛选）            | 是   |
| `GET /api/v1/activities/{id}`              | 详情页的主体                           | 是   |
| `GET /api/v1/enrollments/activities/{id}`  | 详情页的「同行伙伴席位」名单           | 是   |
| `POST /api/v1/enrollments/activities/{id}` | 详情页的「立即确认报名」               | 是   |
| `GET /api/v1/emergency-contacts/me`        | 报名表单「账号上已存紧急联系人」的判断 | 是   |

### ⚠️ 活动详情与报名人名单带的**新增字段**（0008b 验收后补的一轮）

**全是加法**（旧客户端不受影响）：

| 字段                | 在哪                     | 来自                                   | 为什么有它                                             |
| ------------------- | ------------------------ | -------------------------------------- | ------------------------------------------------------ |
| `hostAvatarUrl`     | `ActivityDto`            | `users.avatar_url`                     | 详情页显示团长的**头像照片**（没上传过就是 null）      |
| `venueNotes`        | `ActivityDto` / 发局请求 | `activities.venue_notes`（团长写）     | 详情页位置行下方的**场地设施说明**                     |
| `equipmentNotes`    | `ActivityDto` / 发局请求 | `activities.equipment_notes`（团长写） | 详情页「**装备自备与提供清单**」区块                   |
| `meetingFeature`    | `ActivityDto` / 发局请求 | `activities.meeting_feature`（团长写） | 详情页与报名成功页的「**集合特征与指引**」里的集合特征 |
| `creditScore`       | `ActivityParticipantDto` | `users.credit_score`                   | 席位格子里「**信用分 96**」                            |
| `preferenceSubTags` | `ActivityParticipantDto` | `users.preference_sub_tags`            | 席位格子里「**信用94 · 新手友好**」的后半截            |

⚠️ **`venueNotes` / `equipmentNotes` / `meetingFeature` 是可空的** —— 团长没写就是 `null`，
C 端**不显示那一行 / 不渲染那个区块**（**不编**）；集合特征那一栏改为显示**占位说明**
（告诉用户这一栏该填什么），**不编造**一句相认暗号。

⚠️ **报名人名单仍然「装不下」紧急联系人** —— 契约里没有那类字段
（`packages/shared/test/enrollment.spec.ts` 有护栏盯着）。

⚠️ **集合特征（`meetingFeature`）是活动级字段，不是报名级** —— 它写在 `activities` 上，
详情页与报名成功页都展示；报名记录里**没有任何「相认类」字段**（旧的入场暗号已整套删除）。

### ⚠️ 两套状态过滤口径**不一样**

| 端点                   | 过滤                                                                           |
| ---------------------- | ------------------------------------------------------------------------------ |
| `GET /activities`      | ✅ **后端已过滤**：`status IN (OPEN, FULL)` 且 `endsAt > now`                  |
| `GET /activities/{id}` | ❌ **后端不过滤** —— `findById` 直接查，已取消 / 已下架 / 已结束**照样查得到** |

→ **详情页必须自己判断状态**（C 端：`utils/activity-view.ts` 的 `activityJoinability`）。
广场列表虽然后端已过滤，C 端**仍然再过滤一遍**（同一个纯函数 `isListableActivity`）——
「已下架活动不显示」是验收信号，值得有一道**在前端看得见、测得到**的守卫。

⚠️ `ActivityDto` **没有 `endsAt`**（后端落库了 `ends_at` 却不返回），
C 端按 `scheduledAt + durationMinutes` 自己算（与后端同一条算式）。

### ⚠️ `GET /emergency-contacts/me` 的 404 **不是失败**

账号上**没存过**紧急联系人时，后端返回 `EMERGENCY_CONTACT_NOT_FOUND`（404）——
意思是「还没填过」，**不是**「请求失败」。
→ C 端把它翻译成「没存过」（表单要填），**不**翻译成「加载失败」。

### 报名失败有 **10 个错误码**，前端按码分支

见上面的[错误码](#错误码)表。C 端在 `utils/activity-view.ts` 的
`enrollmentErrorMessage` 里**逐码给一句独立话术**（不统一报「报名失败」）。

## C 端找局页（0008a-2）

C 端的「AI 智能寻局」页（设计稿 C03）只用到**两个已有端点**，本模块**没有新增任何端点**：

| 端点                     | 页面上的哪一处                                                    | 鉴权 |
| ------------------------ | ----------------------------------------------------------------- | ---- |
| `POST /api/v1/discovery` | 「全城寻局」—— 自然语言匹配，出活动、契合度、理由、意图与降级标记 | 是   |
| `GET /api/v1/activities` | 「转为筛选」—— **不调 AI** 的普通条件筛选（类目 + 城市 + 日期）   | 是   |

### 页面只显示后端给的数据

`POST /discovery` 的响应里**没有**的东西，C 端**一律不显示**（不靠前端补、不靠改契约补）：

| 设计稿画了         | 响应里有吗                  | 页面上的处置   |
| ------------------ | --------------------------- | -------------- |
| 距离「1.5km」      | ❌ 无距离字段               | 不显示         |
| 「难度: 入门友好」 | ❌ `intent` 无难度维度      | 不显示         |
| 3 条结构化理由     | ⚠️ 只有一句 `matchReason`   | 原样渲染那一句 |
| 团长头像           | ❌ `ActivityDto` 无头像字段 | 昵称首字徽章   |
| 履约率 / 成局次数  | ❌ 无字段                   | 不显示         |

### 「转为筛选」只传**有值的**参数

`GET /activities` 的 `date` 有 `YYYY-MM-DD` 的正则校验，而 `uni.request`
会把值为 `undefined` 的参数**序列化成字符串 `"undefined"`** → 后端 422「请求参数不合法」。
→ 前端发请求前**必须把空值剔掉**（`apps/app/src/utils/discovery-view.ts` 的 `activityFilterParams`）。

### 初始检索词读的是**服务端的细分标签**

`GET /users/me` 的 `preferenceSubTags`（用户真正勾的那几个）→ 拼成找局页的初始检索词。
⚠️ **不按 `preferenceTags`（类目）反推** —— 一个类目对应多个细分标签，
反推会把「点了 1 个」摊成「4 个都选中」。

## 紧急联系人（加密 + 可见性）

紧急联系人**只对本人与平台可见**（PRD 硬约束）。落到实现上是三件事：

| 层             | 做法                                                                                                                                                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **存储**       | 姓名与电话都是**密文**（`v1.` 前缀）；紧急联系人用自己的 HKDF 子密钥                                                                                                                                                                                     |
| **明文出口**   | 紧急联系人的只有两个：`GET /emergency-contacts/me`（本人）、`GET /admin/users/{id}/emergency-contact`（平台）。**团长联系方式是另一个独立的数据域**（自己的子密钥），它的明文出口只有一个：`GET /activities/{id}/host-contact`（见「团长联系方式」一节） |
| **报名记录里** | 电话**恒为掩码** `******`；姓名**只在本人视角**返回，其它视角为 `null`                                                                                                                                                                                   |

> **报名名单拿不到紧急联系人**：报名记录的映射函数默认不带姓名
> （安全默认值），所以「按活动列报名人」的接口**不改代码**也看不到它。

## 报名（0006a）

### 报名资格：什么时候能报

`POST /api/v1/enrollments/activities/{id}` 报名时，四道门槛依次判：

| 门槛           | 判定依据                                   | 拒绝时的错误码                                  |
| -------------- | ------------------------------------------ | ----------------------------------------------- |
| **免责协议**   | `agreementAccepted` 必须是 `true`          | `AGREEMENT_REQUIRED` (422)                      |
| **紧急联系人** | 见下                                       | `EMERGENCY_CONTACT_REQUIRED` (422)              |
| **活动状态**   | 库里存的 `status` 不是 `CANCELLED/OFFLINE` | `ACTIVITY_CANCELLED` / `ACTIVITY_OFFLINE` (409) |
| **报名截止**   | **活动的开始时刻**还没到                   | `ENROLLMENT_CLOSED` (422)                       |
| **名额**       | 已报名人数 < 名额上限                      | `ACTIVITY_FULL` (409)                           |

> ⚠️ **截止按「活动的开始时刻」判，不按活动状态判** ——
> 活动状态不落库（「进行中 / 已结束」是读取时算出来的），
> 按状态判等于没判。边界与「活动开始后不可取消」完全一致：
> **恰好等于开始时刻**就算已开始。

被拒的报名**不产生报名记录**，也**不改动**账号上已保存的紧急联系人。

### 紧急联系人：必填，但不必重填

| 请求里带了什么 | 行为                                                      |
| -------------- | --------------------------------------------------------- |
| 两个都带       | 用本次填的，并**以本次为准**更新账号上已保存的            |
| 两个都不带     | **复用**账号上已保存的；账号上也没存过 → 拒绝并指明缺失项 |
| **只带一个**   | **拒绝**并指明缺的是哪一个（`details.missing`）           |

> ⚠️ **只给一个不成立**：拼出来的是「新名字 + 旧电话」这种半新半旧的联系人 ——
> 真出事时打过去的是旧号码，界面上显示的却是新名字。
> 宁可让用户重填两个字段，也不要给一个说不清来源的联系人。

复用时写进报名记录的是**报名当时的那一份**（快照）——
事后改账号上的联系人，不改历史报名记录。

### 名额是原子的

「校验剩余名额」与「占用名额」是**同一条带护栏的语句**
（护栏 = 活动未取消 / 未下架 / 未开始 / 名额未满），
所以同时到达的多个请求**只接受一个**，报名人数不会超占。

### 报名人名单

`GET /api/v1/enrollments/activities/{id}` →

```json
[
  {
    "userId": "…",
    "userNickname": "搭子",
    "userAvatarUrl": null,
    "status": "pending",
    "createdAt": "…"
  }
]
```

- **不含**紧急联系人姓名 / 电话（紧急联系人只对本人与平台可见）；
- **已取消的报名不在名单里**（名单是「当前参加的人」，不是报名历史）；
- 活动不存在 → 404 `ACTIVITY_NOT_FOUND`（与「名单为空」区分开）。

## 封面图直传（对象存储）

发局带封面图分三步，**文件不经过业务后端**（大文件流经后端会打爆带宽）：

1. `POST /api/v1/activities/cover-upload-url`
   请求 `{ fileName, contentType, size }` → 响应 `{ uploadUrl, coverKey, coverUrl, expiresIn }`
2. 客户端 `PUT uploadUrl` 上传文件 —— **必须原样带上 `contentType`**
   （它被签进了 SigV4 签名里，带错了会被对象存储拒绝；类型限制就落在这一层）
3. `POST /api/v1/activities` 时带上 `coverKey`（**不是 `coverUrl`** ——
   客户端不自己指定封面图地址，后端由 key 派生）

本地环境（`docker-compose.yml` 的 `cb-minio`）：

| 项       | 值                                |
| -------- | --------------------------------- |
| 端点     | `http://localhost:9000`           |
| 控制台   | `http://localhost:9001`           |
| 桶名     | `citybuddy`                       |
| 公开前缀 | `http://localhost:9000/citybuddy` |

> 换部署地址（域名 / CDN）时**只改 `S3_PUBLIC_BASE_URL`** ——
> 库里存的是对象 key，封面图地址是读取时现算的，不用回填数据。

### ⚠️ 封面图 key 的**归属校验**（0008c-1）

发局时带回的 `coverKey` 必须**是本次登录用户自己签发过的**：

| 层           | 做法                                                            |
| ------------ | --------------------------------------------------------------- |
| **签发时**   | `cover-upload-url` 把 `(coverKey, userId)` 记进 `cover_uploads` |
| **发局时**   | 查这个 key 在不在、属不属于当前用户；**查无此 key 也不通过**    |
| **不通过时** | 422 `VALIDATION_ERROR`「封面图对象标识不合法」，活动不落库      |

> ⚠️ **key 的格式里带不出归属**（`activities/{yyyy}/{mm}/{uuid}.{ext}`，uuid 是随机的）
> → 必须另存一份映射。**没有**把用户 id 编进 key —— 那会改 key 格式
> （已有活动的 `cover_key` 全废、对象存储里的旧对象成孤儿），
> 而且 key 会出现在公开的 `coverUrl` 里。

## 团长联系方式（0008c-1）

团长在发局时**自填一个手机号**（选填）作为该活动的联系方式。它会被展示给
**该活动的报名者** —— 供双方线下自行联系。

| 层                 | 做法                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------- |
| **存储**           | `activities.host_contact_phone` 存**密文**（`v1.` 前缀）；**可空**                          |
| **密钥**           | **独立的 HKDF 派生域**（`citybuddy.host-contact.v1`）——与账号手机号、紧急联系人各一把子密钥 |
| **明文出口**       | **只有一个**：`GET /activities/{id}/host-contact`                                           |
| **不在活动详情里** | 详情接口对**所有登录用户**开放 —— 放进去就等于发给未报名者                                  |
| **可见性**         | **仅该活动的未取消报名者**；未报名 → 403 `ACTIVITY_NOT_ENROLLED`                            |
| **解密失败**       | 降级成 `phone: null` + 记 error 日志，**不是 500**（密钥轮换是运维事件）                    |

> ⚠️ **团长手机号不进合规规则层** —— 规则层里有手机号形态的检测规则
> （`matchSensitiveWords` 命中 `1[3-9]\d{9}`），它若也过那一层，
> **每个合法号码都会被当成「引流内容」拒掉**。
> 它有自己的字段与自己的格式校验（`PhoneSchema`）。

> ⚠️ **发局时的经纬度可省略** —— 本期地理粒度只到行政区划（PRD §4.1），
> 且**没有任何查询读这两列** → 强制必填等于逼前端编数据。

## 举报（0008c-1）

`POST /api/v1/reports` —— 用户提交举报（**运营侧的处理**在 `admin` 模块，
那边已有 `GET /admin/reports` 与 `POST /admin/reports/:id/resolve`）。

| 项         | 说明                                                           |
| ---------- | -------------------------------------------------------------- |
| **对象**   | `targetType` = `activity`（举报活动）或 `user`（**举报团长**） |
| **原因**   | 必填，1–500 字                                                 |
| **受理**   | 以待处理状态写入，运营后台可见                                 |
| **不存在** | 404（活动 → `ACTIVITY_NOT_FOUND`，用户 → `USER_NOT_FOUND`）    |

> ⚠️ **举报人身份不外泄**：C 端**只有提交，没有查询** —— 举报列表在 `admin` 侧，
> 受类级 `@Roles("operator", "admin")` 守卫保护。

> ⚠️ **`target_id` 本身不带外键** —— 被举报对象可能是活动**也可能是用户**，
> 一个列挂不了两个外键。真正的外键在 `target_activity_id` 与 `target_user_id` 两列上。
> （⚠️ 此前 `target_id` 挂着指向 `activities` 的**伪外键**，
> 那会让 `target_type='USER'` 的举报**必然违反外键** —— 而「联系方式被滥用 →
> 举报团长 → 可封禁」正需要举报**用户**。0008c-1 已拆开。）

## 内容合规与 AI 帮写（0005b）

### 发局前的合规检测

`POST /api/v1/activities` 在**落库之前**跑两层判定，命中即拒（422 `MODERATION_REJECTED`），
**被拒绝的活动不会被创建**：

| 层         | 在哪跑       | 判什么                                                                                                                 | 不可用时                     |
| ---------- | ------------ | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| **规则层** | 业务后端本地 | 硬违规词（赌博 / 招嫖 / 毒品…）、联系方式形态（微信号 / QQ / 手机号 / 邮箱 / 网址）、引流组合（`加微信`、`扫码进群`…） | **不会不可用**（纯本地匹配） |
| **语义层** | AI 服务      | 规则层抓不到的变体；封面图另走**视觉模型**判二维码 / 微信号 / 黄赌毒                                                   | 放行并记录降级（`degraded`） |

- **规则层命中就短路**，不再调模型（省钱也省时间）；
- **误伤控制**：孤立的「微信」**不拦**（「活动结束后在微信群里通知集合」是正常描述），
  只有「引流词 + 联系方式形态」或「引流词 + 引流动作邻近」才拦；
- **封面图按内容判定**：发局时把图片从对象存储**读回**，用文件头（magic bytes）
  校验真实类型 —— 扩展名不能信（客户端可以把违规内容改名成 `.jpg` 直传）。
- **团长自填的三个自由文本字段只过规则层**（0006b）：`venueNotes`（场地设施说明）、
  `equipmentNotes`（装备清单）、`meetingFeature`（集合特征）都会被展示给**其他用户**，
  团长在里面写微信号 / 手机号就等于用平台自己的版面给站外引流
  —— 撞 PRD §6「绝对禁止明文展示个人微信号或二维码」。命中即拒
  （422 `MODERATION_REJECTED`，`details.field` 指明是哪一项），**活动不落库**。
  ⚠️ `venueNotes` / `equipmentNotes` 是 `0008b` 加的、当时漏了这道检查 ——
  老字段不是绕过风控的后门，已一并补齐（0006b）。
  它们**不进 AI 语义层**：语义层判的是招嫖 / 赌博的绕词变体，
  对这几个 200 字以内的短字段收益低，而走语义层要改 ai-service 的契约与 prompt 版本
  —— 那是 `0008c` 的事。

### AI 帮写

`POST /api/v1/activities/copywriting` → `{ title, description, tags, engine, degraded }`。

| `engine`   | 含义                                                       | 前端该做什么                         |
| ---------- | ---------------------------------------------------------- | ------------------------------------ |
| `ai`       | 模型生成的文案                                             | 填进表单，允许用户改                 |
| `fallback` | **帮写失败**，返回的是**用户自己的输入**（不是编造的文案） | 提示「生成失败」，保留用户已写的内容 |

> 帮写出来的文案**也会过一遍规则层** —— 帮写出一段带微信号的文案比出不来文案更糟
> （用户不会读规则层的结论，他只读文案）。

> 新增接口时同步更新本表，并确保 Swagger 注解完整（`pnpm --filter @citybuddy/api codegen`）。
