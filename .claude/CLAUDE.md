# .claude 目录作用域指令

> 作用于本目录及其子目录。根级契约见 [`../CLAUDE.md`](../CLAUDE.md) 与 [`../AGENTS.md`](../AGENTS.md)。

## 本目录的职责

`.claude/` 是**适配层**：把 `harness/`（源）里的角色卡、技能、策略落到 Claude Code 上。

## 修改规则

1. 想改角色/提示词/权限策略 → **先改 `harness/`**，再同步本目录。
2. 本目录里**不写**新的约束条款；新约束一律先进 `harness/`。
3. 同步时保持内容语义不变，只做格式适配（frontmatter、路径前缀）。

## 技能编写规范

- frontmatter：`name`（kebab-case）+ `description`（含触发词，中英文都要出现）。
- 正文写**步骤**，每步可执行、可验证。
- 超过 100 行时，把细节拆到同目录的 `reference.md`，主文件只留索引。
