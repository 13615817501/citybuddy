# 进行中的变更

每个子目录是一个**尚未合并**的变更。

```
changes/
├─ archive/                          ← 已归档（openspec/changes/archive/）
├─ 0003-order-cancel-reason/
│  ├─ proposal.md                    ← Why / What Changes / Capabilities / Impact
│  ├─ specs/
│  │  └─ order-lifecycle/
│  │     └─ spec.md                  ← 增量（ADDED/MODIFIED/REMOVED Requirements）
│  ├─ tasks.md                       ← 可勾选任务清单
│  └─ design.md                      ← 可选：技术方案与取舍
```

## 规则

1. **一次只推进一个 change**。想开新的，先把手上的合并或归档。
2. 变更 id：`<四位序号>-<kebab-case>`，序号递增，不复用。
3. **新建 change 用 `/opsx:propose`**，它会按 OpenSpec 的 schema 生成正确结构的文件。
4. 项目上下文与写作规则见 [`../config.yaml`](../config.yaml)。
5. 合并后用 `/opsx:archive` 归档到 `archive/`。

## 手写模板

若需要手写文件，参考 [`harness/templates/openspec-change/`](../../../harness/templates/openspec-change/)——
但**不要**把它放在 `changes/` 下：CLI 会把 `changes/` 下的每个目录都当成一个待处理的 change。
