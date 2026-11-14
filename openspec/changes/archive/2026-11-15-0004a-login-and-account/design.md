# Design：登录与账号（0004a-login-and-account）

> 行为规格见 [`specs/account-and-identity/spec.md`](specs/account-and-identity/spec.md)；
> 动机与范围见 [`proposal.md`](proposal.md)。本文件只讲**怎么实现**与**为什么这么选**。

## Context

当前状态（开工前实测）：

- **登录只有短信通道**：`apps/api/src/modules/auth/auth.controller.ts` 只有一个
  `POST /auth/login/sms`，用 `prisma.user.upsert` 建号；验证码在非生产环境用固定码 `123456` 放行。
- **`JwtStrategy` 与 `RolesGuard` 已就位**（0003 QA 复检时补的），`@CurrentUser()` 拿得到
  `{ id, roles }`。令牌签发在 `AuthService.issueTokens()`，载荷是 `{ sub, roles }`。
- **鉴权有坑位**：`JwtStrategy.validate()` 返回的 `roles` 是**签发时的快照**，
  改了角色必须重新签发令牌 —— 这条不因本次改动而变，但建号时 roles 固定为 `["member"]`。
- **`users` 表现状**（`apps/api/prisma/schema.prisma`）：
  `openid String? @unique`、`phone String? @unique @db.VarChar(20)`、
  `nickname String`、`city String?`、`preferenceTags String[] @default([])`。
  **`preferenceTags` 列已存在**（建号时写全只是往里写值，不需加列）；
  **`city` 是中文名列**（展示用），没有编码列。
- **`User.cityCode` / `User.homeCityCode` 至今没有落地**：
  `apps/api/src/modules/discovery/discovery.service.ts:369` 明确写着
  「用户常住城市（`User.homeCityCode`）落地前，先用产品默认城市兜底」——
  这正是本 change 要接上的接口。
- **行政区划字典已在** `apps/api/src/common/geo/districts.ts`（GB/T 2260，16 区 + 别名），
  提供 `divisionByCode()`；字典**不能**放 `@citybuddy/shared`（0003 的 D6 已论证：
  shared 只发源码，API 是 CommonJS 且 Nest 依赖 `emitDecoratorMetadata`，运行时 `require()` 一个 `.ts` 会炸）。
- **响应体在 Swagger 里是空的**（roadmap 缺口台账⑦）：`packages/api-client/codegen.mjs`
  只从 `openapi.json` 取 3 个枚举，**其余字段列表写死在脚本模板里**；
  openapi.json 里没有 Activity schema 时它只打个警告，然后照样写出同一份模板 ——
  是个「假生成器」。
- **`apps/app` 与 `apps/admin` 尚未引用 `packages/api-client`**（C 端页面在 `0008a` 才建）——
  换掉 api-client 的类型来源**没有现存调用方**。

## Goals / Non-Goals

**Goals:**

- 微信授权登录端到端可跑：凭证 → 微信校验 → 建号/回访 → 令牌 + 用户资料
- 手机号加密落库，且**唯一性不被加密方式破坏**
- 建号一次写全：偏好标签 + 常住区域（行政区划编码）
- 用户的常住城市能被检索侧真正用上，替掉 `discovery.service.ts` 里的「产品默认城市兜底」
- Swagger 里 C 端已上线的 200 响应**都有 schema**；`packages/api-client` 的类型**真正由 OpenAPI 生成**

**Non-Goals（设计层面的边界，范围清单见 proposal）:**

- 不做密钥轮换机制（只留版本前缀与轮换脚本的接口位置）
- 不做精确距离（`User` 不加经纬度），那是 `0003` 规格里写明的 P1 升级路径
- 不让**常住区域**参与检索过滤：本期只落库与展示；城市参与过滤已是 0003 的既有口径
- 不给 B 端接口定型（`0007` 才有真实形态）
- 不实现紧急联系人加密（`0004b`），但**加密工具设计成可复用**——它最终要盖住紧急联系人电话

## Decisions

### D1：手机号加密 —— 密文列 + 确定性摘要列，唯一性由摘要承担

**问题**：`users.phone` 现在是 `@unique`。AES-GCM 每次加密的密文都不同，
把密文放进唯一列 → 同一个手机号两次登录插出两行，唯一性静默失效、查重失效。

**方案**：拆成两列，各司其职。

| 列                 | 存什么                                   | 约束         |
| ------------------ | ---------------------------------------- | ------------ |
| `users.phone`      | 密文（`v1.<iv>.<ciphertext>`）           | **不唯一**   |
| `users.phone_hash` | `HMAC-SHA256(hashKey, phone)` 的十六进制 | **唯一索引** |

- 查用户一律按 `phone_hash` 查；解密只在**真的要显示**时做。
- 密文带 `v1.` 版本前缀：将来换算法或轮换密钥时，老密文仍能被识别并解密重写。

**为什么摘要用 HMAC 而不是裸 SHA-256**：手机号空间很小（11 位数字，约 10¹¹ 种），
裸 SHA-256 可以被彩虹表直接枚举出明文。HMAC 带密钥，攻击者拿到摘要也反推不出来。

**为什么不用 bcrypt / argon2**：那些是为「口令不可逆」设计的。这里需要的是
**确定性 + 可查回**：平台要按手机号找到人，也要在本人可见处回读真实号码（列表掩码是展示层的选择，
不是存储层的限制）。不可逆哈希恰好给不了「按手机号查」。

**备选方案对比**

| 方案                                   | 结论     | 理由                                                                                    |
| -------------------------------------- | -------- | --------------------------------------------------------------------------------------- |
| A. 加确定性摘要列，密文列不唯一        | **采用** | 唯一性与加密解耦；查重走索引；密钥可轮换（重写 hash 即可）                              |
| B. 确定性加密（固定 IV / SIV）直挂唯一 | 不采纳   | GCM 固定 IV 是灾难性的（同明文同密钥 → 同密文同 tag，攻击者可直接利用）；且相等关系泄漏 |
| C. 应用层全表扫比对明文/解密           | 不采纳   | O(n) 且并发下无法保证唯一；用户量一大就得重写                                           |
| D. `pgcrypto` 的 `pgp_sym_encrypt`     | 不采纳   | 密钥落到数据库层，与「密钥走环境变量」冲突；轮换与多环境管理要在 DB 侧做                |

### D2：密钥管理 —— 一个主密钥，HKDF 派生两个子密钥

- `PHONE_ENCRYPTION_KEY`：环境变量，base64 编码的 32 字节
  （生成方式：`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`）。
- 用 Node 内置 `crypto.hkdfSync('sha256', master, salt, info, 32)` 派生两个子密钥：
  - `enc` → AES-256-GCM 的加密密钥
  - `hash` → HMAC-SHA256 的摘要密钥
- **为什么派生而不是一把密钥两用**：不同用途的密钥必须分离，这是密码学的基本要求；
  派生用 `crypto.hkdfSync` 是 Node 内置，**零新依赖**。
- **密钥缺失即启动失败**：写进 `apps/api/src/config/app.config.ts` 的 `envSchema`（校验 base64 解码后 ≥ 32 字节），
  与项目既有约定「配置缺失时启动即失败，而不是运行中报错」一致。
  缺密钥的 API 应该在启动时炸，而不是在用户登录时才炸。
- **轮换**（本期不做，留位置）：`v1.` 前缀 + `phone_hash` 可重算 ⇒ 轮换时用旧密钥解密、
  用新密钥加密与摘要重写即可，**不需要表结构变更**。

### D3：微信 `code2session` —— 直连微信接口，超时与错误码有映射

```
POST /api/v1/auth/login/wechat
  { code, nickname?, avatarUrl?, phone?, preferenceTags?, homeCityCode?, homeDistrictCode? }
  ↓
  微信身份解析（WechatAuthClient）
    ├─ 开发期固定码放行（D10）
    └─ GET https://api.weixin.qq.com/sns/jscode2session
         appid / secret / js_code / grant_type=authorization_code
  ↓  得到 openid（+ session_key）
  ↓
  建号 or 回访（D4）
  ↓
  签发令牌（复用 AuthService.issueTokens，roles 快照 = ["member"]）
```

- **为什么直连而不是引 SDK**：微信这块只有一个端点、一个 GET；官方 SDK 带来的是
  依赖与版本维护，换不来可读性。Node 18+ 内置 `fetch` 够用（`apps/api` 里对 AI 服务的调用
  也走 HTTP，两条边界保持同一种解耦方式）。
- **必须设超时**（默认 3s，走配置）：微信接口挂死不能拖住登录。
- **`session_key` 不落库、不返回**：它是会话密钥，不是用户身份；本 change 只用 `openid` 作身份。
- **昵称要用户自己填**：`code2session` **不返回昵称**（小程序 `getUserProfile` 已废弃，
  昵称只能由用户手输或用 `type="nickname"` 组件）。所以建号请求体带 `nickname`，
  缺省回落成 `用户XXXX`（与现有短信登录一致）。这是微信侧的硬约束，不是本项目的取舍。
- **错误码映射**（微信 `errcode` → 本项目错误码）：

  | 微信 errcode / 情况             | 本项目响应                       |
  | ------------------------------- | -------------------------------- |
  | `40029` invalid code            | 401 `WECHAT_AUTH_FAILED`         |
  | `40163` code been used          | 401 `WECHAT_AUTH_FAILED`         |
  | `45011` API 频率限制            | 401 `WECHAT_AUTH_FAILED`         |
  | `-1` 系统繁忙 / 网络错误 / 超时 | 503 `WECHAT_SERVICE_UNAVAILABLE` |
  | 其它未知 errcode                | 503 `WECHAT_SERVICE_UNAVAILABLE` |

  **微信返回的原始错误信息不回传给前端**（只记服务端日志），避免把上游细节泄漏给客户端。

### D4：建号与回访 —— 用 upsert，但 update 分支「窄」到只碰资料

`prisma.user.upsert({ where: { openid }, update: {...}, create: {...} })`：

- `create` 分支写全：昵称、头像、手机号（密文 + hash）、偏好标签、常住区域（编码 + 中文名）。
- `update` 分支**只写资料**：昵称、头像，以及**本次提交了**时的手机号。
  **不写 `preferenceTags`、不写 `homeCityCode` / `homeDistrictCode`** ——
  upsert 的 update 分支不出现的列保持原值，这就是「回访不清空偏好」的实现方式。

- **为什么用 upsert 而不是「先查后写」**：PostgreSQL 上 Prisma 的 upsert 走
  `INSERT ... ON CONFLICT DO UPDATE`，**并发首次建号是原子的**；
  「先查后写」在两个请求同时到达时会插出两行（`openid` 唯一约束兜住，但用户会看到一次 500）。
- **手机号归属冲突**：upsert 命中 `openid` 但提交的手机号已属于**另一个**账号 ⇒
  `phone_hash` 唯一约束冲突（Prisma `P2002`）⇒ 捕获后转成 422 `PHONE_IN_USE`，不吞异常。
- **回访是否更新手机号**：**允许**。用户可能首次没填手机号，之后补填；
  登录是当前唯一可用的补录路径。唯一性由 `phone_hash` 保证，冲突即拒绝。
  （偏好与常住区域**不**走这条路 —— 它们的更新入口在 `0008a` 的偏好设置页。）

> 这条正是交接单易错点③「别在登录接口里不分首次建号与回访」的正面回答：
> 区分不靠「读出来判断是新建还是更新」，而靠 **upsert 的两个分支写不同的列**。

### D5：偏好标签与常住区域的对齐口径 —— 以共享契约为准，非法取值拒绝登录

**偏好标签**

- 唯一事实源是 `packages/shared/src/contracts/user.ts` 的 `PreferenceTag`（8 个：
  `sports / food / outdoor / culture / boardgame / study / walking / music`）。
  C01 设计稿画的是 13 个细分标签（羽毛球搭子、网球双打、极限飞盘、咖啡特调品鉴……）——
  **以 shared 为准**（交接单易错点），前端（`0008a`）负责把细分标签映射到这 8 个类目。
- **API 侧怎么用这 8 个值而不在运行时 import shared**：
  `@citybuddy/shared` 只发源码，API 侧运行时 `require()` 一个 `.ts` 会炸（0003 的 D6）。
  解法是 `import type`（**编译期擦除，运行时零依赖**，与 `apps/api` 现有的
  `import type { Activity } from "@citybuddy/shared"` 同一手法）+ 本地常量数组：

  ```ts
  import type { PreferenceTag } from "@citybuddy/shared";

  const PREFERENCE_TAGS = [
    "sports",
    "food",
    "outdoor",
    "culture",
    "boardgame",
    "study",
    "walking",
    "music",
  ] as const satisfies readonly PreferenceTag[];

  // 编译期穷尽性断言：shared 增了标签而这里没跟上 → 直接编译不过
  type Missing = Exclude<PreferenceTag, (typeof PREFERENCE_TAGS)[number]>;
  const _exhaustive: Missing extends never ? true : false = true;
  ```

  `satisfies` 保证「本地没有 shared 之外的值」，`Exclude` 断言保证「本地没有漏掉 shared 的值」。
  两侧都断，**不需要运行时读 shared，也不需要额外的测试来守一致性**。
  （`_exhaustive` 是类型层面的常量，运行时会被擦除，lint 需允许未使用变量。）

**常住区域**

- 存**行政区划编码**：`homeCityCode` / `homeDistrictCode`；
  中文名同步写进已有的 `users.city` 列（展示用）——
  与 `Activity` 的 `city` + `city_code` 双列口径一致（0003 的 D6）。
- 合法性用 `divisionByCode()` 查字典：查不到 ⇒ 拒绝登录（422），说明原因。
- **为什么非法取值「拒绝」而不是像 0003 那样「丢弃 + 告警」**：
  0003 的输入是 **AI 从自然语言里猜出来的**（不可靠，丢弃并降级是对的）；
  这里的输入是**用户明确勾选/选择的**（可靠，丢弃会让用户以为选上了）。
  **输入可信度不同，容错策略就该不同** —— 这条差别写进规格（见 spec delta 的两条 Scenario）。

### D6：常住区域与检索的衔接 —— 城市优先于产品默认值

`discovery.service.ts` 原来的 `defaultCityCode()` 只读**配置**（产品默认城市），
拿不到用户。改法（实现后的实际形态）：

```
结构过滤用的城市
  = intent.cityCode          ← 意图里识别到的城市（本期字典里只有上海，实际上识别不到）
  ?? user.homeCityCode       ← 用户常住城市（0004a 新增）
  ?? DEFAULT_CITY_CODE       ← 产品默认值（兜底）
```

- `match()` 已有 `userId` → 查一次用户的 `homeCityCode`，
  与产品默认城市一起算出 `fallbackCityCode`，**一次请求只查一次**（不是每次调用都查）。
- **实现细节**：意图提取的两条路径（LLM 与规则版）都接收这个 `fallbackCityCode`，
  由它们写进 `intent.cityCode`；检索层那句 `intent.cityCode ?? DEFAULT_CITY_CODE`
  的顺序**没动** —— 也就是说「意图里的城市优先于常住城市」这条规则仍然成立，
  只是本期意图里还没有第二个城市可识别。
- **查用户失败不影响匹配**：查不到用户 / 用户没填常住城市 / 查库报错，
  一律回落到产品默认城市并记一条日志 —— 匹配接口要能匿名调用，
  不能因为查用户失败就整体不可用。
- **`homeDistrictCode` 本期不参与过滤**：0003 的结构过滤口径是「城市必选、区域可选」，
  且区域来自**本次意图**；让常住区也参与过滤会改变 0003 已归档的检索行为 ——
  那属于规格变更，不该由本模块顺手带过。
- 副作用：用户换了常住城市后，检索的默认收窄范围跟着变 —— 这正是「顺序倒置⑦」要的效果。

### D7：响应体 DTO 与 codegen —— 从「写死模板」改成「按 OpenAPI 真生成」

**现状问题**：`codegen.mjs` 只从 `openapi.json` 取 3 个枚举，其余字段写死在脚本里的模板。
没有 Activity schema 时它打个警告、照样写出同一份模板 —— **假成功**。
0003 的教训正写在这份脚本的注释里：「宁可生成出来让人看 diff，也不要假装成功」。

**方案**

1. **Nest 侧补响应体 DTO**，类名**刻意取成与现有 api-client 导出名一致**：
   `ActivityDto` / `ActivityListDto` / `EnrollmentDto` / `ErrorDto` / `AuthTokensDto` /
   `WechatLoginResponseDto`；controller 用 `@ApiOkResponse({ type: XxxDto })` 声明。
2. **生成器改成真生成**：`codegen.mjs` 遍历 `openapi.json` 的 `components.schemas`，
   每个 schema 产出一个 TS 类型（`interface` 或 `type`），处理
   `$ref` / `enum` / `nullable` / `array` / `format: date-time` / `additionalProperties`。
   schema 名直接作为 TS 类型名（所以 DTO 类名要对齐）。
   `paths` 常量**保持手写不动**（现有用法不依赖生成）。
3. **字段对齐清单**（生成结果必须与今天的模板逐字段一致，否则是破坏性变更）：

   | 类型              | 字段                                                                                                                                                                                                                                                                              |
   | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `ActivityDto`     | id, hostId, hostNickname, hostCreditScore, isOfficial, title, coverUrl, description, category, tags, city, district, cityCode, districtCode, address, latitude, longitude, scheduledAt, durationMinutes, capacity, enrolledCount, feeMode, feeCents, status, aiSummary, createdAt |
   | `ActivityListDto` | items, page, pageSize, total?                                                                                                                                                                                                                                                     |
   | `EnrollmentDto`   | id, activityId, userId, userNickname, status, emergencyContactName, emergencyContactPhone, agreementAcceptedAt, secretCode{phrase,kind}, createdAt                                                                                                                                |
   | `ErrorDto`        | error{code, message, details?}                                                                                                                                                                                                                                                    |

4. **防漂移**：DTO 只是**声明**，运行时返回的字段必须与之一致，否则 Swagger 在撒谎。
   加一条单测断言 `toActivity()` / `toEnrollment()` 返回对象的 key 集合
   **等于** DTO 声明的属性集合 —— 比「对着文档看」可靠。

**备选方案**

| 方案                                     | 结论     | 理由                                                                                                 |
| ---------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| A. 自己写约 200 行的最小生成器，零新依赖 | **采用** | 只需要 6 个类型的字段；不引依赖；生成结果可完全掌控                                                  |
| B. 引入 `openapi-typescript`             | 不采纳   | 成熟可靠，但产物是 `paths` 为键的整包类型，与现有 `paths` 常量 + `export *` 的用法不一致；且新增依赖 |
| C. 继续写死模板，手写新增的 DTO          | 不采纳   | 缺口⑦的根因没解决：Swagger 与前端类型仍会各自漂移；这正是 0003 踩过的「假成功」                      |

- **兼容期**：`apps/app` 与 `apps/admin` **尚未引用** api-client ⇒ 无调用方需要迁移，
  不需要版本前缀。等 `0008a` 首次接入时直接按生成类型写。
- **B 端不参与**：admin 的接口在 `0007` 才有真实形态，现在定型等于给占位实现盖章。

### D8：错误码与「不泄露」

新增错误码（写进 `packages/shared/src/contracts/common.ts` 的 `ErrorCode`）：

| 码                           | HTTP | 含义                     |
| ---------------------------- | ---- | ------------------------ |
| `WECHAT_AUTH_FAILED`         | 401  | 微信授权凭证无效或已用过 |
| `WECHAT_SERVICE_UNAVAILABLE` | 503  | 微信授权服务不可用       |
| `PHONE_IN_USE`               | 422  | 手机号已归属其他账号     |

- **「凭证错误一律 401，不区分用户是否存在」**：微信登录里「code 无效」与「该微信身份没建过号」
  本来就是两回事（后者是正常的首次建号路径）。要统一的是**短信登录**：
  「手机号不存在」与「验证码错误」都返回 401 `INVALID_SMS_CODE` ——
  现有实现已经是这样（`upsert` 先建号再发令牌，验证码错就抛 401），**保持不变**。
- **为什么 `PHONE_IN_USE` 可以明说**：调用方**必须已经持有**这个手机号（是它自己填的），
  且本流程的身份凭证是 **openid 而不是手机号**。手机号在这里不是登录凭证，
  不构成「用手机号探测账号是否存在」的枚举面。
  （反例是短信登录：那里手机号**就是**凭证的一部分，所以必须一律 401。）

### D9：数据模型变化与迁移

**模型变化**

| 模型    | 变化                                                                      |
| ------- | ------------------------------------------------------------------------- |
| `users` | 加 `phone_hash String? @unique @map("phone_hash") @db.VarChar(64)`        |
| `users` | `phone` 去掉 `@unique`，列宽 `VarChar(20)` → `VarChar(200)`（装不下密文） |
| `users` | 加 `homeCityCode String? @map("home_city_code") @db.VarChar(12)`          |
| `users` | 加 `homeDistrictCode String? @map("home_district_code") @db.VarChar(12)`  |

`preferenceTags` 列**已存在**（`String[] @default([])`），建号写全只是往里写值，**不加列**。

**迁移步骤**（全部走 Prisma，禁止手写 `ALTER TABLE`）

1. 加 `phone_hash`（先**不加**唯一约束）
2. 加 `home_city_code` / `home_district_code`
3. 放宽 `phone` 列宽
4. **回填脚本**（应用层脚本，不是 DDL）：把 `users.phone` 里的**明文**加密写回，
   并计算 `phone_hash`。脚本必须**幂等**（已是 `v1.` 开头的密文跳过）。
   现有明文手机号是开发期数据，条数很少。
5. 回填完成后加 `phone_hash` 唯一约束、去掉 `phone` 唯一约束
6. `prisma migrate diff` 三处检查（status / schema 漂移 / 迁移历史漂移）必须全部 empty

**回滚策略**

- 迁移只**加列 / 改列宽 / 换唯一约束**，不删列 ⇒ 回滚 = 回退迁移文件，
  数据列保留不影响旧代码。
- **不可逆点（必须知会）**：一旦有手机号以密文落库，回退到「按明文查 `phone`」的旧代码就查不到人。
  ⇒ 回滚必须**连带回退代码**；回滚窗口内接受「需重新登录」。
  ⇒ 提测前对 `users` 表做一次 `pg_dump` 备份。
- 回填脚本可重跑 ⇒ 密文丢失时能重新生成（前提是明文还在备份里）。

### D10：开发期固定码放行 —— 生产环境必须关

- `WECHAT_DEV_CODE`：非生产环境下，若请求的 `code` **以它开头**，就映射到一个
  **由 code 派生**的确定性 openid（`dev-openid-<code 的 sha256 前 16 位>`），跳过 `code2session`。
- `NODE_ENV === 'production'` 时**完全忽略** `WECHAT_DEV_CODE`，一律走真实 `code2session`。
- `WECHAT_DEV_CODE` 为空 ⇒ 放行关闭（连开发期也走真微信）。
  **默认值是「关」而不是「开」** —— 这样「忘了配」不会变成「生产环境随便登录」。
- **为什么用前缀而不是全等**（实现时改的，原设计写的是「等于」）：
  - 全等只能造出**一个**开发身份 —— 冒烟脚本没法同时测「首次建号」与「回访」；
  - 前缀匹配下，**同一个 code 永远映射到同一个 openid**（回访成立），
    **不同 code 映射到不同 openid**（能造出多个身份）。
    取值形如 `WECHAT_DEV_CODE=dev` → `dev`、`dev-smoke-1` 都放行。
- **这条必须有专门的测试**：断言 `NODE_ENV=production` 时固定码**不放行**
  （走真实校验分支并失败）。交接单易错点把这条列为「这条分支要显式测试」。

## Risks / Trade-offs

- **回填脚本把明文手机号加密后，旧代码（按明文查）就查不到人** → 回滚必须连带回退代码；
  提测前备份 `users` 表；回填脚本幂等可重跑。
- **加密工具做成手机号专用，但紧急联系人也要用** → 工具的接口按「加密 + 摘要 + 解密」设计，
  不掺手机号的业务语义，`0004b` 直接复用；`phone_hash` 的列是手机号专用，但算法通用。
- **回访登录能改手机号** → 手机号被改后，团长联系方式（`0006b`）会跟着变；
  这是预期行为（用户有权更新自己的联系方式），但 `0006b` 要知道「手机号可能变」。
- **`WECHAT_DEV_CODE` 的固定 openid 会建出多个「假用户」** → 开发期数据库里的测试账号会变多；
  用统一的 `dev-openid-` 前缀，便于识别与清理。
- **生成器自己写，可能有边角没覆盖**（如 `allOf` / `oneOf` / 多层 `$ref`）→
  只处理本项目实际用到的构造；生成器遇到不认识的构造**必须报错退出**，
  不许静默跳过（0003 的 `codegen.mjs` 注释里写过这条教训）。
- **`v1.` 密文前缀 + `phone_hash` 让轮换变得可能，但本期不做轮换** →
  触发条件：接入真实用户手机号且出现密钥泄露风险；届时用后台脚本重写，不需要表结构变更。
- **codegen 换真生成器会让 `packages/api-client/src/generated/types.ts` 的内容变化** →
  变化是**预期内的**（缺口⑦的修复），但必须逐字段对照 D7 的清单，
  且 `pnpm codegen` 重跑必须**无漂移**（跑两次 diff 为空）。

## Open Questions

- **微信 `session_key` 要不要留**？本期判定：不需要（只用 openid 作身份）。
  若将来要做「小程序端解密用户手机号」或「已关注公众号」的能力，需要它 ——
  那时再加 `session_key` 的加密存储列，属独立决策，不影响本 change 的规格。
- **建号时昵称由用户手输，是否要加「敏感词/合规检测」**？判定：本期不做。
  昵称在 PRD 的合规约束里没有单独要求；B 端封禁能力（`0007`）上线后，
  再决定是否对昵称做检测。**若届时要改，会新增规格而不是改本 change。**
- **`homeCityCode` 允许多城吗**（用户常住地可能是「上海 / 杭州」双城）？
  判定：本期单城（`homeCityCode` 单值），与 `Activity.city` 单值一致。
  多城是产品问题，等真有人提再说。
