# Design：发局与状态流转（0005a-publish-and-status）

> 行为规格见 [`specs/activity-publishing/spec.md`](specs/activity-publishing/spec.md)；
> 动机与范围见 [`proposal.md`](proposal.md)。本文件只讲**怎么实现**与**为什么这么选**。

## Context

开工前实测到的现状（决定了下面的做法）：

- **`activities.status` 落库是 `DRAFT/OPEN/FULL/CANCELLED/OFFLINE`**（`apps/api/prisma/schema.prisma` 的
  `enum ActivityStatus` 共 7 个值，但 `ONGOING` / `COMPLETED` **从来没有被写入过**）。
  `ActivityStatus` 契约（`packages/shared/src/contracts/activity.ts`）里明明有 `ongoing` / `completed`，
  实际从没出现在任何接口响应里 —— **P5 完全没有实现**。
- **广场列表会把已结束的活动排在最前面**：`activity.repository.ts` 的 `findMany` 只按
  `status in (OPEN, FULL)` 过滤，排序是 `scheduledAt asc` —— 过去的活动排在最前。
- **`cancel()` 已经实现**（`activity.service.ts:132`）：非发起人 → 403、已取消 → 拒绝。
  但**没有时间边界**（活动开始后也能取消），而且
  `this.repository.cancel(id)` **漏传了 `reason`** —— `CancelActivityDto.reason` 被丢掉了
  （`activity.repository.ts:124` 的 `cancel(id, reason?)` 形参根本没人用）。
- **service 层的错误码与 `docs/api/README.md` 的错误码表对不上**：
  `create()` 与 `cancel()` 都抛 `BadRequestException`（**400**），
  而错误码表写的是 `VALIDATION_ERROR` → **422**、`ACTIVITY_CANCELLED` → **409**。
  0004a 只把**框架层**的校验失败改成了 422，**service 层抛的那几个没跟着改**。
- **`activities.cover_url` 至今全为 null**（`prisma/seed.ts` 里没有任何封面图），
  **没有任何写入路径** —— 封面图是缺口台账③。
- **对象存储在本地已经就绪**：`docker-compose.yml` 里有 `cb-minio` 容器，
  `.env` 里有 `S3_ENDPOINT` / `S3_REGION` / `S3_ACCESS_KEY` / `S3_SECRET_KEY` / `S3_BUCKET` /
  `S3_FORCE_PATH_STYLE`；`infra/docker/README.md` 记录了
  「MinIO 与 AWS SDK 的兼容性已在本地实测通过（`create_bucket` / `put_object` / **预签名 URL** 均正常）」。
  但 **`apps/api` 一行 S3 代码都没有**，`envSchema` 里也没有 S3 变量。
- **AI 找局链路已经自带时间可见性**：`discovery/retrieval/retrieval.service.ts:271` 的
  `isVisible()` 判 `status === "OPEN" && scheduledAt >= now` —— 那边不需要本 change 操心。
- **`apps/app` 与 `apps/admin` 尚未引用 `packages/api-client`**（C 端发局页在 `0008c` 才建）
  —— 本 change 可以把发局契约直接切到最终形态。

## Goals / Non-Goals

**Goals:**

- 活动状态**永远正确**，且**不依赖任何后台任务**（停机期间也正确）
- 广场列表只给用户「现在还去得上的」活动
- 发局的非法输入**说得清是哪一项**，且错误码与 `docs/api/README.md` 的表对齐
- 取消规则有边界（谁取消、什么时候能取消、取消原因去哪了）
- 封面图有一条**不经过业务后端**的上传通道，且换部署地址不用改库

**Non-Goals（设计层面的边界，范围清单见 proposal）:**

- 不做内容合规检测（0005b）、不做 AI 帮写（0005b）
- 不做满员判定与报名（0006a）
- 不动 AI 找局的候选可见性（`isVisible()` 已有的口径保持原样）
- 不做 B 端下架（0007）、不做 C 端页面（0008c）、不做对象存储部署形态（0009a）
- 不做图片处理（裁剪 / 压缩 / 转格式）—— 客户端上传前自己压
- 不做用户头像上传（本期通道按可复用设计，但契约只覆盖活动封面图）

## Decisions

### D1：状态判定 —— 读取时惰性计算，`ongoing`/`completed` 不落库

**问题**：`ONGOING` / `COMPLETED` 是时间的函数，不是用户操作的结果。要让它「自动流转」，
最直觉的做法是加一个定时任务刷状态 —— 但主规格 P5 的 Scenario 明写
「系统在活动开始后的一段时间内未运行任何后台任务 → 活动状态仍按当前时间正确判定」，
定时任务直接违背规格。

**方案**：把判定放进**读取路径**。`toActivity()`（`activity.service.ts:19`，Repository 边界的映射函数）
拿到行之后，用「当前时间 vs 活动的起止时刻」算出一个**对外状态**：

```
对外状态 =
  库里是 CANCELLED / OFFLINE  →  原样（cancelled / offline）   // 人为决定的，不随时间变
  否则 now >= endsAt           →  completed                    // 时间算出来的
  否则 now >= scheduledAt      →  ongoing
  否则                          →  库里那个值（draft / open / full）
```

**优先级顺序是刻意的**：已取消 / 已下架**盖过**时间判定 —— 活动在开始前被取消了，
到点后它仍然是「已取消」，不是「已结束」。这条写进了规格
（「已取消的状态优先于时间判定」）。

**为什么判定放在 `toActivity()` 而不是 Repository 的 SQL 里**：
`toActivity()` 是**所有**对外读路径的必经之处（列表、详情、取消后返回），
改一处就三处生效；而在 SQL 里算就得在每条查询里复制一遍判定逻辑，
「广场列表算一种、详情算另一种」正是这类 bug 的温床。

**备选方案对比**

| 方案                                            | 结论     | 理由                                                                                   |
| ----------------------------------------------- | -------- | -------------------------------------------------------------------------------------- |
| A. 定时任务把 `status` 刷成 `ONGOING/COMPLETED` | 不采纳   | **违背 P5 明文要求**；停机期间状态错；多实例部署要处理并发写                           |
| B. 用数据库表达式算（`CASE WHEN` + raw SQL）    | 不采纳   | 每条查询都要复制一遍判定；`$queryRaw` 还要手写 JOIN 取团长信息，丢掉 Prisma 的类型安全 |
| C. 惰性判定，状态在映射边界算                   | **采用** | 一处实现、处处生效；天然满足「不依赖定时任务」；纯函数、易测                           |

**但「已结束的活动不进列表」这条过滤必须落在 SQL 里**（否则要全量捞回来再在内存里滤，
分页就错了）。SQL 需要能比较「当前时间 vs 活动结束时刻」，而 Prisma 表达式
**不支持「列 + 列」**（`scheduled_at + duration_minutes` 写不出来）⇒ 见 D2。

### D2：数据模型 —— 新增 `ends_at`（结束时刻）与 `cover_key`（对象 key）

**模型变化**

| 模型         | 变化                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------- |
| `activities` | 加 `endsAt DateTime @map("ends_at")` —— 活动结束时刻 = `scheduled_at + duration_minutes` |
| `activities` | 加 `coverKey String? @map("cover_key") @db.VarChar(300)` —— 对象存储的对象 key           |
| `activities` | 加索引 `@@index([status, ends_at])`（列表过滤走这条）                                    |
| `activities` | `coverUrl` 列**保留并继续写入**由 key 派生出的地址（见 D5）                              |

**为什么加 `ends_at` 而不是每次用 SQL 表达式算**

- Prisma 的 `where` 里没有「列 + 列」的表达式，`scheduled_at + duration_minutes * interval` 只能靠
  `$queryRaw` —— 而 `$queryRaw` 意味着手写 JOIN 取 `host` 信息，丢掉类型安全与 `include` 的便利。
- `ends_at` 是**纯冗余列**：`scheduled_at` 与 `duration_minutes` 在 MVP 期**不可改**
  （没有「编辑活动 / 改期」能力 —— 那在 Out of Scope 里），所以两者一变，冗余列就错不了。
- 加了列之后，列表过滤就是一句 `endsAt: { gt: now }` —— 类型安全、可走索引。
- **状态本身仍然不落库**：`ends_at` 是一个**时刻**，不是一个状态；
  「进行中 / 已结束」依旧是在读取时算出来的，不依赖任何后台任务 —— D1 的口径没有被破坏。

**备选方案**

| 方案                                              | 结论     | 理由                                                                                |
| ------------------------------------------------- | -------- | ----------------------------------------------------------------------------------- |
| A. 加 `ends_at` 冗余列                            | **采用** | 过滤与判定都变成普通查询；索引可用；冗余可控（起止时间不可改）                      |
| B. raw SQL 表达式过滤                             | 不采纳   | 要手写 JOIN，丢掉 Prisma 类型安全；`include` 的样板要复制到每条查询                 |
| C. 把 `duration_minutes` 拆成结束时间列并删掉时长 | 不采纳   | 时长在发局表单里是用户填的字段，删掉它会让契约与 PRD 不符（PRD 表单字段有「时间」） |

**`ends_at` 的写入与回填**：创建活动时由 `scheduledAt + durationMinutes` 直接算出写入
（**不需要后台任务**，值在写入那一刻就是确定的）。既有活动用迁移里的一条 `UPDATE` 回填
（纯表达式、可重复执行）—— 详见「Migration Plan」。

### D3：错误码口径 —— service 层按错误码表选异常类型，并新增 `ACTIVITY_NOT_HOST`

**问题**：`create()` / `cancel()` 现在抛 `BadRequestException` ⇒ HTTP **400**，
而 `docs/api/README.md` 的错误码表写的是 `VALIDATION_ERROR` → **422**、
`ACTIVITY_CANCELLED` → **409**。0004a 把框架层的校验失败改成了 422，
**service 层抛的那几个没跟着改** —— 于是同一个 `VALIDATION_ERROR` 码，
DTO 缺失时是 422、service 判重时是 400。前端按 `error.code` 分支没问题，
但按状态码兜底就会漏。

**方案**：service 层按错误码表选异常类型，一一对应：

| 场景                           | 错误码                        | HTTP | 异常类型                       |
| ------------------------------ | ----------------------------- | ---- | ------------------------------ |
| 缺标题 / 缺开始时间 / 取值越界 | `VALIDATION_ERROR`            | 422  | `UnprocessableEntityException` |
| 开始时间已过                   | `ACTIVITY_ALREADY_STARTED`    | 422  | `UnprocessableEntityException` |
| 固定费用缺金额                 | `VALIDATION_ERROR`            | 422  | `UnprocessableEntityException` |
| 非发起人取消                   | `ACTIVITY_NOT_HOST`           | 403  | `ForbiddenException`           |
| 活动已取消                     | `ACTIVITY_CANCELLED`          | 409  | `ConflictException`            |
| 活动已下架                     | `ACTIVITY_OFFLINE`            | 409  | `ConflictException`            |
| 活动已开始，取消被拒           | `ACTIVITY_ALREADY_STARTED`    | 422  | `UnprocessableEntityException` |
| 活动不存在                     | `ACTIVITY_NOT_FOUND`          | 404  | `NotFoundException`            |
| 对象存储不可用                 | `STORAGE_SERVICE_UNAVAILABLE` | 503  | `ServiceUnavailableException`  |

**为什么新增 `ACTIVITY_NOT_HOST` 而不是继续用 `ROLE_REQUIRED`**：
`ROLE_REQUIRED` 在错误码表里的含义是「角色不匹配 / 无权访问该资源」，是**B 端权限**的概念
（operator / admin）。「你不是这个活动的发起人」是**资源归属**问题，
和角色无关 —— 换个语义更准，前端也能分开处理「没有权限角色」与「不是发起人」。
新增的是枚举里的一个**新键**，既有键不受影响（纯新增，非破坏性）。

**为什么 `VALIDATION_ERROR` 与 `ACTIVITY_ALREADY_STARTED` 要分开**：
「开始时间已过」不是字段形状不合法，而是**业务规则**不满足（时间点选错了）；
「缺标题」才是字段没填。前端对这两者的文案与引导不同（前者要提示改时间，后者要提示补字段）。
两者都是 422，但 `error.code` 不同 —— 这正是「前端按 code 分支」的意义。

### D4：取消规则 —— 时间边界以「开始时刻」为准，取消原因必须落库

**规则**：

```
取消被接受   ⟺  当前用户是发起人
              ∧  活动未取消、未下架
              ∧  当前时间 < 活动开始时刻
```

**为什么开始后不可取消**：MVP **没有站内消息、也没有微信服务通知**
（PRD 硬约束：平台内异步消息与微信服务通知都后置到 MVP+）。
活动开始后取消，报名者既收不到通知、也不会有人通知他们 —— 结果是白跑一趟。
宁可拒绝，也不能让发起人一键让几十个人扑空。

**边界取哪一边**：`now >= scheduledAt` 即视为「已开始」，与 D1 的状态判定口径**完全一致**
（同一时刻，活动在状态上是「进行中」，在取消上就是「已过时限」）。
两处口径若不一致，会出现「显示进行中却还能取消」这种自相矛盾的状态。

**取消原因**：现有代码 `activity.repository.ts` 的 `cancel(id, reason?)` 形参**根本没人传**，
用户填的取消原因被静默丢弃。本 change 补上（规格有「取消原因被记录」Scenario）。
数据库列 `cancel_reason` **早已存在**，不需要迁移。

**备选方案**

| 方案                        | 结论     | 理由                                                           |
| --------------------------- | -------- | -------------------------------------------------------------- |
| A. 开始后仍可取消（现状）   | 不采纳   | 报名者收不到任何通知，会白跑；这是本 change 要修的核心问题之一 |
| B. 开始后不可取消           | **采用** | 语义简单、错不了；错误文案直说「活动已开始，无法取消」         |
| C. 开始后可取消但必须填原因 | 不采纳   | 仍然不解决「通知缺失」，只是多留一个字段；多一套文案与校验     |

### D5：封面图 —— 预签名直传 + 客户端回传 `coverKey`，后端派生 `coverUrl`

**流程**

```
客户端                          业务后端                          对象存储
  │                                │                                │
  │ POST /activities/cover-upload-url                               │
  │ { fileName, contentType, size } │                                │
  │───────────────────────────────>│ 校验类型/体积                  │
  │                                │ 生成对象 key（服务端生成）     │
  │                                │ 签发预签名 PUT URL ────────────┼──> S3
  │<───────────────────────────────┤ { uploadUrl, coverKey,         │
  │  { uploadUrl, coverKey,         │   coverUrl, expiresIn }        │
  │    coverUrl, expiresIn }        │                                │
  │                                                                │
  │ PUT <uploadUrl>  (文件内容) ────────────────────────────────────>│
  │                                                                │
  │ POST /activities { ..., coverKey }                             │
  │───────────────────────────────>│ 校验 coverKey 格式              │
  │                                │ 写 cover_key + 派生 cover_url   │
```

**为什么不让文件流经业务后端**：
大文件进后端会打爆带宽与内存，而且业务后端在这条链路上**没有价值** ——
它只是转发。PRD 也写明「对象存储：S3 兼容服务（OSS / R2），封面图直传」。

**为什么客户端回传 `coverKey` 而不是 `coverUrl`**：
公开访问地址**会变** —— 本地是 `http://localhost:9000/citybuddy/...`，
生产可能是 `https://cdn.example.com/...`（0009a 才定）。
地址存进库里，换一次部署就要全表回填；**存 key、读取时派生**则换地址零成本。
（这也是为什么 `cover_url` 列保留但**以 `cover_key` 为事实源**：读取时优先用 key 派生，
老数据（无 key）回落到 `cover_url`。）

**为什么 `CreateActivitySchema` 里 `coverUrl` 换成 `coverKey` 是破坏性变更**：
如果继续让客户端提交 `coverUrl`，它可以塞**任意外链**（别人的图、甚至内网地址），
而后端无从判断这个 URL 是不是自己托管的。改成提交 key 之后，
「这个封面图是不是我们托管的」变成一个**可校验的事实**（key 格式 + 归属前缀）。

**对象 key 的格式与安全**：
key 由**服务端生成**，格式 `activities/{yyyy}/{mm}/{uuid}.{ext}`，扩展名由 `contentType` 推出。
客户端**不能自定义 key** —— 否则就能覆盖别人的对象、或写到桶外。
发局时回传的 `coverKey` 必须**匹配这个格式**（正则校验），否则拒绝发布
（规格「对象标识不合法」）。key 的前缀 `activities/` 同时是归属标记。

**体积与类型限制怎么落地**：预签名 URL 本身**限制不了**上传的文件大小
（S3 的 PUT 预签名只签方法与主机）。所以限制放在**请求上传地址时**：
客户端把 `fileName` / `contentType` / `size` 一起报上来，后端据此校验，
并把 `contentType` **签进预签名 URL**（SigV4 的 `Content-Type` 头必须参与签名，
客户端必须原样带上才能上传成功）—— 这就把类型约束落到了对象存储那一层。

**桶不存在怎么办**：本地 MinIO 的桶不会自动创建。`StorageService` 在**首次使用时**
检查桶在不在，不在就 `CreateBucket`（生产环境桶是预先建好的，
`CreateBucket` 会返回「已属于你」的错误，忽略即可）—— 这一步让本地开发
不需要额外的手工准备。

**为什么用 `@aws-sdk/client-s3` 而不是手写 SigV4**：
`infra/docker/README.md` 已实测过 MinIO 与 AWS SDK 的预签名 URL 兼容性；
SigV4 涉及密钥派生、header 规范化、HMAC 链、base64 与 URL 编码若干细节，
自己写等于自己承担密码学实现的正确性责任，而收益（少两个依赖）远不划算。
（已与用户确认：引入 `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`。）

**SDK 客户端要惰性创建**：`S3Client` 在模块初始化时 new 出来会让 API 的启动路径
依赖对象存储的可达性；改成**第一次真正要签名时才创建**，
对象存储不可用时只影响上传这一个功能，不影响 API 启动。

### D6：上传限制的取值口径 —— 定在共享契约里，API 侧用编译期断言守住

上传的类型与体积上限**前端也要用**（前端要在选文件时提前拦，别让用户传完 5MB 才发现）。
所以上限必须写在 `packages/shared` 里（跨端唯一事实源），
但 **`apps/api` 不能在运行时 import shared 的值**（0003 的 D6 已论证：
shared 只发源码，API 是 CommonJS 且 Nest 依赖 `emitDecoratorMetadata`，
运行时 `require()` 一个 `.ts` 会直接炸）。

**解法沿用 0004a 的既有样板**（`apps/api/src/common/constants/preference-tags.ts`）：

```ts
import type { CoverContentType } from "@citybuddy/shared";

export const COVER_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const satisfies readonly CoverContentType[];

// shared 加了类型而这里没跟上 → 直接编译不过
type Missing = Exclude<CoverContentType, (typeof COVER_CONTENT_TYPES)[number]>;
export const COVER_CONTENT_TYPES_EXHAUSTIVE: Missing extends never
  ? true
  : false = true;
```

`satisfies` 保证「本地没有 shared 之外的值」，`Exclude` 断言保证「本地没有漏掉 shared 的值」。
两侧都断 —— 不需要运行时读 shared，也不需要额外的测试来守一致性。
**体积上限**同理（`CoverUploadMaxBytes`），但它是**数值**不是枚举，
用 `satisfies` + 常量等值断言即可。

### D7：契约变更与 codegen

| 变更                                                                 | 性质       | 兼容策略                                                                                                         |
| -------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------- |
| `CreateActivitySchema.coverUrl` → `coverKey`                         | **破坏性** | `apps/app` / `apps/admin` 均未引用 `packages/api-client`（C 端在 `0008c`），**无现存调用方**；本次即切到最终形态 |
| 新增 `CoverUploadUrlRequestSchema` / `CoverUploadUrlResponseSchema`  | 纯新增     | —                                                                                                                |
| `ErrorCode` 新增 `ACTIVITY_NOT_HOST` / `STORAGE_SERVICE_UNAVAILABLE` | 纯新增     | 既有键不受影响                                                                                                   |
| `Activity.coverUrl`（响应体）                                        | **不变**   | 仍是可访问地址；只是改由 key 派生                                                                                |
| `ActivityStatus` 枚举                                                | **不变**   | `ongoing` / `completed` 早就在契约里，只是从没被真正返回过                                                       |

**codegen 纪律**（0004a 踩过的坑，harness 易错点④⑤）：
`packages/api-client/src/generated/types.ts` 是**真生成器**的产物，
`codegen.mjs` 遇到不认识的构造会**直接报错退出** ——
新增的 DTO 若有生成器不认识的构造，要**改生成器**而不是手改生成物。
改完契约要跑 `pnpm codegen`，且**跑两次 diff 为空**（没有漂移）。
`prettier --write` 已在根 `codegen` 脚本里 —— 不要跳过，否则 pre-commit 钩子会改一遍生成物，
下次再生成就「有漂移」。

**DTO 漂移防线**：`apps/api/test/dto-drift.spec.ts` 断言 DTO 声明的字段集合等于实际返回对象的字段集合。
新增响应 DTO 时要一并纳入这条断言。

### D8：配置 —— S3 变量进 `envSchema`，缺失即启动失败

新增环境变量：

| 变量                        | 必填 | 默认值 | 说明                                         |
| --------------------------- | ---- | ------ | -------------------------------------------- |
| `S3_ENDPOINT`               | 是   | —      | 对象存储端点（本地 `http://localhost:9000`） |
| `S3_REGION`                 | 是   | —      | 区域                                         |
| `S3_ACCESS_KEY`             | 是   | —      | 访问密钥（**禁止硬编码**，走环境变量）       |
| `S3_SECRET_KEY`             | 是   | —      | 私密密钥                                     |
| `S3_BUCKET`                 | 是   | —      | 桶名                                         |
| `S3_FORCE_PATH_STYLE`       | 否   | `true` | path-style 寻址（MinIO 必需）                |
| `S3_PUBLIC_BASE_URL`        | 是   | —      | **公开访问地址前缀**（派生 `coverUrl` 用）   |
| `S3_UPLOAD_URL_TTL_SECONDS` | 否   | `900`  | 预签名地址有效期                             |

前六项 `.env` 与 `.env.example` 里**已经有了**（本 change 只是把它们接进配置校验），
`S3_PUBLIC_BASE_URL` 需要新增（本地值 = `http://localhost:9000/citybuddy`）。
`S3_ACCESS_KEY` / `S3_SECRET_KEY` **不给默认值** —— 密钥缺失应当**启动即失败**，
而不是运行到上传时才炸（与 `PHONE_ENCRYPTION_KEY` 的既有约定一致）。

### D9：广场列表的过滤与排序

- **过滤**：`status in (OPEN, FULL)` **且** `endsAt > now`。
  已取消 / 已下架本来就被 `status` 过滤掉了；已结束的靠 `endsAt` 过滤掉。
- **排序**：维持 `scheduledAt asc`（近的在前）。已结束的不在列表里，
  剩下的「未开始 / 进行中」按开始时间排就是合理的。
- **FULL 仍在广场里**：0003 的设计注释明确写了
  「满员活动仍会出现在广场列表里（那是另一个产品决定）」—— 本 change **不动**这个决定。
- **不动 AI 找局的候选过滤**：`discovery/retrieval/retrieval.service.ts:271` 的 `isVisible()`
  已经判 `status === "OPEN" && scheduledAt >= now`，那边不需要改。
  两条链路的可见性口径本就不同（广场是「现在还能去的活动」聚合，
  找局是「按用户意图匹配」），**不要顺手统一** —— 那会动到 0003 已归档的行为与评测基线。

## Risks / Trade-offs

- **`ends_at` 与 `scheduled_at + duration_minutes` 不一致**（冗余列写歪） →
  创建时由同一处计算写入；回填用纯表达式；单测断言「`ends_at` == `scheduled_at + duration`」。
  触发条件（活动时间可改）当前不存在 —— 若将来加「编辑活动 / 改期」，必须同事务更新两列。
- **`cover_key` 与 `cover_url` 双列不一致** → 以 `cover_key` 为事实源，
  读取时优先用 key 派生、老数据回落 `cover_url`；写入时两者同时写。
- **公开地址配错 → 封面图全裂** → 预签名地址与公开地址由**同一份配置**派生；
  冒烟脚本实际拉一次封面图验证，不靠肉眼。
- **换部署地址后旧数据的 `cover_url` 陈旧** → 读取时用 key 派生，不读 `cover_url`（除老数据），
  换地址零成本；`cover_url` 列只是兼容镜像。
- **引入 AWS SDK 让镜像变大、启动变慢** → 客户端**惰性创建**；镜像体积变化在提测前记一笔。
- **客户端漏传 `Content-Type` 导致上传被拒**（SigV4 签名要求原样带上）→
  这是**有意的**强约束（类型限制落在对象存储层）；前端实现时按接口返回的 `contentType` 原样设置，
  规格与接口文档都写明。
- **「开始后不可取消」被用户当成 bug** → 错误文案直说「活动已开始，无法取消」，
  不给模糊提示；发起人想改只能线下通知报名者（MVP 无消息能力，这是已知限制）。
- **列表过滤掉已结束的活动，可能影响 0008b「广场能浏览并跳详情」** → 这是本 change 明确的产品决定
  （用户已拍板）；详情仍可按 id 访问。

## Migration Plan

**迁移步骤**（全部走 Prisma，禁止手写 `ALTER TABLE`）

1. `prisma migrate dev --create-only` 生成迁移文件（加两列 + 加索引）
2. 在同一迁移文件里**追加一条数据回填**（纯表达式、可重复执行）：

   ```sql
   UPDATE activities
   SET ends_at = scheduled_at + (duration_minutes * INTERVAL '1 minute');
   ```

   > 为什么放在迁移里而不是写成应用层脚本：这条回填是**纯表达式**、无外部依赖、
   > 与 DDL 在同一个事务里完成 —— 0004a 的手机号回填之所以写成脚本，是因为它涉及加密与幂等，
   > 这里没有那种复杂度。

3. `prisma migrate dev` 应用
4. `prisma migrate diff` 三处检查（status / schema 漂移 / 迁移历史漂移）必须全部 empty

**回滚策略**

- 两个新列都**可空**，迁移只加列 / 加索引 ⇒ 回滚 = 回退迁移文件 + 回退代码，
  残留的列不影响旧代码（旧代码不读它们）。
- **不可逆点（必须知会）**：`CreateActivitySchema` 的 `coverUrl` → `coverKey` 是契约破坏性变更。
  回滚到旧代码后前端只能提交 `coverUrl` —— 但 C 端发局页在 `0008c` 才开工，
  **当前没有任何调用方**，回滚窗口内无影响。
- `ends_at` 回填后不可逆（推导得出，不需要反向迁移）。

**部署顺序**：先上迁移（加列），再上代码（读新列）。
两列可空 ⇒ 迁移先行、代码后上是安全的。

## Open Questions

- **上传地址过期后，客户端如何续期？** 判定：本期不做续期 —— 重新请求一次上传地址即可
  （接口是幂等的，拿不到新 key 也不影响已上传的对象）。若将来前端要做「上传中续期」，
  属于 `0008c` 的交互细节，不改变本 change 的接口形状。
- **对象存储换成云厂商 S3/OSS 后，`S3_PUBLIC_BASE_URL` 与签名参数要怎么变？** 判定：本期不做 ——
  归 `0009a`。`S3Client` 的构造参数已经是 endpoint / region / forcePathStyle，
  换厂商主要改配置；OSS/COS 与 S3 的签名不完全兼容，若届时需要换 SDK，
  那是 `StorageService` 内部的改动，接口形状不变。
- **封面图的内容审核位放在哪？** 判定：本期**不预留**代码位 ——
  `0005b` 做审核时，那时才有真实的审核接口（微信内容安全）可以接。
  现在预留一个空的 `coverStatus` 列反而是「看起来能审核其实不能」的假象。
