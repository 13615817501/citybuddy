---
description: 起草或更新一个 OpenSpec 变更（proposal + 增量 spec + tasks）
argument-hint: <能力名或需求简述>
---

使用 `spec-driven` 技能处理以下需求：**$ARGUMENTS**

步骤：

1. 读 `openspec/project.md` 与 `openspec/specs/` 目录，判断本次属于**扩展既有能力**还是**全新能力**。
2. 读 `openspec/changes/`，确认没有同类 change 在进行中（避免重复）。
3. 确定 change id：`<四位递增序号>-<kebab-case>`。
4. 创建目录 `openspec/changes/<id>/`（从 `_template` 复制结构）。
5. 填写：
   - `proposal.md` — Why / What Changes / Out of Scope / Impact / Risks / Rollback
   - `specs/<capability>/spec.md` — 增量（`## ADDED/MODIFIED/REMOVED Requirements`）
   - `tasks.md` — 按「契约 → 后端 → AI → 前端 → 测试 → 文档」分组的可勾选清单
   - `design.md` — 若方案不唯一或涉及数据模型变更
6. 自检规格：SHALL 句式、每个 Requirement 至少一个 Scenario、Given/When/Then 齐全、无实现细节、错误路径有 Scenario。
7. 把规格里没写清的点列成「Open Questions」交给用户，**不要自行脑补**。
8. 跑 `node scripts/spec-validate.mjs` 校验。

完成后向用户汇报：change id、涉及的能力、受影响的端、以及需要确认的问题清单。
