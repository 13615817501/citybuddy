# 进行中的变更

每个子目录是一个**尚未合并**的变更。模板见 `_template/`。

```
changes/
├─ _template/                          ← 复制这个来开新 change
├─ 0003-order-cancel-reason/
│  ├─ proposal.md                      ← 为什么、做什么、影响什么
│  ├─ tasks.md                         ← 可勾选任务清单
│  ├─ design.md                        ← 可选：技术方案与取舍
│  └─ specs/
│     └─ order-lifecycle/
│        └─ spec.md                    ← 增量（ADDED/MODIFIED/REMOVED）
```

## 规则

1. **一次只推进一个 change**。想开新的，先把手上的合并或归档。
2. 变更 id：`<四位序号>-<kebab-case>`，序号递增，不复用。
3. 开工前先读 [`../AGENTS.md`](../AGENTS.md) 的工作流。
4. 合并后把整个目录移到 `../archive/`。

## 新建

```bash
cp -r openspec/changes/_template openspec/changes/0004-<描述>
```
