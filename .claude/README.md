# .claude/ — Claude Code 适配层

> 本目录是 `harness/`（代理无关的源）在 Claude Code 上的**实现**。
> 修改规则时**先改 `harness/`**，再同步到这里。

## 目录

| 路径 | 类型 | 对应 harness 源 |
|---|---|---|
| `settings.json` | 权限与钩子注册 | `harness/sandbox/tool-policy.json` |
| `hooks/hooks.json` | 钩子实现 | `harness/sandbox/` |
| `agents/*.md` | 子代理（角色） | `harness/agents/*.md` |
| `skills/*/SKILL.md` | 技能（渐进式披露的流程） | `harness/prompts/task/*` |
| `commands/*.md` | 斜杠命令 | `harness/prompts/` |
| `CLAUDE.md` | 本目录作用域的补充指令 | — |

## 技能（Skills）是什么

技能是**按需加载**的工作流说明。Claude 只在任务匹配描述时才把某个 `SKILL.md` 读进上下文——这是控制上下文预算的关键机制（见 `harness/context/assembly.md`）。

写作规则：

- `SKILL.md` 顶部 frontmatter 必须有 `name` 与 `description`；`description` 要包含**触发词**，否则不会被加载。
- 正文用祈使句写**步骤**，不要复述已知常识。
- 细节下沉到同级 `reference.md` / `scripts/`，避免主文件膨胀。

## 当前技能

| 技能 | 何时触发 |
|---|---|
| `spec-driven` | 用户提出新需求/新功能/行为变更 |
| `fullstack-change` | 改动跨越 2 个以上应用（api / ai / app / admin） |
| `verify-change` | 实现完成、准备交付 |
| `db-migration` | 涉及数据库结构变更 |
| `ai-prompt-change` | 修改 prompt、模型参数或检索逻辑 |
