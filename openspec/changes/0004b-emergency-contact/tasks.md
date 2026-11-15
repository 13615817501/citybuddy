# Tasks：紧急联系人加密落库与可见性（0004b-emergency-contact）

> **模块**：账号层的紧急联系人 —— 加密落库 + 仅本人与平台可查
> **能力域**：`account-and-identity`（增量见 [`specs/account-and-identity/spec.md`](specs/account-and-identity/spec.md)）
> **依赖**：`0004a-login-and-account`（已归档 —— 复用 `common/crypto/phone-crypto.ts` 与 `PHONE_ENCRYPTION_KEY`）
> **排期**：roadmap「② 完整度」表第 11 行
> **覆盖需求编号**：A3、A4（紧急联系人部分）
> **实现方案**：[`design.md`](design.md)
> **前置约束**：**本 change 必须先于 `0006a` 归档** —— 0006a 的「按活动列报名人」一旦先落地，
> 明文紧急联系人就有了对外出口
>
> 勾选状态按**实际验证过**的来，没验证的一律留空。
> 每条任务都写明「怎么算完成」—— 验证写在任务描述里，不另开一个总的测试组。

## 0. 开工前必读（不算任务，是硬约束）

- **别改 `phone-crypto.ts` 里手机号那组的密钥派生参数**（salt `citybuddy.phone.v1`、
  info `phone-encrypt` / `phone-hash`）—— 改了库里所有 `users.phone` 密文都解不开，
  `phone_hash` 也会全变（唯一索引与「按手机号查人」一起报废）。紧急联系人用**新的一组**参数。
- **别把明文交给 repository** —— 加密在 service 里做完，repository 的参数类型里只能出现密文。
- **别让报名记录默认带上紧急联系人** —— `toEnrollment()` 的姓名默认 `null`，
  本人视角要**显式**声明（design.md D3）。
- **别手写 `ALTER TABLE`** —— 迁移只走 Prisma（design.md D5）。
- **别在运行时 import `@citybuddy/shared` 的值** —— 只发源码，API 是 CommonJS 且 Nest 依赖
  `emitDecoratorMetadata`，运行时 `require()` 一个 `.ts` 会炸（0003 踩过）。

## 1. 共享契约（`packages/shared`）

> 契约先行：跨端字段只在这里定义，改完再改实现。

- [x] 1.1 `packages/shared/src/contracts/user.ts` 新增 `EmergencyContactSchema`
      （`name` 1–30、`phone` 6–20）与 `UpdateEmergencyContactSchema`（请求体，同字段），
      导出 `EmergencyContact` / `UpdateEmergencyContact` 类型
      —— 验证：`pnpm --filter @citybuddy/shared typecheck` 通过；类型可被引用
- [x] 1.2 `EnrollmentSchema.emergencyContactName` 改为**可空**（非本人视角为 `null`），
      `emergencyContactPhone` 保持非空字符串（恒为掩码）—— **字段集合不变**
      —— 验证：shared 单测断言「姓名可为 null」「电话仍必填」
- [x] 1.3 `packages/shared/src/contracts/common.ts` 的 `ErrorCode` 新增
      `EMERGENCY_CONTACT_NOT_FOUND`（404）
      —— 验证：shared 单测覆盖新增错误码；`pnpm --filter @citybuddy/shared test` 全绿

## 2. 数据模型与迁移（`apps/api/prisma`）

> 涉及数据库结构变更，必须走 Prisma，禁止手写 `ALTER TABLE`（design.md D5）。

- [x] 2.1 `schema.prisma` 新增 `UserEmergencyContact` 模型
      （`userId` UUID 主键、`name` / `phone` 各 `VarChar(200)`、时间戳、`@@map("user_emergency_contacts")`），
      `User` 侧加一对多关系（`onDelete: Cascade`）
      —— 验证：`pnpm --filter @citybuddy/api prisma:validate` 通过
- [x] 2.2 `enrollments.emergency_contact_name` 列宽 `VarChar(30)` → `VarChar(200)`
      —— 验证：`prisma:validate` 通过；列宽够装密文（30 字中文 ≈ 90 字节 → base64 密文 ≈ 160 字符）
- [x] 2.3 **生成 Prisma 迁移文件**（`prisma:migrate`）：建表 + 改列宽
      —— 验证：迁移文件已入库；`prisma migrate diff` 三处检查
      （status / schema 漂移 / 迁移历史漂移）**全部 empty**
- [x] 2.4 写**回填脚本** `apps/api/prisma/backfill-emergency-contact.ts`：
      把 `enrollments` 里的明文姓名与电话加密写回（**幂等**：`v1.` 前缀跳过），
      并按每个用户**最近一次报名**播种 `user_emergency_contacts`（没有则不建）
      —— 验证：脚本连跑两次结果一致（第二次不改任何行）；
      回填后 `enrollments` 的两列全部是 `v1.` 前缀；`user_emergency_contacts` 有播种行
- [x] 2.5 迁移前备份 `enrollments` 表（`pg_dump`），并把备份路径记进本 change 的归档说明
      —— 验证：备份文件存在且可读（行数与迁移前一致）

## 3. 后端 —— 加密工具（`apps/api/src/common/crypto`）

- [x] 3.1 `phone-crypto.ts` 抽出接受 `salt` + `info` 的通用加解密内核，
      **手机号那组的 salt 与 info 一个字不改**，导出签名与行为不变
      —— 验证：`phone-crypto.spec.ts` 既有断言**全部仍然通过**（回归）
- [x] 3.2 新增 `encryptEmergencyContact` / `decryptEmergencyContact`：
      独立 salt `citybuddy.emergency.v1` + 独立 info `emergency-contact-encrypt`，
      密文格式沿用 `v1.<iv>.<ct>.<tag>`（便于回填脚本用同一套判断）
      —— 验证：单测覆盖「往返一致」「两次加密密文不同」
      「紧急联系人密文**不能**用手机号的密钥解出来」
- [x] 3.3 补一条回归断言：**用手机号那组参数加密的历史密文仍能解密**
      —— 验证：`phone-crypto.spec.ts` 里该用例通过

## 4. 后端 —— 紧急联系人模块（`apps/api/src/modules/emergency-contact`）

- [x] 4.1 新建模块（controller / service / repository / dto），并在 `app.module.ts` 注册
      —— 验证：`pnpm --filter @citybuddy/api typecheck` 通过；模块可被实例化
- [x] 4.2 `EmergencyContactService.mine(userId)`：读账号级记录 → **解密** → 返回明文；
      没有记录 → 404 `EMERGENCY_CONTACT_NOT_FOUND`
      —— 验证：单测覆盖「有记录返回明文」「无记录 404 且错误码正确」
- [x] 4.3 `EmergencyContactService.save(userId, dto)`：**只允许本人写自己的**（从令牌取 userId，
      不接受请求体里的 userId）→ 加密 → upsert 账号级记录 → 返回明文
      —— 验证：单测覆盖「首次创建」「再次提交以本次为准覆盖」「库里存的是密文」
- [x] 4.4 `GET /api/v1/emergency-contacts/me` + `PUT /api/v1/emergency-contacts/me`：
      需登录；请求 DTO 校验姓名长度与电话长度；响应 DTO 补 `@ApiProperty` 中文说明
      —— 验证：Swagger 里两个端点的字段都有中文说明；未登录 401
- [x] 4.5 平台查询：`AdminService` 加「按 userId 查紧急联系人」，
      `AdminController` 加 `GET /admin/users/{userId}/emergency-contact`
      （类上已有 `@Roles("operator", "admin")`）
      —— 验证：单测覆盖「`operator`/`admin` 放行并返回明文」「`member` 403」
      「用户不存在 404」
- [x] 4.6 平台查询的**权限边界**：普通用户即便知道别人的 userId 也拿不到
      —— 验证：单测断言 `member` 令牌请求平台端点返回 403，且响应体不含姓名与电话

## 5. 后端 —— 报名路径加密（`apps/api/src/modules/enrollment`）

- [x] 5.1 `enrollment.service.ts` 在拿到 DTO 后**立刻加密**姓名与电话，
      再把**密文**交给 repository（repository 的参数类型里不出现明文字段）
      —— 验证：单测断言 repository 收到的参数不是明文
- [x] 5.2 `enrollment.repository.ts` 的 `enrollWithQuota()` 在**同一事务**里
      upsert 账号级紧急联系人记录（一人一行）
      —— 验证：单测断言「报名成功后账号级记录 == 报名快照的明文」
- [x] 5.3 报名失败（名额已满 / 活动不存在）时**不动**账号级已保存的紧急联系人
      —— 验证：单测断言报名被拒后账号级记录保持原值
- [x] 5.4 `toEnrollment()` 的紧急联系人姓名**默认 `null`**（安全默认值）；
      本人视角由调用方**显式**传明文姓名；电话**恒为掩码**
      —— 验证：单测断言「不传姓名 → 响应里姓名是 null」「传了 → 是明文」
      「电话永远是掩码」
- [x] 5.5 `listMine` 是本人视角 → 解密每行的姓名后返回；**其它视角拿不到明文**
      —— 验证：单测覆盖 `listMine` 返回本人明文姓名；模拟他人视角时姓名为 null

## 6. 契约生成与防漂移（`packages/api-client`）

- [x] 6.1 `pnpm codegen` 重生成 `openapi.json` 与 `packages/api-client`
      —— 验证：连续跑两次 `pnpm codegen`，第二次 `git diff --exit-code` 输出为空
- [x] 6.2 更新 `apps/api/test/dto-drift.spec.ts`：mapper 返回的 key 集合 == DTO 属性集合
      （姓名改可空后仍是同一个 key）
      —— 验证：故意改 DTO 一个字段名 → 该单测失败
- [x] 6.3 生成结果与今天的 `EnrollmentDto` **字段集合逐字段对齐**
      （只有「姓名可空」这一处语义变化，字段名与数量不变）
      —— 验证：对照 design.md D4 的清单逐字段核对

## 7. 集成与真链路验证

> 跨边界验证。每个模块的固定收尾 —— 两次栽在「没有真打过 HTTP 边界」上，见 roadmap。

- [x] 7.1 冒烟脚本加一条**紧急联系人链路**检查：
      本人 `PUT /emergency-contacts/me` → `GET /emergency-contacts/me` 回读到明文 →
      用 `member` 令牌请求平台端点 → 403
      —— 验证：`pnpm --filter @citybuddy/api smoke` 全绿
- [x] 7.2 冒烟脚本加一条**平台可见**检查：用真密钥签一个带 `operator` 角色的令牌
      （脚本里已有 `signJwt`）→ 平台端点返回该用户的紧急联系人明文
      —— 验证：同上；且 `member` 令牌打同一个端点是 403
- [x] 7.3 冒烟脚本加一条**报名不落明文**检查：报名后直接查库，
      `emergency_contact_name` / `emergency_contact_phone` 都是 `v1.` 前缀
      —— 验证：同上（需要 `DATABASE_URL`，脚本从 `.env` 读，**只读不打印**）
- [x] 7.4 全量回归：`pnpm typecheck` / `pnpm lint` /
      `pnpm --filter @citybuddy/api test` / `pnpm --filter @citybuddy/shared test`
      —— 验证：**贴真实输出**（不接受「应该能过」）
- [x] 7.5 `openspec validate 0004b-emergency-contact --type change` 与 `openspec validate --all` 通过
      —— 验证：两条命令均通过

## 8. 文档与收尾

- [ ] 8.1 `docs/api/README.md`：C 端接口清单加紧急联系人两个端点；
      B 端清单加平台查询端点；错误码表加 `EMERGENCY_CONTACT_NOT_FOUND`
      —— 验证：表里的路径与 HTTP 状态与实现一致
- [ ] 8.2 `docs/plan/roadmap.md`：「② 完整度」表第 11 行状态更新；
      模块总表里标注 **0004b 已先于 0006a 落地**（顺序约束已兑现）
      —— 验证：表里 0004b 行显示已归档日期与达成情况
- [ ] 8.3 `docs/notes/pitfalls.md`：本模块踩到的坑**当场记**
      （尤其「注释写着加密、代码写的是明文」这条 —— 它比真 bug 更危险，因为读代码的人会相信注释）
      —— 验证：笔记里有「症状 → 根因 → 修法」三段，且注明是预防性还是已踩
- [ ] 8.4 交接单：写 `docs/handoff/` 交接单，含「三十秒版」「别改回去」
      「易错点」「环境 / 启动坑」「外部依赖」「参考索引」六节
      —— 验证：下一个会话只读这一份就能开工

## Action Items（移交给后续模块）

> 归档前自测（`qa-report.md`）发现的、**不属于本模块**的事项 ——
> 按约定，Action Item 必须落到文件里，不能只写在对话中。

- **P2** `0006a` 接「按活动列报名人」时**必须复用 `toEnrollment(row)` 的默认参数**
  —— 非本人视角不要传姓名，否则紧急联系人就漏给了团长。
  已写进 `openspec/changes/0006a-enrollment-core/tasks.md` 的 0.5。
- **P2** 平台查看紧急联系人的**审计留痕** → 归 `0007`（`trust-safety` 能力）。
- **P3** 紧急联系人姓名的脱敏展示（如「张*」）→ 归 C 端页面 `0008c`。

## 完成定义（Definition of Done）

- [x] `pnpm typecheck` / `pnpm lint` 通过（贴真实输出）
- [x] 相关单测通过，且**新逻辑有测试**：密文往返、密钥分离、报名不落明文、
      视角矩阵（本人 / 其他报名者 / 团长 / 平台 / 未登录）、回填脚本幂等
- [x] 跨端契约改动已同步 `packages/shared` 并重新生成 `packages/api-client`（codegen 无漂移）
- [x] 数据库变更已生成迁移文件，且 `prisma migrate diff` 三处检查全部 empty
- [x] spec delta 与实现一致（本文件全部勾选）
- [x] `openspec validate --all` 通过

## Workflow follow-up

- 归档：确认所有 task 已勾选 → `openspec validate --all && /opsx:archive 0004b-emergency-contact`
- **归档顺序**：0004b 必须**先于** 0006a 归档（0006a 的「按活动列报名人」依赖本模块的可见性口径）
- 归档后更新 `docs/plan/roadmap.md` 该行状态与 `pnpm plan` 的输出
