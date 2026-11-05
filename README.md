# CityBuddy

> 面向「同城互助」场景的全栈应用：C 端用户发起需求并匹配帮手，AI 微服务负责语义匹配与撮合，B 端后台负责运营与风控。

本仓库是 **AI coding 全栈工程骨架**，按三层理念组织：

| 层 | 目录 | 职责 | 来源理念 |
|---|---|---|---|
| Harness 层 | [`harness/`](harness/) | 代理运行时：角色卡、提示词库、工具策略、MCP 注册表、评测集 | harness |
| Spec 层 | [`openspec/`](openspec/) | 规格驱动：能力规格 + 变更提案（delta）+ 归档 | OpenSpec |
| Workflow 层 | [`.claude/`](.claude/) | 执行纪律：技能（Skill）、子代理、命令、钩子 | superpowers |

## 技术栈

| 模块 | 路径 | 技术 |
|---|---|---|
| 业务后端 | [`apps/api`](apps/api) | NestJS 11 + TypeScript + Prisma + PostgreSQL |
| AI 微服务 | [`apps/ai-service`](apps/ai-service) | Python 3.12 + FastAPI + Pydantic v2 + Claude SDK |
| C 端应用 | [`apps/app`](apps/app) | uni-app + Vue 3 + Vite + Pinia |
| B 端后台 | [`apps/admin`](apps/admin) | Next.js 15 (App Router) + React 19 + Tailwind |

共享包：[`packages/shared`](packages/shared)（Zod 契约）、[`packages/api-client`](packages/api-client)（由 OpenAPI 生成）、[`packages/config`](packages/config)（共享 lint/ts 配置）、[`packages/ui`](packages/ui)（后台组件库）。

## 快速开始

```bash
pnpm install          # 安装 Node 侧依赖
cp .env.example .env  # 填写环境变量
docker compose up -d  # 启动 Postgres / Redis / S3 对象存储
pnpm dev              # 并行启动所有 Node 服务
```

Python 侧：

```bash
cd apps/ai-service
uv sync
uv run uvicorn app.main:app --reload
```

## 目录速览

```
citybuddy/
├─ harness/          代理运行时资产（角色 / 提示词 / 策略 / 评测）
├─ openspec/         规格与变更提案
├─ .claude/          Claude Code 配置（技能 / 子代理 / 钩子 / 命令）
├─ apps/             四个应用
├─ packages/         共享包
├─ docs/             架构 / ADR / 接口 / 运维手册
├─ infra/            Docker / Terraform / K8s
├─ scripts/          脚本（codegen / dev / ci）
└─ tests/            跨应用 E2E 与夹具
```

## 工作流：Spec → Plan → Implement → Verify

1. **提案**：在 `openspec/changes/<change-id>/` 写 `proposal.md`（为什么、做什么、影响范围）。
2. **规格增量**：在 `openspec/changes/<change-id>/specs/<capability>/spec.md` 写 `## ADDED/MODIFIED/REMOVED Requirements`。
3. **任务拆解**：`tasks.md` 变成可勾选的清单。
4. **实现**：按 `tasks.md` 逐条落地，代码风格遵循 [`harness/conventions/`](harness/conventions/)。
5. **验证**：勾完任务后走 `.claude/skills/verify-change`。
6. **归档**：合并后 `openspec/archive/` 存历史。

详见 [`openspec/AGENTS.md`](openspec/AGENTS.md) 与 [`AGENTS.md`](AGENTS.md)。

## 命令

```bash
pnpm dev            # 并行开发
pnpm build          # 全量构建
pnpm lint           # 全量 lint
pnpm typecheck      # 全量类型检查
pnpm test           # 全量单测
pnpm test:e2e       # 跨应用 E2E
pnpm codegen        # 从 NestJS OpenAPI 生成 api-client
```
