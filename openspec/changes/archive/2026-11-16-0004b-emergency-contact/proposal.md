# Change：紧急联系人加密落库与可见性（0004b-emergency-contact）

> **模块**：账号层的紧急联系人 —— 加密落库 + 仅本人与平台可查
> **能力域**：`account-and-identity`（行为规格已存在于 `openspec/specs/account-and-identity/spec.md`）
> **依赖**：`0004a-login-and-account`（已归档 —— **复用它的 `phone-crypto` 加密工具与主密钥**）
> **排期**：roadmap 模块总表「② 完整度」表第 11 行（1.0 人日）
> **覆盖需求编号**：A3（紧急联系人仅本人与平台可见）、A4（紧急联系人加密部分；手机号部分归 `0004a`）
> **可归档最低条件**（见 `docs/plan/roadmap.md`）：
> 加密落库；仅本人与平台可查；其他用户与发起人不可见
> **顺序约束**：**0004b 必须排在 `0006a` 前面** —— 报名侧（`0006a`）要接「按活动列报名人」，
> 那个接口一旦先落地，明文紧急联系人就有了对外出口

## Why

`enrollments.emergency_contact_phone` 这一列**明文存着紧急联系人电话**。

- `apps/api/src/modules/enrollment/enrollment.service.ts:92` 把 DTO 里的值原样交给 repository；
- 列宽是 `@db.VarChar(200)` —— 这是**给密文留的位**（`users.phone` 装密文时也是 200）；
- 列注释写着「加密存储，不回传明文」。

**注释是对的，代码是错的**：库里躺的是明文，注释只描述了意图。

第二处更隐蔽：**紧急联系人姓名明文出现在报名记录的响应里** ——
`toEnrollment()` 直接回传 `row.emergencyContactName`。今天还没有「按活动列报名人」的接口
（那在 `0006a`），所以这个泄漏暂时**没有出口**；一旦 0006a 把它接上，团长就能看到每个报名者
紧急联系人的姓名 —— 直接违反 PRD 硬约束「紧急联系人仅本人与平台可见（活动发起人与其他报名者均不可见）」。

这就是「0004b 必须排在 0006a 前面」的原因：**不是先做哪个更好，而是后做哪个就来不及**。
0006a 的「按活动列报名人」一旦先落地，紧急联系人就有了对外出口，而明文已经写进库里了。

第三件事：PRD 把「手机号与紧急联系人加密存储」写成**一条**硬约束，
0004a 只做了手机号那一半，紧急联系人这一半至今是空的（`openspec/specs/account-and-identity/spec.md`
里的 A3/A4 两条 Requirement 写着，但没实现）。

一句话：**紧急联系人现在既没加密、也快要有出口了**。这两件事必须在同一个模块里一起解决。

## What Changes

- **紧急联系人改为密文落库**（姓名与电话都加密）：
  复用 `0004a` 的 `common/crypto/phone-crypto.ts`（HKDF 派生 + AES-256-GCM + `v1.` 版本前缀），
  **为紧急联系人派生独立的子密钥**（独立 salt + 独立 info），不与手机号共用一把加密密钥。
  报名写入时加密，库里的 `emergency_contact_name` / `emergency_contact_phone` 一律是密文。
- **新增账号级紧急联系人存储**（`user_emergency_contacts`，一人一行）：
  紧急联系人是**账号的属性**，不是「某次报名的属性」——它要在多次报名之间被复用、被更新、
  被本人回读、被平台在事故场景下查询。为此新增一张表：姓名与电话均为密文。
- **报名时同步保存到账号**：报名提交的紧急联系人以**本次填写为准**写入账号级存储
  （与主规格 E2「修改已保存的紧急联系人 → 以本次填写为准」一致），并与报名记录写在**同一事务**里。
- **可见性按「仅本人与平台」落死**：
  - 新增 `GET /api/v1/emergency-contacts/me` —— **本人**回读自己的紧急联系人（明文）；
  - 新增 `PUT /api/v1/emergency-contacts/me` —— **本人**设置 / 更新；
  - 新增 `GET /api/v1/admin/users/{userId}/emergency-contact` —— **平台**（`operator` / `admin`）按用户查（明文）；
  - 报名记录里的紧急联系人**电话恒为掩码**，**姓名只对本人可见**（他人与活动发起人拿不到该字段）。
- **报名记录的映射改成「默认不可见」**：`toEnrollment()` 默认不返回紧急联系人姓名，
  必须由调用方显式声明「这是本人视角」才带出 —— 0006a 接「按活动列报名人」时，
  不改一行代码就拿不到紧急联系人（**安全默认值**）。
- **数据变更**（需 Prisma 迁移）：
  - 新增表 `user_emergency_contacts`（`user_id` 主键 + `name` / `phone` 密文列）；
  - `enrollments.emergency_contact_name` 列宽 `VarChar(30)` → `VarChar(200)`（装不下密文）；
  - 现有**明文**数据由幂等回填脚本加密（`0004a` 已有同类脚本 `prisma/backfill-phone.ts` 可参照）。
- **新增错误码**：`EMERGENCY_CONTACT_NOT_FOUND`（本人尚未填写紧急联系人，404）。
- **跨端契约变更**：`packages/shared` 的 `EmergencyContact` 为**新增**；
  `Enrollment.emergencyContactName` 由**必填字符串**改为**可空**（非本人视角为 `null`）——
  详见「Impact」里的破坏性变更说明。

### Out of Scope（本次不做）

- **报名本身的规则** —— 必填校验、并发占名额、截止后拒报、活动不可报名时拒报：
  全部归 `0006a`（其预置规格 `openspec/changes/0006a-enrollment-core/` 已写明
  「紧急联系人加密存储归 `0004b`，0006a 只做必填校验」）。本模块只把**存储与可见性**做对。
- **B 端运营账号登录（A2）** —— 归 `0007` 的第一个 checkpoint（原 `0004c`）。
  本模块提供**受角色保护的**平台查询接口，但「运营怎么登录进来」不在这里；
  端点与鉴权用单元测试覆盖（构造带 `operator` 角色的令牌），不依赖 B 端登录已上线。
- **报名页的「带出已保存的紧急联系人」交互** —— 归 `0006a` / C 端页面（`0008c`）。
  本模块交付的是「能读到自己已保存的紧急联系人」这个**接口**，前端怎么用不在这里。
- **平台查看紧急联系人的审计留痕** —— 属 `trust-safety` 能力的风控台账，归 `0007`。
  本模块**先不写**审计表，避免在能力域之外造新表；但接口的权限边界按「角色 + 路径」收死，
  将来加审计时不需要改这里的可见性逻辑。
- **密钥轮换机制** —— `0004a` 已留位置（`v1.` 版本前缀 + 可重算），本模块不实现轮换脚本。
- **紧急联系人姓名的脱敏展示策略**（如「张*」）—— 主规格只要求「本人与平台可见」，
  没有要求掩码；掩码是展示层的事，本模块的接口要么给本人明文、要么根本不给。

## Capabilities

### New Capabilities

- 无。账号体系的能力域 `account-and-identity` 已存在，本 change 在其内增量，
  不另造近似重复的能力名。

### Modified Capabilities

- `account-and-identity` —— 三条增量：
  1. **MODIFIED**「紧急联系人仅本人与平台可见」：把「可见」写成**可核对的行为**——
     本人能回读自己的紧急联系人、平台能按用户查到、**活动发起人与其他报名者拿不到**
     （报名名单里不出现紧急联系人字段），未授权的请求被拒。
  2. **MODIFIED**「手机号与紧急联系人加密存储」：明确**姓名与电话都是密文**，
     补「密文可解密回读」「报名列表场景返回掩码」「非本人视角不返回紧急联系人字段」三条。
  3. **ADDED**「紧急联系人保存在账号上并随报名更新」：紧急联系人是**账号级**的一处记录，
     报名提交时以本次填写为准更新它，且与报名记录原子地写入。

> 规格增量见 [`specs/account-and-identity/spec.md`](specs/account-and-identity/spec.md)。

## Impact

- **受影响代码**：
  - `apps/api/src/common/crypto/phone-crypto.ts`（抽出通用的加解密内核 + 新增紧急联系人子密钥）
  - `apps/api/src/modules/emergency-contact/`（**新增模块**：controller / service / repository / dto）
  - `apps/api/src/modules/enrollment/`（`enrollment.service.ts` 加密写入；`toEnrollment` 可见性默认关闭）
  - `apps/api/src/modules/admin/`（新增平台查询端点）
  - `apps/api/prisma/schema.prisma`（新增 `user_emergency_contacts` 表 + 放宽一列列宽）
  - `apps/api/prisma/backfill-emergency-contact.ts`（**新增**：明文 → 密文的幂等回填脚本）
  - `packages/shared/src/contracts/`（新增 `EmergencyContact` schema；`Enrollment` 的姓名改可空；新增错误码）
- **受影响端**：业务后端（`apps/api`）+ 共享契约（`packages/shared`）+ 生成客户端（`packages/api-client`）。
  **前端不改动** —— C 端页面在 `0008a` / `0008c`，B 端页面在 `0007`。
- **数据变更**（需 Prisma 迁移，**禁止手写 `ALTER TABLE`**）：
  - 新增表 `user_emergency_contacts`（`user_id` UUID 主键、`name` / `phone` 各 `VarChar(200)` 密文、时间戳）；
  - `enrollments.emergency_contact_name`：`VarChar(30)` → `VarChar(200)`；
  - `enrollments.emergency_contact_phone`：**不变**（本来就是 200）；
  - 回填脚本把现有**明文**行加密（幂等：已是 `v1.` 前缀的跳过），
    并按用户最近一次报名**播种**账号级记录（没有则建）。
- **跨端契约变更**：
  - `packages/shared` **新增** `EmergencyContact`（`name` + `phone`）与 `UpdateEmergencyContact`（请求体）——
    纯新增，不改已有字段。
  - `packages/shared` **新增**错误码 `EMERGENCY_CONTACT_NOT_FOUND` —— 纯新增。
  - **破坏性变更（唯一一处）**：`Enrollment.emergencyContactName` 由
    `z.string().min(1).max(30)` 改为**可空**（非本人视角返回 `null`），且语义从
    「报名人的紧急联系人姓名」收窄为「**仅本人视角**可见的紧急联系人姓名」。
    **兼容期策略**：`apps/app` 与 `apps/admin` **尚未引用** `packages/api-client`
    （C 端页面在 `0008a` 才建），**无现存调用方需要迁移**，因此不需要版本前缀；
    `0006a` 之后接「按活动列报名人」时按新语义写（默认拿不到紧急联系人）。
    为降低风险，本 change 内必须保证：**生成结果与今天的 `EnrollmentDto` 字段名逐字段对齐**
    （字段集合不变，只有姓名从「必有」变成「可空」），并让防漂移单测同步更新。
- **配置变更**：**无** —— 复用 `0004a` 的 `PHONE_ENCRYPTION_KEY`（同一把主密钥，
  派生出不同的子密钥），不新增环境变量。
- **外部依赖**：无新增。
- **文档变更**：`docs/api/README.md`（接口清单 + 错误码表）、
  `docs/plan/roadmap.md`（「② 完整度」表第 11 行状态）、
  `docs/notes/pitfalls.md`（本次踩到的坑当场记）。

## Risks

| 风险                                     | 影响                               | 缓解                                                                                   |
| ---------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------- |
| 只加密了电话、姓名仍是明文               | 姓名也是 PII，库被拖走就泄漏       | 姓名与电话**都加密**；回填脚本把历史明文一并加密                                       |
| 0006a 先落地，名单接口把紧急联系人带出去 | 违反 PRD 硬约束                    | 本 change 排在 0006a 前面；`toEnrollment` **默认不返回**姓名，名单接口不改代码也拿不到 |
| 加密密钥与手机号共用一把                 | 一把密钥泄露 ⇒ 两个域一起失守      | HKDF 用**独立 salt + 独立 info** 派生出紧急联系人子密钥；不共用                        |
| 平台可查 ⇒ 内部人员滥查                  | 隐私事故                           | 平台查询限在**独立端点**且要 `operator`/`admin` 角色；审计留痕归 `0007`                |
| 回填脚本重复执行把密文加密两次           | 数据被加密成乱码、紧急联系人不可读 | 回填脚本**幂等**：已是 `v1.` 前缀的跳过；连跑两次结果一致                              |
| 「本人可见」被实现成「所有人可见」       | 漏洞比不实现更严重                 | 可见性由**独立端点 + 角色守卫**承担，报名记录里默认不带；单测逐条覆盖视角矩阵          |
