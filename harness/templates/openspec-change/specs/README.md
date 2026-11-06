# 增量规格（Delta Spec）

> 把本目录复制成 `openspec/changes/<change-id>/specs/<capability>/spec.md`（目录本身不在 `changes/` 下，避免被 CLI 当成一个待处理 change）。
> 这里只写**相对于当前规格改变了什么**，不重复现状。

## 头部（必填）

```markdown
# <capability> 增量规格

<!-- change-id: 0001-cold-start-fallback -->
<!-- 影响能力：activity-discovery -->
```

## 章节（按需，顺序固定）

```markdown
## ADDED Requirements

### Requirement: <能力> SHALL <可观察行为>

#### Scenario: <场景名>

- **GIVEN** <前置>
- **WHEN** <触发>
- **THEN** <可观察结果>

## MODIFIED Requirements

### Requirement: <完整重述整条被修改的 Requirement>

#### Scenario: ...

- **GIVEN** ...
- **WHEN** ...
- **THEN** ...

## REMOVED Requirements

### Requirement: <被删除 Requirement 的原文>

**Reason**: <为什么删除>
**Migration**: <存量数据与客户端如何处理>
```

## 写作自检

- [ ] 每条 Requirement 是 `SHALL` 句式
- [ ] 每条 Requirement 至少一个 Scenario
- [ ] Scenario 包含 Given/When/Then 三段
- [ ] 只写可观察行为，没有出现技术实现词（数据库/缓存/框架名）
- [ ] 错误路径与边界有 Scenario
- [ ] `MODIFIED` 完整重述了整条 Requirement
- [ ] 跨端消费的字段名与 `packages/shared` 一致
