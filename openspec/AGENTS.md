# OpenSpec 使用指南（给 AI 代理）

本目录是**规格驱动开发**的唯一事实源。代码是规格的实现，规格是意图的记录。

## 目录结构

```
openspec/
├─ project.md          ← 项目上下文（已在根 README 提到，先读它）
├─ AGENTS.md           ← 本文件：工作流与写作规范
├─ specs/              ← 【已落地】能力规格（当前真相）
│  └─ <capability>/
│     └─ spec.md
├─ changes/            ← 【进行中】变更提案
│  ├─ _template/       ← 新 change 的模板
│  └─ <change-id>/
│     ├─ proposal.md
│     ├─ tasks.md
│     ├─ design.md     ← 可选，但涉及取舍时必写
│     └─ specs/
│        └─ <capability>/
│           └─ spec.md  ← 增量（delta）
└─ archive/            ← 【历史】已合并的 change
```

## 核心概念

| 概念 | 含义 |
|---|---|
| **能力 capability** | 业务语义单位，如 `helper-matching`、`order-lifecycle`。不是代码目录。 |
| **规格 spec** | 某个能力**当前**应该怎么表现的完整描述（`specs/`）。 |
| **变更 change** | 一次有目的的修改，包含对规格的**增量**。 |
| **增量 delta** | 只描述"相对于现状改变了什么"，不是完整重写。 |

**关键**：改代码前先改规格。规格是"意图"，代码是"现实"——两者不一致时，以规格为准并把代码改过来（或说明规格需更新）。

## 新建一个变更

```bash
# 1. 复制模板
cp -r openspec/changes/_template openspec/changes/0004-helper-geo-query

# 2. 填写 proposal.md —— 为什么、做什么、影响哪些能力
# 3. 填写 specs/<capability>/spec.md —— 增量
# 4. 填写 tasks.md —— 可勾选的任务清单
# 5. 实现 → 勾选任务 → 验证 → 归档
```

### change id 命名

`<四位序号>-<kebab-case 描述>`，如 `0004-helper-geo-query`。序号递增，不复用。

### proposal.md 模板要点

必填段落：

```markdown
## Why
为什么现在要做这件事（业务动机，不是技术动机）。

## What Changes
- 做什么（动词开头，可勾选）
- 明确 **不做什么**（out of scope）

## Impact
- 受影响能力：`<capability>`
- 受影响代码：`<目录>`
- 受影响端：C端 / B端 / API / AI服务 / 数据
- 破坏性变更：有/无（跨端契约变更必写）
```

### 增量 spec 写法

```markdown
## ADDED Requirements
### Requirement: <能力> SHALL <可观察行为>
#### Scenario: <名称>
- **WHEN** ...
- **THEN** ...

## MODIFIED Requirements
### Requirement: <完整重述被修改的 Requirement>
#### Scenario: ...

## REMOVED Requirements
### Requirement: <要删除的 Requirement 原文>
**Reason**: <为什么删>
**Migration**: <已有数据/客户端如何处理>
```

**规则**

- `MODIFIED` 必须**完整重述**整条 Requirement，不能只写改动的部分。
- 每个 Requirement 至少一个 Scenario，Given/When/Then。
- 只写**可观察行为**，不写实现细节。
- 错误路径也要有 Scenario。

### tasks.md 模板

```markdown
## 1. 契约
- [ ] 1.1 在 `packages/shared/src/contracts/helper.ts` 定义 `HelperStatus` 枚举与 schema
- [ ] 1.2 跑 `pnpm codegen` 更新 api-client

## 2. 后端
- [ ] 2.1 ...
```

任务粒度：**1–4 小时内可完成、可独立验证**。太大就拆，太碎就合。

## 实现期纪律

1. 一次只推进**一个** change（多任务并行时也要保证文件边界不重叠）。
2. 实现顺序：契约 → 后端 → AI → 前端 → 测试 → 文档。
3. 每完成一条 task 就**勾选**（`- [ ]` → `- [x]`）。
4. 发现 spec 有问题：**改 spec**，并在 proposal 的 "Changes to spec" 里说明，不要默默偏离。
5. 全部任务勾完 + 验证通过 → 归档。

## 归档

合并到 `main` 后：

```bash
mv openspec/changes/0004-helper-geo-query openspec/archive/
# 把增量合并进 specs/<capability>/spec.md
```

归档时把增量 delta 合入当前 spec（ADDED → 新增章节，MODIFIED → 替换章节，REMOVED → 删除章节），并删除对应的 `_template` 引用。

## 校验

```bash
node scripts/spec-validate.mjs
```

校验内容：change id 格式、必备文件、Requirement 句式、Scenario 完整性、delta 头部合法性。

## 反模式

| 不要 | 要 |
|---|---|
| 先写代码再补 spec | 先写 spec 再写代码 |
| 在 spec 里写"用 Redis 缓存" | 写"应在 100ms 内返回" |
| 一个 change 跨多个能力 | 拆成多个 change |
| MODIFIED 只写差异 | 完整重述整条 |
| 需求没写清就自行脑补 | 停下来问，或在 proposal 里记为"待澄清" |
