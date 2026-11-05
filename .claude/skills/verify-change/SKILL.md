---
name: verify-change
description: 交付前的验证清单与诚实度要求。当实现完成、准备提交或声称"做完了"时使用。触发词：验证、跑测试、检查、做完了、交付、review。
---

# 变更验证

**核心原则**：没跑过的检查不算通过；不贴真实输出的"通过"等于没验证。

## 步骤

### 1. 确认范围

读 `openspec/changes/<id>/tasks.md`，列出本次涉及的应用，据此决定跑哪些检查。

| 涉及 | 必跑 |
|---|---|
| 任何 TS 改动 | `pnpm typecheck` |
| 任何 TS/Vue 改动 | `pnpm lint` |
| 业务逻辑 | `pnpm test`（相关包） |
| Python | `uv run ruff check .` / `uv run mypy app` / `uv run pytest` |
| 契约变更 | `pnpm codegen` + 检查 git diff 是否干净 |
| 数据库变更 | `pnpm db:migrate` 成功 + 迁移文件已提交 |
| Prompt 变更 | `harness/evals` 走查 + 记录 token/延迟 |
| 关键旅程 | `pnpm test:e2e` |

### 2. 逐条跑，收集输出

**真实执行，保留原始输出。** 命令失败就贴失败输出，不要改写。

```bash
pnpm typecheck
pnpm lint
pnpm test
```

### 3. 逐条核对任务清单

- [ ] `tasks.md` 里每条任务都已完成 → 勾选
- [ ] 任务的完成标准确实达成了（不是"大概做了"）

### 4. 检查遗留与副作用

- [ ] 有没有顺手改了无关文件？（`git diff --stat` 看一眼）
- [ ] 有没有留下调试代码、`console.log`、注释掉的代码块？
- [ ] 有没有生成物被手改（应该重新生成）？
- [ ] 有没有硬编码的密钥 / 环境地址？

### 5. 汇报

```
完成：<一句话>
改动文件：
  - path — 做了什么
验证（真实输出）：
  - pnpm typecheck ✅
  - pnpm lint ✅
  - pnpm test ✅ 42 passed
  - pnpm codegen ✅（git diff 干净）
未验证：
  - E2E 未跑（需要 docker 环境）
遗留：
  - <问题 / 无>
```

## 诚实度红线

| 行为 | 判定 |
|---|---|
| 没跑测试却说"测试通过" | ❌ 严重违规 |
| 跑了部分检查却说"全部通过" | ❌ 违规 |
| 测试失败但说"应该没问题" | ❌ 违规 |
| 没跑但如实说"未运行" | ✅ 允许 |
| 跑了且贴出真实输出 | ✅ 允许 |

## 失败时

不要为了让它变绿而改断言或加 `try/catch` 吞异常。
先判断：断言写错了（改断言并说明），还是实现错了（改实现）。

## 参考

- 定义完成的标准见 `AGENTS.md` 的「验证清单」
- 测试分层与严重级定义见 `harness/agents/qa-engineer.md`
