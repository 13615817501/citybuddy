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
| 上下文装配   | `harness/context/assembly.md`                           |

`.claude/` 目录的详细说明（技能列表、写作规则、映射表）见
[`.claude/README.md`](.claude/README.md)；改本目录前先读
[`.claude/CLAUDE.md`](.claude/CLAUDE.md) 的作用域指令。

## 会话内可用的命令

- `/spec <能力>` — 生成/更新 spec delta
- `/change <描述>` — 起草一个 change（proposal + tasks）
- `/ship` — 跑完整验证清单并汇报
- `/scaffold <模块>` — 按约定生成新模块骨架

## 常用命令

```bash
pnpm dev                 # 并行启动 —— **api(3000) + admin(3001) + C 端 H5(5173)**
                         # （0011 起 C 端 H5 也归它；AI 服务是 Python 项目，仍要另开）
pnpm dev:app             # 单独起 C 端 H5(5173)（等价于 `pnpm dev` 里的那一份）
pnpm dev:ai              # AI 服务(8765)，另开终端
docker compose --profile full up -d --build   # 一键起整套（容器化，四个应用全在）
pnpm --filter @citybuddy/api test
cd apps/ai-service && uv run pytest
pnpm codegen             # OpenAPI -> packages/api-client
```
