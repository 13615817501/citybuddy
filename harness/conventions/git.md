# Git 约定

## 分支

| 分支                         | 用途                             |
| ---------------------------- | -------------------------------- |
| `main`                       | 始终可发布，受保护               |
| `feat/<capability>-<短描述>` | 新功能，对应一个 OpenSpec change |
| `fix/<短描述>`               | 缺陷修复                         |
| `chore/<短描述>`             | 构建、依赖、配置                 |
| `refactor/<短描述>`          | 不改行为的重构                   |

分支名用 kebab-case；一个分支对应一个 change id（`feat/0001-cold-start-fallback`）。

## 提交信息（Conventional Commits）

```
<type>(<scope>): <subject>

<body>

<footer>
```

**type**：`feat` / `fix` / `refactor` / `perf` / `test` / `docs` / `build` / `ci` / `chore` / `revert`

**scope**（用应用或包名）：`api` / `ai` / `app` / `admin` / `shared` / `spec` / `harness` / `infra`

**subject**：祈使句，≤ 50 字符，结尾不加句号。

```
feat(api): 支持按时间与地点筛选活动
fix(ai): 匹配结果在活动取消后未重新召回
docs(spec): 归档 0002-双端登录改动
```

## body

- 说明**为什么**，不是复述 diff。
- 破坏性变更写 `BREAKING CHANGE: <说明>`。
- 关联 change 时写 `Refs: openspec/changes/0001-cold-start-fallback`。
- 迁移提示写 `Migration: <需要执行什么>`。

## 规则

- 一次提交只做一件事；混杂改动拆开。
- 提交前跑过 `pnpm lint && pnpm typecheck && pnpm test`（相关部分）。
- **禁止**提交密钥、`.env`、大文件、`node_modules`。
- 迁移文件与代码改动**同一个提交**（保证数据库状态可追溯）。
- 不在 `main` 上直接提交；先开分支。
- 合并用 squash 或 rebase merge，**禁止** `--no-verify` 跳过钩子。

## 钩子

由 `lint-staged` 驱动的 pre-commit（`.husky/`）：

- `*.{ts,tsx,vue}` → `eslint --fix` + `prettier --write`
- `*.{json,md,yaml,yml}` → `prettier --write`
- OpenSpec 相关文件变更 → 跑 `node scripts/spec-validate.mjs`
