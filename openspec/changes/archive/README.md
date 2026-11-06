# 已归档的变更

> 已合并到 `main` 的 change 会移到这里，保留作为决策历史。
> 目录结构与 `openspec/changes/` 一致（`proposal.md` / `tasks.md` / `design.md` / `specs/`）。

## 归档示例

```
archive/
├─ 0001-cold-start-fallback/
│  ├─ proposal.md
│  ├─ tasks.md
│  └─ specs/activity-discovery/spec.md
└─ 0002-ai-copywriting/
   ├─ proposal.md
   ├─ tasks.md
   ├─ design.md
   └─ specs/activity-publishing/spec.md
```

## 归档检查清单

- [ ] 所有 task 已勾选
- [ ] 增量已合并进 `openspec/specs/<capability>/spec.md`
- [ ] 代码已合并到 `main`
- [ ] `proposal.md` 里的「待澄清」问题都有结论

> 建议用 `/opsx:archive` 完成归档，流程与校验由 OpenSpec CLI 接管。
