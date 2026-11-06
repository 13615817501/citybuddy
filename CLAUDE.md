# CLAUDE.md — Claude Code 入口

> 根契约在 [`AGENTS.md`](AGENTS.md)（代理中立版本）。**请先读它**，本文件只放 Claude Code 专属增量。

## 阅读顺序（每次会话）

1. [`AGENTS.md`](AGENTS.md) — 硬性约束与目录地图（**必读**）
2. [`openspec/config.yaml`](openspec/config.yaml) — 项目上下文与写作规则
3. [`docs/product/prd.md`](docs/product/prd.md) — 产品意图（PRD V3.1）
4. 本次任务的 `openspec/changes/<change-id>/proposal.md` + `tasks.md`（若存在）
5. 涉及跨端契约 → [`packages/shared/src/contracts/`](packages/shared/src/contracts/)

## Claude Code 专属映射

| harness 概念 | Claude Code 落点                                        |
| ------------ | ------------------------------------------------------- |
| 角色卡       | `.claude/agents/*.md`（子代理）                         |
| 提示词库     | `harness/prompts/`（源）→ `.claude/commands/`、技能正文 |
| 技能         | `.claude/skills/*/SKILL.md`（渐进式披露）               |
| 工具策略     | `.claude/settings.json` 的 `permissions`                |
| MCP 注册表   | `harness/mcp/servers.json`（源）→ `.mcp.json`           |
| 钩子         | `.claude/hooks/hooks.json`                              |
| 评测集       | `harness/evals/`                                        |

## 会话内可用的命令

- `/spec <能力>` — 生成/更新 spec delta
- `/change <描述>` — 起草一个 change（proposal + tasks）
- `/ship` — 跑完整验证清单并汇报
- `/scaffold <模块>` — 按约定生成新模块骨架

## 铁律

1. **Explore 优先**：改代码前用 Explore 代理做一次广度搜索，再动手。
2. **不并行改同一文件**：并行子代理之间必须有文件边界不重叠。
3. **不吞错误**：catch 块必须处理或向上抛，禁止空 catch。
4. **不假装验证**：没跑过的测试不许说"通过"。
5. 改动涉及 `packages/shared` 契约时，先跑 `pnpm codegen` 再改前端调用方。

## 常用命令

```bash
pnpm dev                 # 并行启动
pnpm --filter @citybuddy/api test
cd apps/ai-service && uv run pytest
pnpm codegen             # OpenAPI -> packages/api-client
```
