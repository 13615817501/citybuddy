# Design

> 动机见 [`proposal.md`](proposal.md)。本 change **只补规格**，实现见
> 同一分支上的 `fix/host-cannot-enroll-self` 提交。

## Context

- **规则是什么**：活动的**发起人**不能报名自己发起的活动。
- **为什么是硬规则**：团长自己占掉一个名额 ⇒ 报名表、履约统计、
  「还差几人成行」全被污染，而团长**永远不该出现在自己的名单里**。
- **实现现状**（同一分支已完成）：
  - 后端 `enroll()` 增加校验 ⇒ **409 `HOST_CANNOT_ENROLL_SELF`**，
    位置在「重复报名」之后、「紧急联系人」之前 ⇒「活动不存在」仍由事务抛 404
    （**错误码顺序不变**），且被拒时**不占名额**；
  - 前端详情页新增 `isHost` ⇒ CTA 显示「这是你发起的活动」、
    报名表单整块不渲染、「举报团长」入口不出现；
  - 错误码表 `docs/api/README.md` 补一行。

## Decisions

### D1：**新增** Requirement，不改既有 Requirement

**决策**：在 `enrollment` 里**新增**一条 Requirement（含 4 条 Scenario），
**不动**任何既有 Requirement 与 Scenario。

**为什么**：本仓的规矩是「改动既有 Requirement 时，MODIFIED 必须**完整重述**
整条（含所有 Scenario）」，而**同名删除/新增必须用 REMOVED + ADDED 换名**。
这条规则**纯粹新增** ⇒ 绕开了整套换名机制，风险最小。

**代价**：`enrollment` 的 Requirement 列表多一条（9 → 10）。

### D2：错误码写进规格

**决策**：Scenario 里点名 `HOST_CANNOT_ENROLL_SELF`。

**为什么**：错误码是**对外契约的一部分**（前端要按它给不同的话术，
运维要按它排查）⇒ 规格里不写，实现就会漂。

## Risks / Trade-offs

- **[Risk]** 规格里出现了实现细节（错误码）——但错误码确实是契约的一部分，
  且本仓既有规格已经这么写（如 `ACTIVITY_NOT_ENROLLED`）。
- **[Trade-off]** 「前端隐藏报名入口」写进同一条 Requirement ——
  它其实是**表现层**的事，但与后端规则是**同一条业务规则的两端**，
  拆成两条会让「一边改了另一边没改」。

## Migration Plan

无数据迁移、无契约变更（错误码是 HTTP 层的）。

## Open Questions

无。
