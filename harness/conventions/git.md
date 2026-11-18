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

### 每个新 change 必须**先切分支**，再动手

**开工第一个动作**（在任何写代码 / 写规格之前）：

```bash
git checkout -b feat/<change-id>-<短描述>   # 例：feat/0008b-c-detail-and-plaza
```

**绝对不能复用上一个模块的分支**（如在 `feat/0008a-1-c-base-and-auth` 上做 `0008a-2`）。

**为什么**：

- 上一个模块的分支带着**上一个模块的提交历史**。复用它，
  这次 change 的 diff 就和上一个模块混在一起 ——
  squash 合并时**分不清哪些改动属于哪个 change**，
  交接单里写的「N 个 commit」也对不上；
- `git log` 里一个 change 对应多个模块，**追溯成本**从 O(1) 变成 O(模块数)；
- 上一个模块可能**还没合并**（或只合了一半）→ 复用分支会把它一起带进下一个模块的合并。

**自检**（合并前跑一次，确认这次改动的归属没串）：

```bash
git branch --show-current     # 必须等于 feat/<本次 change id>-<短描述>
git log --oneline main..HEAD  # 这些提交应当**全部**属于本次 change
```

⚠️ **在错误的分支上写完了怎么办**：不要 `reset` 抹掉重来（会丢掉工作）。
→ 用 `git checkout -b <正确的分支名>` 把**当前工作原样带走**，
再在原分支上 `git reset --hard <合并前的 commit>` 把它恢复干净。
**先确认工作区已提交或已 stash**，否则会丢东西。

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
- **每个新 change 先切独立分支**（见上「每个新 change 必须先切分支」）。
- 合并用 squash 或 rebase merge，**禁止** `--no-verify` 跳过钩子。

## 钩子

由 `lint-staged` 驱动的 pre-commit（`.husky/`）：

- **`.claude/hooks/guard-git-branch.mjs`** → **分支必须对得上正在做的 change**
  （拦住「复用上一个模块的分支」；`main` 与 `fix/` `chore/` 分支放行）。
  行为测试：`node .claude/hooks/guard-git-branch.test.mjs`（`pnpm test:hooks` 一起跑）。
- `*.{ts,tsx,vue}` → `eslint --fix` + `prettier --write`
- `*.{json,md,yaml,yml}` → `prettier --write`
- OpenSpec 相关文件变更 → 跑 `node scripts/spec-validate.mjs`
