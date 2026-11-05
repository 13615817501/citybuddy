# scripts/

仓库级脚本。

| 脚本 | 用途 | 调用方式 |
|---|---|---|
| `spec-validate.mjs` | 校验 OpenSpec 变更与规格 | `node scripts/spec-validate.mjs` |
| `codegen/` | 契约 → 客户端生成 | `pnpm codegen` |
| `dev/` | 本地多服务启动辅助 | `pnpm dev` |

## 约定

- 用 Node ESM（`.mjs`），因为根 `package.json` 未设 `"type": "module"`。
- 脚本必须**幂等**且可重复执行。
- 失败时**非零退出**（CI 依赖退出码）。
- 输出中文，但日志前缀用固定英文关键词，便于 grep。

## 规范校验规则

`spec-validate.mjs` 检查：

1. change id 格式 `<四位序号>-<kebab-case>`
2. `proposal.md` 含 `## Why` / `## What Changes` / `## Impact`
3. `tasks.md` 至少一条任务
4. 增量 spec 含 `## ADDED/MODIFIED/REMOVED Requirements`
5. 每条 Requirement 是 SHALL 句式，且至少一个 Scenario
6. 每个 Scenario 含 GIVEN / WHEN / THEN

在 pre-commit 钩子与 CI 中都会跑。
