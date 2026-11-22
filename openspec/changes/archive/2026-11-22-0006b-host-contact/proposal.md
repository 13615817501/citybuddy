# Proposal

<!-- change-id: 0006b-host-contact -->

## Why

报名成功之后**没人能联系上谁**，成局链路是断的：PRD §3 第 4 步承诺「报名成功后展示团长联系方式与集合信息，双方线下自行相认」，但

1. **随机暗号是一套死机制** —— 它由 `SECRET_CODE_POOL` 在报名时随机分配、只有本人可见（`GET /enrollments/{id}/secret-code` 有 403 守卫），**团长手里没有任何可核对的东西**，因此它从来没有真正起过「线下相认」的作用；
2. **规格本身自相矛盾** —— `openspec/specs/enrollment/spec.md:143` 要求「报名成功后展示团长的联系方式」，`:137` 又禁止「微信号、二维码或引导添加第三方的内容」，而**「联系方式以什么形态给」至今没人拍板**（PRD §6 只说「绝对禁止明文展示个人微信号或二维码」）。不先拍板就动手，产出的实现随时可能被推翻。

产品已拍板（2026-11-22）：

- **形态**：团长**自填手机号**，报名成功后展示给该活动的报名者（不展示微信号 / 二维码 / 引导添加第三方账号）；
- **本轮范围**：只做**低敏的那一半** —— 把死掉的随机暗号换成**团长设定的集合特征**（双方线下互相可核对），报名成功页展示**集合信息**；**手机号联系方式本体的实现排到 `0008c`**（它要连带发局表单的输入位、加密落库与 C 端举报入口）。

## What Changes

### 本轮交付（低敏的一半）

1. **新增「集合特征」**：团长在发局时自填的一段线下相认文本（可空、≤200 字），与 `venueNotes` / `equipmentNotes` 同构（一个可空列 + 契约加法 + 发局请求一个字段）。C 端**活动详情页**与**报名成功页**都呈现「集合特征与指引」区块（集合时间 + 集合地点 + 集合特征），两处标题统一（产品 2026-11-22 拍板）。
2. **整套删除随机暗号机制**：共享契约的 `SecretCodeSchema` / `Enrollment.secretCode`、服务端的 `SECRET_CODE_POOL`、Prisma 的 `secret_code` / `secret_code_kind` 两列与 `SecretCodeKind` 枚举、`GET /enrollments/{id}/secret-code` 端点、`packages/api-client` 的 `paths.secretCode`、C 端的「入队暗号」UI 与 e2e mock 断言 —— **不留半成品**（这是规格先行留下的落差，`docs/plan/roadmap.md` 第 300 行要求「实现时必须一起改」）。
3. **消解规格冲突**：把「联系方式以什么形态给」写进规格 —— `enrollment` 的「报名成功后展示团长的联系方式」改为**阶段中立的条件式**（形态钉死为「团长自填手机号」，未提供时说明当前无法通过平台联系团长，且不编造联系方式），与 `0008b` 对 `c-end-activity-detail` 做过的那次改写同一手法。
4. **团长自填的三个自由文本字段都过合规规则层**：`meetingFeature`（本轮新增）与 `venueNotes` / `equipmentNotes`（`0008b` 加的、当时漏了这道检查）都会被展示给其他用户，因此统一走 `matchSensitiveWords`（拦微信号 / 手机号 / 邮箱 / 网址 / 引流形态），命中即拒绝发布（`MODERATION_REJECTED`，错误里指明是哪个字段）—— 否则等于开了一个「用平台自己的版面给站外引流」的洞。

### BREAKING

- 共享契约删除 `Enrollment.secretCode` 与 `SecretCodeSchema`；`GET /api/v1/enrollments/{id}/secret-code` 端点删除。
- **兼容期**：无。C 端（`apps/app`）与契约、api-client 在同一仓、同一版本发布，**同一次改动内一起改**，`packages/api-client` 随 `pnpm codegen` 重新生成；无外部 API 消费者。

### 不在本轮（Out of Scope）

- **团长手机号联系方式本体的实现**（字段 + 加密落库 + 报名成功页展示 + C 端举报入口 + 解密失败降级 + 手机号端到端断言）→ 全部归 `0008c`；本轮只把**形态决策**写进规格与 roadmap。
- **发局表单的输入位**（C 端发局页归 `0008c`）→ 本轮只做「列 + 契约 + API 接受 + seed」，与 `0008b` 落 `venueNotes` / `equipmentNotes` 的做法一致。
- **详情页的集合指引区块的具体版式** → 本轮按设计稿 C05 的既有区块样式（与「装备自备与提供清单」同级）新增一块「集合特征与指引」；若要额外动 `0008b` 验收过的版面结构，留到 `0008c`。
- ~~**`venueNotes` / `equipmentNotes` 也没有过合规检测**~~ → **已按用户 2026-11-22 决定补齐**（不再是 Out of Scope）：这两个字段与 `meetingFeature` 一起过规则层，老字段不当绕过风控的后门。见「What Changes」第 4 条。
- **C 端「导出报名表」（PRD B 路）** → 规格里还没有这条需求，归 `0008c`；本轮不写进规格。
- **`enrollment`「能按活动查看报名人名单」里「名单 SHALL NOT 包含…入场暗号」** —— 本轮删暗号机制后这条引用变过时，但保留不违反任何行为；清理归 `0008c`。

## Capabilities

### New Capabilities

（无 —— 复用既有能力路径，不造近似重复的名字。）

### Modified Capabilities

- `activity-publishing`: **新增**一条「发局可填写集合特征」（可省略、长度上限、超长拒绝、含联系方式形态拒绝发布）。
- `c-end-activity-detail`: **新增**两条「报名成功后展示集合信息」「详情页呈现集合指引」+ **新增**一条「报名成功页的团长联系方式展示口径」（形态钉死）；**删除**旧的「报名成功后展示入队暗号，不编造团长联系方式」。
- `enrollment`: **改写**「报名成功后展示团长的联系方式」（形态钉死为团长自填手机号 + 阶段中立条件式）。⚠️ 「能按活动查看报名人名单」本轮**不动** —— 它里面那句「名单 SHALL NOT 包含…入场暗号」现在是指向已删除机制的过时引用，但保留它不违反任何行为（名单本来就没暗号），留作 `0008c` 的清理项（详见 design.md）。

## Impact

- **契约**：`packages/shared/src/contracts/activity.ts`（+集合特征）、`contracts/enrollment.ts`（−暗号）；`packages/api-client` 重新生成（`pnpm codegen`）。
- **数据库**：`apps/api/prisma/schema.prisma` —— `activities` 加一列、`enrollments` 删两列、`SecretCodeKind` 枚举删除 → **需要新迁移**（`pnpm db:migrate`，不手写 `ALTER TABLE`、不改已合并的迁移文件）。
- **后端**：`apps/api` 的 activity（列/DTO/仓库/服务/合规检测）与 enrollment（常量、映射、端点、DTO）两个模块。
- **C 端**：`apps/app` 的报名成功弹层与 `api/enrollment.ts`。
- **文档**：`docs/api/README.md`、`docs/architecture/system-context.md`、`packages/shared/README.md`、`apps/api/README.md`、`apps/app/README.md`、`docs/notes/pitfalls.md`（新坑）、`docs/plan/roadmap.md`（已更新：形态决策与本轮范围）。
- **测试**：`packages/shared`、`apps/api` 单测与 smoke 脚本、`tests/e2e/c03-plaza-detail.spec.ts` 的 mock 与断言。
- **依赖**：无新增依赖；`apps/ai-service` 不动（集合特征只过本地规则层，不改 AI 契约与 prompt）。
