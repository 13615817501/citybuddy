# Tasks：报名核心与名额（0006a-enrollment-core）

> **分组顺序**：契约 → 后端 → 测试 → 端到端 → 文档。
> 每组**自带**该组要求的测试与文档 —— 不把它们堆到最后（晚出的测试一失败，
> 失败会一路回传到前面每一组，逼着返工）。
>
> **本次没有 AI 组、没有前端组**：`0006a` 不碰 `apps/ai-service`，
> C 端页面（活动详情页头像、报名表单）归 `0008a`。
>
> **本次没有数据库结构变更** ⇒ **不产生迁移文件**（`prisma/schema.prisma` 不动）。
>
> **口径与取舍见 [`design.md`](design.md)**：D1 原子护栏 · D2 截止口径 ·
> D4 紧急联系人复用 · D5 名单结构 · D7 两层验证 · D8 重复报名 · D9 错误码表。

## 1. 契约（`packages/shared`）

- [ ] 1.1 `CreateEnrollmentSchema` 的 `emergencyContactName` / `emergencyContactPhone`
      由**必填改为可选**（`.optional()`），注释写明「省略时复用账号上已保存的」。
      **验证**：`packages/shared` 的 vitest 通过（`pnpm --filter @citybuddy/shared test`），
      新增一条断言：省略两字段时 schema 仍校验通过。
- [ ] 1.2 `ErrorCode` 新增 `EMERGENCY_CONTACT_REQUIRED`（422），
      注释写明「缺紧急联系人姓名或电话 —— 与 `AGREEMENT_REQUIRED` 同族」。
      **验证**：`packages/shared` 的 vitest 通过。
- [ ] 1.3 新增 `ActivityParticipantSchema` / `ActivityParticipant`：
      `userId` / `userNickname` / `userAvatarUrl` / `status` / `createdAt`，
      注释写明「**不含**紧急联系人姓名 / 电话 / 入场暗号」。
      **验证**：shared 单测断言字段集合恰好是这五项。

## 2. 后端 —— 报名资格判定与原子占名额（`apps/api`）

> 对应 design.md D1 / D2 / D3 / D8。

- [ ] 2.1 `enrollment.repository.ts` 的 `enrollWithQuota()` 改成
      **一条带 `where` 护栏的条件更新**完成「资格判定 + 占名额」：
      护栏 = `status notIn (CANCELLED, OFFLINE)` + `scheduledAt > now` +
      `enrolledCount < capacity`，自增与护栏在**同一条语句**里；
      查询补上 `scheduledAt` 字段。
      **验证**：`apps/api/test/enrollment.spec.ts` 断言传给数据层的 `where`
      里三条护栏都在、且 `enrolledCount` 是 `increment` 而不是「读出来 + 1」。
- [ ] 2.2 护栏命中 0 行时**重新读一次活动**判定原因，抛对应哨兵错误：
      不存在 → `ACTIVITY_NOT_FOUND`；`CANCELLED` → `ACTIVITY_CANCELLED`；
      `OFFLINE` → `ACTIVITY_OFFLINE`；`now >= scheduledAt` → `ENROLLMENT_CLOSED`；
      否则 → `ACTIVITY_FULL`。
      **验证**：单测逐个构造这五种情形，断言哨兵错误码一一对应。
- [ ] 2.3 活动转 `FULL` 的第二条更新**同样带 `status notIn (CANCELLED, OFFLINE)` 护栏**
      —— 防止把并发发生的「取消」覆盖回 `FULL`。
      **验证**：单测断言第二条更新的 `where` 里带 `status` 护栏。
- [ ] 2.4 同一用户并发重复报名时，数据库唯一约束冲突映射成哨兵
      `ENROLLMENT_DUPLICATED`；**映射必须放在 `$transaction` 之外**
      （事务内语句失败后事务已 aborted，继续查只会拿到更困惑的错误）。
      **验证**：单测模拟约束冲突，断言抛的是 `ENROLLMENT_DUPLICATED` 而不是原始异常。
- [ ] 2.5 更新 `apps/api/test/emergency-contact.spec.ts` 里既有的
      「报名与账号级紧急联系人原子写入」用例（repository 内部实现变了，
      旧的 `tx.activity.findUnique` mock 不再匹配新流程）。
      **验证**：`pnpm --filter @citybuddy/api test` 全绿。

## 3. 后端 —— 报名服务的错误码与紧急联系人复用（`apps/api`）

> 对应 design.md D4 / D9。

- [ ] 3.1 `AGREEMENT_REQUIRED` 的 HTTP 状态从 **400 修正为 422**
      （`docs/api/README.md` 的错误码表一直写的是 422 —— 实现与文档不符）。
      **验证**：单测断言状态码 422 + 错误码 `AGREEMENT_REQUIRED`。
- [ ] 3.2 `EmergencyContactService` 新增 `saved(userId)`：
      返回**明文**或 `null`，**不抛异常**（`mine()` 未填时抛 404，报名路径要的是「没有就是 null」）。
      **验证**：单测断言已存 → 返回明文；未存 → 返回 `null`（不抛）。
- [ ] 3.3 报名服务的紧急联系人取值改成三种情形：
      两个都带 → 用本次并**以本次为准**更新账号级已保存的；
      两个都不带 → **复用**已保存的（账号上也没存过 → 拒绝）；
      **只带一个** → 拒绝。拒绝时错误码 `EMERGENCY_CONTACT_REQUIRED`（422），
      `details` 带上缺失项的字段名。
      **验证**：单测覆盖三种情形 + 「复用时报名记录里存的是**快照**」
      （复用后改账号上的联系人，历史报名记录不变）。
- [ ] 3.4 报名服务把 repository 的哨兵错误映射成 HTTP 异常：
      `ACTIVITY_NOT_FOUND` → 404、`ACTIVITY_CANCELLED` → 409、
      `ACTIVITY_OFFLINE` → 409、`ENROLLMENT_CLOSED` → 422、
      `ACTIVITY_FULL` → 409、`ENROLLMENT_DUPLICATED` → 409。
      **验证**：单测逐个断言「状态码 + 错误码」二元组。
- [ ] 3.5 `docs/api/README.md` 的错误码表补 `ENROLLMENT_CLOSED`（422）、
      `ACTIVITY_CANCELLED`（409）、`ACTIVITY_OFFLINE`（409）、
      `EMERGENCY_CONTACT_REQUIRED`（422），
      并把 `AGREEMENT_REQUIRED` 的状态码对齐成 422。
      **验证**：表里每一行的 HTTP 与代码里实际抛出的状态码一致（逐条核对）。

## 4. 后端 —— 报名人名单接口（`apps/api`）

> 对应 design.md D5 / D6。

- [ ] 4.1 `EnrollmentRepository` 新增 `listByActivity(activityId)`：
      排除 `CANCELLED` 的报名，按报名时间正序，带出用户昵称与**头像**
      （走**独立的 include**，不去改 `EnrollmentRow`，`toEnrollment` 一行不动）。
      **验证**：单测断言 `where` 里排除了 `CANCELLED`、且查了 `avatarUrl`。
- [ ] 4.2 新增 `toActivityParticipant(row)`：
      **经过 `toEnrollment(row)` 的默认参数**（姓名恒 `null`、电话恒掩码），
      再取出昵称 / 状态 / 时间，**暗号不取**，头像另取。
      **验证**：单测断言返回对象里**没有** `emergencyContactName` /
      `emergencyContactPhone` / `secretCode` 三个键。
- [ ] 4.3 `EnrollmentService.listByActivity(activityId)`：
      活动不存在 → 404 `ACTIVITY_NOT_FOUND`；否则返回名单。
      **验证**：单测断言活动不存在时抛 404。
- [ ] 4.4 `EnrollmentController` 新增 `GET /enrollments/activities/:activityId`
      （与报名的 `POST` **同路径不同方法**），并新增 `ActivityParticipantDto`
      （Swagger 注解写明「不含紧急联系人与入场暗号」）。
      **验证**：`pnpm --filter @citybuddy/api test` 全绿；
      `packages/api-client` 的 path 常量**无需新增**（`enrollmentByActivity` 已在）。
- [ ] 4.5 `apps/api/test/dto-drift.spec.ts` 补一条：名单返回对象的字段集合
      与 `ActivityParticipantDto` 声明的一致。
      **验证**：`pnpm --filter @citybuddy/api test` 全绿。
- [ ] 4.6 `docs/api/README.md` 的 C 端接口清单补
      `GET /api/v1/enrollments/activities/{id}`（说明「按活动列报名人」，
      鉴权「是」）。
      **验证**：清单里新增行与控制器里的路由一致。

## 5. 契约生成与跨端产物

- [ ] 5.1 跑 `pnpm codegen` 重新生成 `openapi.json` 与 `packages/api-client`
      （**禁止手改生成物**），连跑两遍确认生成产物没有漂移。
      **验证**：`git diff --exit-code` 对 `openapi.json` 与
      `packages/api-client/src/generated` 都为空。
- [ ] 5.2 `packages/shared/test/` 补一条名单契约的断言
      （字段集合恰好五项、且不含紧急联系人与暗号）。
      **验证**：`pnpm --filter @citybuddy/shared test` 全绿。

## 6. 端到端 —— 冒烟（`apps/api/scripts/smoke-discovery.mjs`）

> 对应 design.md D7：**单测验机制，冒烟打真并发**。

- [ ] 6.1 冒烟补三条「报名被拒」的断言（用 Prisma **直接写库**造场景 ——
      活动已开始 / 已取消 / 已下架），断言错误码分别是
      `ENROLLMENT_CLOSED` / `ACTIVITY_CANCELLED` / `ACTIVITY_OFFLINE`。
      **验证**：`pnpm --filter @citybuddy/api smoke` 输出里对应三行是 `[  ok  ]`。
- [ ] 6.2 冒烟补**真并发**断言：造一个只剩一个名额的活动，
      **同时**发两个不同用户的报名请求，断言**只有一个成功**、
      另一个 409 `ACTIVITY_FULL`，且最终报名人数**没有超占**。
      **验证**：冒烟输出里对应行是 `[  ok  ]`。
- [ ] 6.3 冒烟补名单断言：`GET /enrollments/activities/{id}` 返回报名人，
      且**响应体里不含**紧急联系人姓名 / 电话 / 入场暗号。
      **验证**：冒烟输出里对应行是 `[  ok  ]`。

## 7. 文档与收尾

- [ ] 7.1 `docs/plan/roadmap.md`：模块总表第 6 行标成
      「✅ 已实现并归档」+ 一句话结果；缺口台账④ 从「待做」翻成已完成；
      技术债台账⑮ 的状态从「待做（触发条件：0006a 开工）」改成已修。
      **验证**：三处改动都在文件里，且与实现一致。
- [ ] 7.2 归档前自测（`harness/conventions/pre-archive-qa.md`）：
      逐条对 spec 的 Scenario 核，写 `qa-report.md`
      （贴真实输出；缺覆盖的 Scenario 如实列为 Action Item，**不临时补测试**）。
      **验证**：报告里每条 Scenario 都有结论，且有真实的命令输出。
- [ ] 7.3 踩坑当场记入 `docs/notes/pitfalls.md`（**当场**记，不事后补写）。
      **验证**：本次踩到的坑都有「现象 / 原因 / 如何定位 / 如何修复」四段。
- [ ] 7.4 写收尾交接单 `docs/handoff/YYYY-MM-DD-0006a-enrollment-core-收尾交接.md`
      （按 `_template.md` 的 6 节；「别改回去」每条带**为什么**并标清「踩过 / 预防」），
      并在 `docs/handoff/README.md` 登记一行 + 更新顶部「当前模块」。
      **验证**：索引里能查到这份交接单。

## Workflow follow-up

- 归档前跑 `openspec validate --all`。
- 归档：`/opsx:archive 0006a-enrollment-core`（增量合入 `openspec/specs/enrollment/spec.md`）。
- 归档后按 `AGENTS.md` §2 的强制工作流收尾：勾完 `tasks.md`、
  跑冒烟、`openspec validate` 通过、归档、更新 roadmap 与交接单索引、提交。
- 合并进 `main` 并推送；本地 feature 分支删除，远程分支保留作开发留痕。
