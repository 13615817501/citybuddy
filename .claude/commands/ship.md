---
description: 发布前把关：跑完整验证清单并汇报真实结果
argument-hint: [change-id]
---

对 **$ARGUMENTS**（留空则针对当前分支的全部改动）执行发布前检查。

## 步骤

### 1. 确认改动范围

```bash
git status
git diff --stat HEAD
git log --oneline @{u}..HEAD
```

列出本次涉及的应用与文件，标出哪些是**顺带改的**（需要确认是否应剔除）。

### 2. 按范围跑检查

```bash
pnpm typecheck
pnpm lint
pnpm test
cd apps/ai-service && uv run ruff check . && uv run mypy app && uv run pytest -q
node scripts/spec-validate.mjs
git diff --exit-code packages/api-client/src/generated   # codegen 是否有漂移
```

涉及数据库 → 确认迁移文件已提交且可应用。
涉及 prompt → 跑 `harness/evals` 走查并记录 token/延迟。

### 3. 核对 tasks.md

- [ ] 所有 task 已勾选
- [ ] 勾选的标准确实达成

### 4. 排查遗留

- [ ] 没有调试代码 / `console.log` / 注释掉的代码块
- [ ] 没有硬编码密钥或环境地址
- [ ] 生成物没有被手改

### 5. 汇报（贴真实输出）

```
准备发布：<branch> (<n> commits)

改动文件：
  - <path> — <说明>

验证：
  - pnpm typecheck  ✅
  - pnpm lint       ✅
  - pnpm test       ✅ 42 passed
  - spec-validate   ✅
  - E2E             ⚠️ 未运行（需 docker 环境）

检查项：
  - [x] task 全勾选
  - [x] 无调试残留
  - [x] codegen 无漂移
  - [ ] <未通过项>

建议提交信息：
  feat(api): <subject>
```

**若某项失败，停下来修，不要在失败状态下宣称可以发布。**
