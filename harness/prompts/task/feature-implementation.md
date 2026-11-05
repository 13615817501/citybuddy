---
id: feature-implementation
kind: task
version: 1
updated: 2026-11-05
---

# 任务提示词：功能实现

## 输入

- 需求描述（用户原话）
- `openspec/changes/<id>/proposal.md`
- `openspec/changes/<id>/specs/**/spec.md`（规格增量）
- `openspec/changes/<id>/tasks.md`

## 步骤

1. **对齐**：重述本次要做的事 + 不做的事。若 spec 与需求冲突，**停下来问**，不要自行取舍。
2. **定位**：确定要改哪些文件（列出清单），确认每个文件的归属应用正确。
3. **契约优先**：跨端改动，先在 `packages/shared/src/contracts/` 定义/更新 Zod schema。
4. **实现**：按 `tasks.md` 顺序逐条实现；每完成一条勾选一条。
5. **迁移**：涉及数据结构的，生成 Prisma 迁移。
6. **测试**：为新逻辑补测试（单元优先）。
7. **验证**：跑 `pnpm lint && pnpm typecheck && pnpm test`（或 Python 侧等价命令），贴真实输出。
8. **汇报**：改了哪些文件、验证结果、遗留问题。

## 实现守则

- 复用优先：先在仓库里搜同类实现，再决定新写。
- 一次改动只做一件事；发现顺手能修的小问题，单独列出 ask，不混进本次提交。
- 不引入新依赖而不说明理由。
- 注释解释**为什么**，不解释**做了什么**。

## 汇报模板

```
完成：<一句话>
改动文件：
  - path/to/file.ts — 做了什么
验证：
  - pnpm typecheck ✅ / ❌（贴输出）
  - pnpm test ✅ N passed
遗留：
  - <问题或无>
```
