# CityBuddy

> 面向青年群体的 **AI 原生同城搭子** 应用：用一句话描述想参加什么活动，AI 帮你匹配时间、地点、预算都合适的局。

本仓库是 **AI coding 全栈工程骨架**，按三层理念组织：

| 层          | 目录                     | 职责                                                       | 来源理念    |
| ----------- | ------------------------ | ---------------------------------------------------------- | ----------- |
| Harness 层  | [`harness/`](harness/)   | 代理运行时：角色卡、提示词库、工具策略、MCP 注册表、评测集 | harness     |
| Spec 层     | [`openspec/`](openspec/) | 规格驱动：能力规格 + 变更提案（delta）+ 归档               | OpenSpec    |
| Workflow 层 | [`.claude/`](.claude/)   | 执行纪律：技能（Skill）、子代理、命令、钩子                | superpowers |

## 产品要点

完整 PRD 见 [`docs/product/prd.md`](docs/product/prd.md)（V2.0）。核心约束：

- **合规**：不索取微信号、不做站内聊天 —— 用「入场暗号」线下相认
- **安全**：报名需紧急联系人 + 强制勾选《线下活动安全免责协议》
- **AI 兜底**：匹配接口 5s 超时必须降级为条件筛选，主流程不中断
- **冷启动**：活动少时优先推荐官方种子活动与高信用分局长

## 技术栈

| 模块      | 路径                                 | 技术                                             |
| --------- | ------------------------------------ | ------------------------------------------------ |
| 业务后端  | [`apps/api`](apps/api)               | NestJS 11 + TypeScript + Prisma + PostgreSQL 16  |
| AI 微服务 | [`apps/ai-service`](apps/ai-service) | Python 3.12 + FastAPI + Pydantic v2 + Claude SDK |
| C 端应用  | [`apps/app`](apps/app)               | uni-app + Vue 3 + Vite + Pinia                   |
| B 端后台  | [`apps/admin`](apps/admin)           | Next.js 15 (App Router) + React 19 + Tailwind    |

共享包：[`packages/shared`](packages/shared)（Zod 契约唯一来源）、[`packages/api-client`](packages/api-client)（由 OpenAPI 生成）、[`packages/config`](packages/config)（共享构建配置）、[`packages/ui`](packages/ui)（后台组件库）。

## 快速开始

**路径 A · 容器化（一条命令，推荐用来演示）** —— 宿主机只需要 Docker：

```bash
cp .env.example .env                      # 必须填 JWT_SECRET 与 PHONE_ENCRYPTION_KEY
                                          # （两项在 .env.example 里刻意留空，缺一个就明确报错；
                                          #   生成命令见 docs/runbooks/local-dev.md）
docker compose --profile full up -d --build
```

迁移与种子数据由一次性的 `db-init` 服务代劳。起来之后：
C 端 http://localhost:5173 · B 端 http://localhost:3001/login ·
API http://localhost:3000/api/v1 · AI http://localhost:8765。
B 端演示账号见 `apps/api/prisma/seed.ts` 末尾的输出。

**路径 B · 宿主机开发（要改代码时用）**：

```bash
pnpm install          # 安装 Node 侧依赖
cp .env.example .env  # 填写环境变量
docker compose up -d  # 只启动 Postgres / Redis / S3 对象存储 / MailHog
pnpm db:generate      # 生成 Prisma Client
pnpm db:migrate       # 建表
pnpm db:seed          # 灌入演示数据
pnpm dev              # 并行起 **api(3000) + admin(3001) + C 端 H5(5173)**
pnpm dev:ai           # AI 服务(8765) —— 另开终端（Python 项目，不在 pnpm workspace）
```

⚠️ **两条路径二选一，别同时跑** —— 会抢 3000 / 3001 / 5173 / 8765。
✅ **`pnpm dev` 现在起 C 端 H5**（2026-12-18，0011）：`apps/app` 补了裸 `dev` 脚本
（= `dev:h5`，uni-app 的平台默认定案为 H5），根 `dev` 也改成**显式列三个服务**，
并加了机械守卫 `scripts/check-dev-scripts.mjs`（`pnpm lint` 会跑）——
pnpm 对「缺脚本的包」是**静默跳过、退出码 0**，只有守卫能抓住这种少起一个服务的情况。
详见 [`docs/runbooks/local-dev.md`](docs/runbooks/local-dev.md)。

Python 侧：

```bash
cd apps/ai-service
uv sync --all-extras
uv run uvicorn app.main:app --reload
```

## 目录速览

```
citybuddy/
├─ harness/          代理运行时资产（角色 / 提示词 / 策略 / 评测）
├─ openspec/         规格与变更提案（config.yaml 是上下文与规则来源）
├─ .claude/          Claude Code 配置（技能 / 子代理 / 钩子 / opsx 命令）
├─ docs/
│  ├─ product/       PRD 与产品文档
│  ├─ architecture/  架构图与 ADR
│  ├─ api/           接口约定
│  └─ runbooks/      运维手册
├─ apps/             四个应用
├─ packages/         共享包
├─ infra/            Docker / Terraform / K8s
├─ scripts/          脚本（codegen / dev / 规范校验）
└─ tests/            跨应用 E2E 与夹具
```

## 工作流：Spec → Apply → Verify → Archive

由 **OpenSpec CLI**（`@fission-ai/openspec`）驱动，Claude Code 内可直接用：

```
/opsx:propose "需求描述"   # 生成 proposal + specs + design + tasks
/opsx:apply                # 按 tasks 逐条实现
/opsx:archive              # 合并增量进主 spec 并归档
/opsx:explore              # 发散讨论 / 澄清需求
/opsx:sync                 # 只同步 delta，不归档
```

项目上下文与写作规则写在 [`openspec/config.yaml`](openspec/config.yaml)；
通用约定见 [`AGENTS.md`](AGENTS.md)。

## 命令

```bash
pnpm dev            # 并行开发（**api + admin + C 端 H5**）
pnpm dev:ai         # AI 服务(8765) —— 另开终端（Python 项目）
docker compose --profile full up -d --build   # 一键起整套（容器化，演示用）
pnpm build          # 全量构建
pnpm lint           # 全量 lint
pnpm typecheck      # 全量类型检查
pnpm test           # 全量单测
pnpm test:e2e       # 跨应用 E2E
pnpm codegen        # 从 OpenAPI 生成 api-client
pnpm spec:validate  # 校验 OpenSpec 变更与规格
```
