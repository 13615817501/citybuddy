# Tasks

## 1. 契约层（packages/shared）

- [x] 1.1 `src/contracts/activity.ts` —— `ActivitySchema` 加 `meetingFeature: z.string().max(200).nullable().default(null)`；`CreateActivitySchema` 同步加。doc comment：「集合特征：团长自填的线下相认依据，例：『穿蓝色冲锋衣，3 号场门口』」
- [x] 1.2 `src/contracts/enrollment.ts` —— 删除 `SecretCodeSchema` / `SecretCode` 类型；`EnrollmentSchema` 删 `secretCode` 字段；清理引用到 `SecretCode` 的 JSDoc
- [x] 1.3 `test/enrollment.spec.ts` —— 「**装不下**紧急联系人姓名 / 电话与入场暗号」护栏测试改写：删除 secretCode 部分，保留紧急联系人的护栏断言；字段数断言同步
- [x] 1.4 `README.md` —— 更新「入场暗号」相关描述

## 2. 数据库与迁移（apps/api/prisma）

- [x] 2.1 `schema.prisma` —— `Activity` model 加 `meetingFeature String? @map("meeting_feature") @db.VarChar(200)`；`Enrollment` model 删 `secretCode` / `secretCodeKind` 两列；删 `enum SecretCodeKind`
- [x] 2.2 跑 `pnpm db:migrate` 生成新迁移（一条迁移里：ADD COLUMN `activities.meeting_feature`、DROP COLUMN `enrollments.secret_code` / `secret_code_kind`、DROP TYPE `"SecretCodeKind"`）
- [x] 2.3 `seed.ts` —— 给若干官方/种子活动填上 `meetingFeature`（示例值：`穿蓝色冲锋衣，3 号场门口`）；删 seed 里若有的 secret_code / secret_code_kind 字段

## 3. 后端（apps/api）

### 3.1 Activity 模块（加字段）

- [x] 3.1.1 `src/modules/activity/dto/activity.dto.ts` —— `ActivityDto` 加 `meetingFeature!: string | null`；`CreateActivityDto` 加 `@IsOptional() @IsString() @MaxLength(200) meetingFeature?: string`
- [x] 3.1.2 `src/modules/activity/activity.repository.ts` —— `create()` 写入 `meetingFeature`；`toActivity()` 映射 `row.meetingFeature`
- [x] 3.1.3 `src/modules/activity/activity.service.ts` —— `create()` 在 `moderation.checkText` 之外**额外**调一次 `matchSensitiveWords(dto.meetingFeature ?? "")`，命中抛 `UnprocessableEntityException({ code: 'MODERATION_REJECTED', message: '集合特征含联系方式形态', details: { hits, categories } })`；`detail()` / `list()` 透传无需改
- [x] 3.1.4 单元测试 —— `activity.service.spec.ts` 加「集合特征含微信号形态时被拒绝」「省略集合特征时正常发布」两条；`moderation.service.spec.ts` 不受影响

### 3.2 Enrollment 模块（删暗号）

- [x] 3.2.1 `src/modules/enrollment/enrollment.service.ts` —— 删 `SECRET_CODE_POOL` 常量；删 `secretCode()` 方法；`toEnrollment()` 映射里删 secretCode / secretCodeKind 两块；`enroll()` 方法里删「暗号随机分配」那段（line ~116-117 + line ~131-132 的 `secretCode` / `secretCodeKind` 入参）
- [x] 3.2.2 `src/modules/enrollment/enrollment.repository.ts` —— `enrollWithQuota` 入参删 `secretCode` / `secretCodeKind`
- [x] 3.2.3 `src/modules/enrollment/enrollment.controller.ts` —— 删 `@Get(':id/secret-code') secretCode(...)` 端点；删 `SecretCodeDto` import
- [x] 3.2.4 `src/modules/enrollment/dto/enrollment.dto.ts` —— 删 `SecretCodeDto` 整段；`EnrollmentDto` 删 `secretCode` 字段与 `@ApiProperty` 注释；`ActivityParticipantDto` 注释里「名单**结构上**就不含紧急联系人与入场暗号」改为只提紧急联系人
- [x] 3.2.5 `src/modules/enrollment/enrollment.module.ts` —— 若有 SecretCodeDto 相关 import 同步清理

### 3.3 文档同步

- [x] 3.3.1 `src/modules/README.md` / `apps/api/README.md` —— 删除 `GET /api/v1/enrollments/{id}/secret-code` 端点描述；新增 `ActivityDto.meetingFeature` 字段说明
- [x] 3.3.2 `scripts/smoke-discovery.mjs` —— 4 处 `secretCode` 引用：删除 secret-code 端点调用、更新 mock 数据、改断言

## 4. 契约生成（packages/api-client）

- [x] 4.1 `src/index.ts` —— 删 `paths.secretCode` 这一行；保留其他 hand-maintained 路径常量
- [x] 4.2 `pnpm codegen` —— 重新生成 `src/generated/**`（openapi.json 因 3.2 的 DTO 改动而变）；确认 `EnrollmentDto` 不再含 `secretCode`；确认 `ActivityDto` 出现 `meetingFeature`
- [x] 4.3 `packages/api-client` 单测 + typecheck 跑通

## 5. C 端（apps/app）

- [x] 5.1 `src/api/enrollment.ts` —— 删 `getSecretCode()` 方法；删 `SecretCodeDto` import；保留 `enroll()` 与 `listParticipants()`
- [x] 5.2 `src/pages/activity-detail/index.vue` ——
  - 删 `secretCode` ref、`secretPhrase` computed、`getSecretCode` 调用（`result.secretCode` 与兜底 fetch 全删）、`onCopySecret` 处理函数
  - **活动详情页**新增「集合特征与指引」区块（与既有 `.equipment`「装备自备与提供清单」区块同级）：集合时间（`startClock`）/ 集合地点（`activity.address`，为空则该行不渲染）/ 集合特征（`activity.meetingFeature`，为空则该行不渲染，改为显示占位说明）
  - **报名成功弹层**：把「入队暗号」卡片（`.secret`）替换为「集合特征与指引」卡片，内容同上；若集合特征非空，附「复制集合特征」按钮（沿用 `contentCopy` icon）
  - 两处标题统一为「集合特征与指引」；集合特征缺失时的占位说明固定为「例如：穿白色T恤、背红色背包、手拿一本书等，方便搭子找到你」
  - 文案：把 `notice--pending` 里的「团长联系方式功能尚未上线，报名成功后暂不展示团长微信，请线下与团长确认集合。」改为「当前无法通过平台联系团长，请按下方集合指引线下集合。」
- [x] 5.3 `src/constants/icons.ts` —— 注释里「暗号」改为「集合特征」
- [x] 5.4 `README.md` —— 更新「入队暗号」相关描述

## 6. 文档（docs/）

- [x] 6.1 `docs/api/README.md` —— 端点表删 `GET /api/v1/enrollments/{id}/secret-code`（L91）；「报名」段落去掉 secretCode 兜底（L190）；「报名人名单仍然『装不下』紧急联系人与暗号」（L208、L340）改为「报名人名单仍然『装不下』紧急联系人」；新增 `ActivityDto.meetingFeature` 字段说明
- [x] 6.2 `docs/architecture/system-context.md` —— L48 Enrollment 模型描述去掉「入场暗号」；L76 时序图里「报名成功 + 入场暗号」改为「报名成功 + 集合信息」；L83 合规对照表更新
- [x] 6.3 `docs/notes/pitfalls.md` —— 新增一条：「集合特征必须过合规规则层（CONTACT_PATTERNS 拦微信号 / 手机号 / 邮箱 / 网址 / 引流形态），否则等于给『用集合特征绕过平台引流』开了洞；venueNotes/equipmentNotes 同样没做合规检测（既有洞，不在 0006b 范围，列为 Action Item）」
- [x] 6.4 `docs/handoff/README.md` —— 当前模块段落更新为「0006b 本轮只做低敏那一半，联系方式本体排到 0008c」

## 7. 端到端与 API 单测（tests/）

- [x] 7.1 `tests/e2e/c03-plaza-detail.spec.ts:400` 测试重命名与内容重写：
  - mock 的报名响应不再含 `secretCode`；改成在 `fakeActivity(...)` 里塞 `meetingFeature: "穿蓝色冲锋衣，3 号场门口"`
  - 「入队暗号」断言 `page.getByText("挥手三次")` → 「集合特征」断言 `page.getByText("穿蓝色冲锋衣，3 号场门口")`
  - 「团长联系方式功能尚未上线」断言 → 「当前无法通过平台联系团长」断言
  - 详情页新增断言：集合指引区块可见，含集合特征文本
- [x] 7.2 `apps/api/test/enrollment.spec.ts` —— 删除所有 `secretCode` / `secretCodeKind` 相关的 mock row 与断言（6 处）；新增「集合特征含微信号形态时发局被拒」测试
- [x] 7.3 `apps/api/test/emergency-contact.spec.ts` —— mock row 里的 `secretCode` / `secretCodeKind` 字段全删（5 处）
- [x] 7.4 `apps/api/test/dto-drift.spec.ts` —— `toEnrollment(row as never)` 测试：row 里删 `secretCode` / `secretCodeKind`；断言的字段集同步删 `secretCode`
- [x] 7.5 跑一遍 `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e --workers=1` 全绿

## 8. Roadmap 与 proposal 的落地一致性检查

- [x] 8.1 交叉核对本轮 tasks 与 proposal Out of Scope：「团长手机号」「C 端举报入口」「C 端发局表单的集合特征输入位」「详情页渲染集合特征」「B 路导出报名表」—— 都不在本轮 tasks 里 ✓
- [x] 8.2 核对 `docs/plan/roadmap.md` 第 56 行（0006b）与第 59 行（0008c）：形态拍板 + 0008c 承接项都登记到位
- [x] 8.3 归档前跑 `openspec validate --all --strict`，确认本轮 delta 与主规格无冲突
