---
name: spec-driven
description: 规格驱动开发流程。当用户提出新功能、新需求、行为变更，或需求含糊需要澄清时使用。触发词：新增需求、实现功能、做个 XX、支持 XX、需求、改一下、加一个接口。
---

# 规格驱动开发（Spec-Driven Development）

**何时用**：任何会改变系统**可观察行为**的任务。不包括纯重构、修 typo、调配置。

## 流程

### 1. 判断是否已有对应能力

读 `openspec/specs/` 下的能力清单，判断本次改动属于：

- **扩展既有能力** → 在该能力的 change 里写 `MODIFIED`（或新增 Requirement）
- **全新能力** → 建新能力目录，change 里写 `ADDED`

**拿不准时问用户**：这是"给现有功能加条件"还是"新功能"？两者的 spec 结构和验收方式不同。

### 2. 起草 change

```bash
cp -r openspec/changes/_template openspec/changes/<NNNN>-<kebab-case>
```

填三份文件：

| 文件 | 关键点 |
|---|---|
| `proposal.md` | **Why**（业务动机）、**What Changes**（动词开头）、**Out of Scope**、**Impact**（受影响能力/代码/端/破坏性） |
| `specs/<capability>/spec.md` | 增量：`## ADDED/MODIFIED/REMOVED Requirements` |
| `tasks.md` | 按「契约 → 后端 → AI → 前端 → 测试 → 文档」分组的可勾选清单 |

`design.md` 可选，但**方案不唯一或涉及数据模型变更时必须写**。

### 3. 规格自检

每条 Requirement：

- [ ] 句式是 `SHALL` / `应当 + 可观察行为`
- [ ] 至少一个 `#### Scenario:`，含 Given/When/Then
- [ ] 只写外部行为，没有出现技术实现词
- [ ] 错误路径与边界有 Scenario
- [ ] `MODIFIED` 完整重述了整条 Requirement
- [ ] 跨端字段名与 `packages/shared` 一致

### 4. 澄清

**写 spec 时遇到规格里没写清的点，写进 `proposal.md` 的「Open Questions」并向用户提问**，不要自己脑补后静默推进。

### 5. 实现与勾选

按 `tasks.md` 顺序做，每完成一条立刻勾上。实现顺序固定：

```
packages/shared 契约 → apps/api → apps/ai-service → apps/app → apps/admin → 测试 → 文档
```

### 6. 验证与归档

走 `verify-change` 技能。合并后把增量合入 `openspec/specs/<capability>/spec.md`，目录移入 `openspec/archive/`。

## 常见错误

| 错误 | 后果 | 正确做法 |
|---|---|---|
| 先写代码后补 spec | spec 变成事后描述，失去约束力 | 先 spec |
| MODIFIED 只写差异 | 合并归档时无法还原完整 Requirement | 完整重述 |
| 一个 change 跨多能力 | 评审困难、归档混乱 | 拆开 |
| Scenario 只有 THEN | 缺少可复现的前置条件 | 补 GIVEN/WHEN |
