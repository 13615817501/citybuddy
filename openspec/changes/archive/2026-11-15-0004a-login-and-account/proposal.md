# Change：登录与账号（0004a-login-and-account）

> **模块**：C 端账号链路 —— 微信授权登录 → 首次建号/回访更新 → 签发令牌；手机号加密落库
> **能力域**：`account-and-identity`（行为规格已存在于 `openspec/specs/account-and-identity/spec.md`）
> **依赖**：`0003-retrieval-pipeline`（已归档，本 change 承接它留下的 `User.homeCityCode` 缺口）
> **排期**：W2 前半
> **覆盖需求编号**：A1（微信授权登录）、A4（手机号加密部分；紧急联系人部分归 `0004b`）
> **可归档最低条件**（见 `docs/plan/roadmap.md` 模块总表第 3 行）：
> 微信授权能换令牌并建号；手机号加密落库；建号写入常住区域与偏好；未登录 401

## Why

MVP 演示链路的第一环是「登录」，而现在能跑通的只有开发期短信登录（`POST /auth/login/sms`）——
**微信授权登录没做**，而微信小程序是主形态，真实授权登录是演示必需。补上它时，有三处账号基础缺口必须在
「建号」这一环一次做对，否则后面每个模块都要回来补：

1. **手机号要加密落库（A4）**，但 `users.phone` 现在是 `@unique`。AES-GCM 每次加密的密文都不同，
   直接把密文塞进唯一列，同一个手机号两次登录会插出两行 —— 唯一性静默失效、查重失效。
   这是**预防性**的坑：现在不踩，等 `0006b` 要用团长手机号时才会炸。
2. **建号时就要把常住区域与偏好标签写全**。这是路线图「顺序倒置⑦」留下的接口：
   `discovery.service.ts` 里 `User.homeCityCode` 至今没有落地，检索侧只能拿产品默认城市兜底
   （`apps/api/src/modules/discovery/discovery.service.ts:369` 明确写了这句话）。
   补在 0004a 建号这一刻最省事——晚了就要单独开一个「补录入口」。
3. **响应体在 Swagger 里没有 schema**（roadmap 缺口台账⑦）。这是 `packages/api-client` 里
   `ActivityDto` 只能**写死模板**的根因：codegen 脚本拿不到 Activity 的 schema，
   只能把字段列表硬编码在生成脚本里。0004a 是这个缺口的归属模块。

一句话：登录是账号体系的入口，入口处该定死的三件事（唯一性、初始画像、契约形状）现在定，
比后面拆开补便宜得多。

## What Changes

- **新增微信授权登录端点** `POST /api/v1/auth/login/wechat`：
  授权凭证 → 微信侧校验 → 识别微信身份 → 首次建号或回访更新 → 签发访问令牌与刷新令牌。
  响应带令牌与用户资料（含信用分、偏好标签、常住区域）。
- **建号一次写全**：微信身份、昵称、头像、加密后的手机号（可选）、偏好标签（可选）、常住区域（可选）。
  回访登录只更新资料，**不覆盖也不清空**建号时写入的偏好标签与常住区域。
- **手机号加密落库（A4）**：手机号以密文存储；账号唯一性改由手机号的**确定性摘要**承担，
  查用户一律按摘要查。密钥走环境变量，不进代码库。
- **用户资料新增常住区域**：以行政区划编码记录（城市 + 区域），中文名只用于展示 ——
  与 `0003` 的结构过滤口径一致；检索侧改为优先使用用户常住城市，缺失时才回落默认城市。
- **偏好标签与常住区域成为建号的一部分**：标签取值限定在共享契约约定的有限集合内，
  区域编码须在行政区划字典内，非法取值**拒绝登录并说明原因**（不做静默丢弃）。
- **补响应体 DTO（roadmap 缺口⑦）**：给 C 端已上线的 200 响应补 Swagger schema，
  并让 `packages/api-client` 的类型**真正由 OpenAPI 生成**，而不是写死模板。
- **新增错误码**：`PHONE_IN_USE`（手机号已归属其他账号）、`WECHAT_AUTH_FAILED`（授权凭证无效或微信侧不可用）。

### Out of Scope（本次不做）

- **B 端运营账号登录** —— 归属 `0007` 的第一个 checkpoint（原 `0004c`）。拉进来会撑爆模块人日上限。
- **紧急联系人加密与可见性** —— 归属 `0004b`（A3 + A4 的紧急联系人部分）。本 change 只做手机号。
- **C 端页面**（授权按钮、偏好标签选择器、常住区选择器）—— 归属 `0008a`（C01 设计稿）。
  本 change 只提供接口与契约。
- **账号注销 / 资料编辑 / 换绑手机号** —— 无规格、无归属模块，留后续迭代。
- **微信开放平台 unionid、多主体、公众号/小程序打通** —— MVP 只做单个小程序主体。
- **登录限流与风控**（同 IP 高频尝试）—— 未列入 35 条需求，不自行扩张。
- **B 端（admin）接口的响应体 DTO** —— B 端接口在 `0007` 才有真实形态，
  本 change 只补 C 端已上线的 200 响应，避免给占位实现定型。
- **短信登录入口的改造** —— 现有短信登录已通且行为不变，本 change 只在其旁边加一条微信通道。

## Capabilities

### New Capabilities

- 无。账号体系的能力域 `account-and-identity` 已存在，本 change 在其内增量，
  不另造近似重复的能力名。

### Modified Capabilities

- `account-and-identity` —— 四条增量：
  1. **MODIFIED**「支持微信授权登录」：首次建号改为「写入本次提交的偏好标签与常住区域」
     （原规格写的是「偏好标签为空」），并补「授权凭证无效」「微信侧不可用」「账号被封禁」
     三个错误路径；明确**回访登录不动偏好标签与常住区域**。
  2. **ADDED**「首次建号时写入偏好标签与常住区域」：偏好标签取值限定在约定集合内，
     区域编码须在字典内，非法取值**拒绝登录**（与 0003 对 AI 识别结果的「丢弃 + 告警」容错口径相反，
     理由见 design.md D5）。
  3. **MODIFIED**「手机号与紧急联系人加密存储」：补「同一手机号只对应一个账号」
     「手机号归属冲突」「加密后仍可查回」三条（紧急联系人部分原文保留，行为不变，归 `0004b` 实现）。
  4. **ADDED**「未登录访问受保护资源返回未授权」：未携带令牌、令牌无效或过期都返回未授权，
     且不泄露资源内容。

> 规格增量见 [`specs/account-and-identity/spec.md`](specs/account-and-identity/spec.md)。

## Impact

- **受影响代码**：
  - `apps/api/src/modules/auth/`（新增微信登录、`code2session` 客户端、手机号加密工具）
  - `apps/api/src/common/crypto/`（新增加解密与摘要模块）
  - `apps/api/src/modules/activity/dto/`、`enrollment/dto/`、`discovery/dto/`（补响应体 DTO）
  - `apps/api/prisma/schema.prisma`（`users` 加列 + 改列）
  - `apps/api/src/modules/discovery/discovery.service.ts`（用户常住城市接入）
  - `packages/shared/src/contracts/user.ts`（`User` 加 `cityCode` / `districtCode`；新增登录请求/响应 schema）
  - `packages/api-client/codegen.mjs`（由「写死模板」改为「按 OpenAPI 真正生成」）
- **受影响端**：业务后端（`apps/api`）+ 共享契约（`packages/shared`）+ 生成客户端（`packages/api-client`）。
  **前端不改动** —— C 端页面在 `0008a`。
- **数据变更**（需 Prisma 迁移）：
  - `users` 加 `phone_hash`（确定性摘要，唯一索引）、`home_city_code`、`home_district_code`；
  - `users.phone` 去掉 `@unique`、列宽从 `VarChar(20)` 放宽到 `VarChar(200)`（装密文）。
- **跨端契约变更**：
  - `packages/shared` 的 `User` **新增** `cityCode` / `districtCode` 两个可空字段 —— 纯新增，不改已有字段。
  - `packages/shared` **新增**微信登录的请求/响应 schema —— 纯新增。
  - **破坏性变更（唯一一处）**：`packages/api-client` 的类型从「手写模板」切换为「按 OpenAPI 生成」，
    `ActivityDto` 等类型的**来源**变了，字段名以生成的 DTO 为准。
    **兼容期策略**：当前 `apps/app` 与 `apps/admin` **尚未引用** `packages/api-client`
    （C 端页面在 `0008a` 才建），因此**无现存调用方需要迁移**，不需要版本前缀；
    等 `0008a` 首次接入时直接按生成类型写。
    为降低风险，本 change 内的生成器必须保证：**生成结果与今天的 `ActivityDto` 字段名逐字段对齐**
    （对齐清单见 design.md D7），使这次切换对后续模块是无感知的。
- **外部依赖**：微信 `code2session` 需要 `AppID` / `Secret`。缺失时开发期可用固定授权码放行，
  但**生产环境必须关闭该放行**（本 change 内有对应测试）。
- **配置变更**：新增环境变量 `WECHAT_APP_ID`、`WECHAT_APP_SECRET`、`WECHAT_DEV_CODE`（开发期固定码）、
  `PHONE_ENCRYPTION_KEY`。需同步 `.env.example` 与 `docs/api/README.md`。
- **文档变更**：`docs/api/README.md` 的接口清单与错误码表、`docs/plan/roadmap.md` 的缺口台账⑦状态。

## Risks

| 风险                               | 影响                         | 缓解                                                                 |
| ---------------------------------- | ---------------------------- | -------------------------------------------------------------------- |
| 加密后唯一性失效（把密文当唯一键） | 同一手机号插出多行、查重失效 | 用确定性摘要做唯一索引，密文列不参与唯一性；单测覆盖往返与唯一性     |
| 首次建号与回访混在一起             | 每次登录清空用户偏好         | 两个分支显式分开；回访分支只更新资料；单测断言回访不动偏好与区域     |
| 回访登录顺带覆盖偏好               | 用户改过的偏好被登录动作冲掉 | 回访分支忽略偏好与区域字段（更新入口在 `0008a` 偏好设置页）          |
| 错误码泄露「该手机号已注册」       | 手机号可被枚举探测           | 凭证错误一律 401 且不区分用户是否存在；归属冲突用独立的 422 语义     |
| 开发期固定码放行漏到生产           | 任何人都能伪造身份登录       | 放行条件绑定 `NODE_ENV !== production`；**有专门的测试覆盖生产分支** |
| codegen 从写死模板改成真生成       | 生成结果与现有前端预期不一致 | 先对齐字段清单再改生成器；`pnpm codegen` 重跑必须无漂移              |
| 微信 `code2session` 联调不可用     | 演示时登录走不通             | 开发期固定码兜底；真实授权需 AppID/Secret，列为演示的前置依赖        |
