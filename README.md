# CityBuddy

> **一句话**：用一句话说清想找什么，AI 帮你匹配**时间、地点、预算都合适**的同城局 ——
> 找到人、报上名、线下见面、评价之后，**信用分回流**让下一次匹配更准。

面向青年群体的 **AI 原生同城搭子** 应用：它解决的不是「没有活动」，而是
**「有活动，但说不清、筛不动、不敢去」**三件事：

| 痛点                                                                      | 做法                                                                        |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **表达不清** ——「想找个地方待着」「周末想动一动」这种话，没法用筛选器表达 | 自然语言 → **意图识别**（类别 / 区域 / 预算 / 时段）                        |
| **筛选成本高** ——几十个局，靠筛选器翻来翻去                               | **结构过滤 + 稀疏/稠密双路召回 + RRF 融合**                                 |
| **不敢去** ——不知道对方是谁、出了事找谁                                   | **实名 + 信用分 + 强制紧急联系人 + 线下相认暗号**（站内不聊天、不留微信号） |

**完整闭环**：表达需求 → AI 匹配 → 看局 → 报名 → 线下见面 → 评价 → **信用分回流** → 更好的匹配。

<p align="center">
  <img src="docs/portfolio/screenshots/01-c-plaza.png" width="240" alt="C 端 · 广场" />
  <img src="docs/portfolio/screenshots/02-c-discovery.png" width="240" alt="C 端 · AI 找局" />
  <img src="docs/portfolio/screenshots/07-b-ai-debug-rrf.png" width="480" alt="B 端 · AI 意图检索调试台：三路召回与 RRF 分解" />
</p>

> 上面三张都是**真实运行的应用**自动截的（脚本：[`docs/portfolio/demo-tour.mjs`](docs/portfolio/demo-tour.mjs)），
> 不是设计稿、不是效果图。完整演示手册见 **[`docs/portfolio/README.md`](docs/portfolio/README.md)**。

---

## 快速开始

**路径 A · 容器化（一条命令，推荐用来演示）** —— 宿主机只需要 Docker：

```bash
cp .env.example .env                      # 必须填 JWT_SECRET 与 PHONE_ENCRYPTION_KEY
                                          # （两项在 .env.example 里刻意留空，缺一个就明确报错；
                                          #   生成命令见 docs/runbooks/local-dev.md）
docker compose --profile full up -d --build
```

迁移与种子数据由一次性的 `db-init` 服务代劳。起来之后：

| 入口           | 地址                         | 演示账号                                                 |
| -------------- | ---------------------------- | -------------------------------------------------------- |
| **C 端 H5**    | http://localhost:5173        | 微信一键授权（本地走开发码 `dev-wechat-code`）           |
| **B 端运营台** | http://localhost:3001/login  | `haolin.lin@citybuddy.internal` / `CityBuddy#Enterprise` |
| 业务后端       | http://localhost:3000/api/v1 | —                                                        |
| AI 服务        | http://localhost:8765        | —                                                        |

⚠️ **上面的账号口令只用于本地演示** —— 它是**种子数据里的公开默认口令**
（`apps/api/prisma/seed.ts` 里就写着「生产要换」）。
**部署到任何可被他人访问的环境前，必须换掉它。**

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

### 这份 README 的边界（如实说明）

- ✅ **「能自己跑起来」已本地验证**：容器栈一条命令起四个应用；
  CI 流水线（8 个 job）绿；四个镜像构建并真跑起来过；共享包产出 `.d.ts`。
  逐条验收记录见 [`openspec/changes/archive/2026-12-17-0009a-delivery/qa-report.md`](openspec/changes/archive/2026-12-17-0009a-delivery/qa-report.md)。
- ❌ **线上可访问：未做**。没有部署到任何云主机或容器平台，`infra/k8s/` 仍是 README 状态。
  作品集交付的是「**能自己跑起来**」，不是「我的线上地址」。
- ❌ **微信小程序端未构建、未上传**；C 端只交付 H5。
- ✅ **种子活动的封面已入库、可复现**（0014）：封面图随代码进仓库
  （`seed-assets/`，来自 **Pexels 免费可商用图库**、逐条记了来源与许可，
  **无人脸 / 无二维码 / 无引流内容**；**非真实活动照片**，只是类目示意图），
  一键启动时自动上传到对象存储并绑定到种子活动 ⇒
  **clone 之后跑起来就有真封面**，不再需要手工补图。
  装配步骤是**非致命**的：对象存储不可用时整套照常启动，页面落到设计系统内的渐变占位图。
- ⚠️ **当前 C 端匹配的「理由生成」阶段会走降级**（守卫挡下模型写的数字），
  意图提取仍是真·模型输出。根因与修法见 [ADR 0003](docs/adr/0003-degraded-contract-and-hallucination-boundary.md)。

---

## 架构

```mermaid
flowchart LR
  subgraph 客户端
    C["C 端 · uni-app<br/>apps/app<br/>H5 5173"]
    A["B 端 · Next.js<br/>apps/admin<br/>3001"]
  end

  subgraph 服务
    API["业务后端 · NestJS<br/>apps/api<br/>3000"]
    AI["AI 服务 · FastAPI<br/>apps/ai-service<br/>8765"]
  end

  subgraph 数据
    PG[("PostgreSQL 16<br/>+ pgvector")]
    REDIS[("Redis 7")]
    S3[("S3 对象存储<br/>MinIO")]
  end

  C -->|"/api/v1"| API
  A -->|"/api/v1"| API
  API -->|"HTTP + X-API-Key<br/>意图 / 向量 / 理由"| AI
  API --> PG
  API --> REDIS
  API --> S3
  AI -->|"OpenAI 兼容接口"| LLM["LLM / Embedding 模型"]
```

**四层职责，一句话各一：**

| 层                                | 职责                                                              |
| --------------------------------- | ----------------------------------------------------------------- |
| **C 端**（uni-app + Vue 3）       | 用户侧：找局、看局、报名、发局、评价；**小程序端未构建**          |
| **B 端**（Next.js App Router）    | 运营侧：数据看板、活动审核、用户纠偏、**AI 检索调试台**           |
| **业务后端**（NestJS + Prisma）   | 业务规则、鉴权、**检索编排**（结构过滤 → 召回 → RRF 融合 → 降级） |
| **AI 服务**（FastAPI + Pydantic） | 只做 AI：意图提取、向量化、匹配理由生成、**幻觉守卫**             |

⚠️ **边界是硬的**：`apps/api` **不依赖** `apps/ai-service` 的 Python 代码，
两者只通过 HTTP（`AI_SERVICE_URL` + 服务间 `X-API-Key`）通信；
`apps/app` 与 `apps/admin` 不互相引用，只共享 `packages/`。

完整版（容器视图 / 核心实体 / 时序图）见 [`docs/architecture/system-context.md`](docs/architecture/system-context.md)。

### 数据流：一次找局发生了什么

```mermaid
sequenceDiagram
  participant U as 用户(C 端)
  participant API as 业务后端
  participant AI as AI 服务
  participant PG as PostgreSQL

  U->>API: POST /api/v1/discovery {query}
  API->>AI: /discovery/intent（意图：类别/区域/预算/时段）
  AI-->>API: intent + source(llm|rules)
  API->>PG: 结构过滤 → 候选集（硬约束，先过滤后排序）
  API->>AI: /embedding（查询向量）
  API->>PG: 稀疏(BM25) + 稠密(向量) 召回
  API->>API: RRF 融合（k = 60）
  API->>AI: /discovery/reason（匹配理由）
  AI-->>API: 理由 + 守卫拦截结果
  API-->>U: 活动列表 + 契合度 + 理由 + degraded 标记
```

---

## 关键取舍（**为什么这么设计**）

每条都有一篇 ADR，写清了背景、决策、**被否决的备选**与**代价**：

| 决策                   | 一句话                                                                                    | 记录                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **混合检索的形状**     | 结构过滤是**候选集约束**不是第三路打分；融合用 **RRF** 不用加权求和（三路分数量纲不可比） | [ADR 0002](docs/adr/0002-hybrid-retrieval-shape.md)                       |
| **降级契约与幻觉边界** | 守卫**不放松**：宁可降级也不展示含虚假数字的理由；`degraded` 不得假生成                   | [ADR 0003](docs/adr/0003-degraded-contract-and-hallucination-boundary.md) |
| **契约的唯一来源**     | 跨端字段只在 `packages/shared` 定义；DTO 与 Zod **双写** + 漂移测试 + `pnpm codegen`      | [ADR 0004](docs/adr/0004-contract-single-source-and-codegen.md)           |
| **敏感字段存储**       | **密文（AES-GCM）+ 摘要（HMAC-SHA256）** 两列各司其职；建号走 `upsert` 而非「先查后写」   | [ADR 0005](docs/adr/0005-dual-field-encryption-and-concurrent-upsert.md)  |

索引：[`docs/adr/README.md`](docs/adr/README.md) · [`docs/architecture/decisions.md`](docs/architecture/decisions.md)

---

## 效果如何

**检索质量（2026-12-19 实测，28 条评测 query，规则版意图，干净库）**：

| 指标             | 规则版基线 | 五路策略里的最优（结构约束 + 稀疏 + RRF） |
| ---------------- | ---------- | ----------------------------------------- |
| Recall@10        | **0.8286** | **0.9000**                                |
| MRR              | **0.6319** | **0.7571**                                |
| NDCG@10          | —          | **0.8604**                                |
| 「无匹配」误召回 | 3          | **0**                                     |

**口径、复现命令、原始产物文件**都在 [`docs/eval/baseline-2026-12.md`](docs/eval/baseline-2026-12.md)；
2026-11-15 的历史存档见 [`docs/eval/report.md`](docs/eval/report.md)（**保留原样，未改写**）。

⚠️ **口径纪律**：规则口径与 LLM 口径**分开列、分开标注**。
本轮 **LLM 口径未重跑**，引用 2026-11-15 存档（25 条 query，与规则口径的 28 条**不可直接横比**）——
不拿旧数字冒充新数字，也不拿规则口径冒充 LLM 口径。

---

## 演示

- 手册（**可照着走完**，含每步预期结果）：[`docs/portfolio/README.md`](docs/portfolio/README.md)
- 脚本（**截图的唯一事实源**，可单独重跑）：[`docs/portfolio/demo-tour.mjs`](docs/portfolio/demo-tour.mjs)
- 截图：[`docs/portfolio/screenshots/`](docs/portfolio/screenshots/) —— 广场 / AI 找局 / 个人中心 / 375px 窄屏 /
  数据看板 / AI 调试台（意图提取 + 三路召回 + RRF 分解）/ 用户详情 / 活动审核

| 运营看板                                                                                | AI 检索调试台（RRF 分解）                                                                     | 活动审核                                                                                   |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| <img src="docs/portfolio/screenshots/05-b-dashboard.png" alt="B 端 · 运营与数据看板" /> | <img src="docs/portfolio/screenshots/07-b-ai-debug-rrf.png" alt="B 端 · AI 意图检索调试台" /> | <img src="docs/portfolio/screenshots/09-b-activities.png" alt="B 端 · 活动内容风控中心" /> |

---

## 产品要点

完整 PRD 见 [`docs/product/prd.md`](docs/product/prd.md)（V3.1）。核心约束：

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

检索相关：BM25（`apps/api/src/modules/discovery/retrieval/bm25.ts`）+ pgvector 稠密召回 + RRF 融合（k = 60）。

---

## 工程方法论（这个仓库怎么被组织）

本仓库是 **AI coding 全栈工程骨架**，按三层理念组织：

| 层          | 目录                     | 职责                                                       | 来源理念    |
| ----------- | ------------------------ | ---------------------------------------------------------- | ----------- |
| Harness 层  | [`harness/`](harness/)   | 代理运行时：角色卡、提示词库、工具策略、MCP 注册表、评测集 | harness     |
| Spec 层     | [`openspec/`](openspec/) | 规格驱动：能力规格 + 变更提案（delta）+ 归档               | OpenSpec    |
| Workflow 层 | [`.claude/`](.claude/)   | 执行纪律：技能（Skill）、子代理、命令、钩子                | superpowers |

**「没有 spec 就没有代码」**：跨端改动先改 `packages/shared` 的 Zod schema，
再改实现；`scripts/spec-validate.mjs` 与 `openspec validate` 是闸门。

**规则要落成机械守卫，不只写进文档** —— 例：`scripts/check-dev-scripts.mjs`
（根 `dev` 少起一个服务时，pnpm 是**静默跳过、退出码 0**，只有守卫能抓住）、
`scripts/check-plan-status.mjs`（`pnpm plan` 漏读一张表 ⇒ 状态视图会说谎）、
`apps/api/test/dto-drift.spec.ts`（DTO 与 Zod 契约不许漂移）。

## 目录速览

```
citybuddy/
├─ harness/          代理运行时资产（角色 / 提示词 / 策略 / 评测）
├─ openspec/         规格与变更提案（config.yaml 是上下文与规则来源）
├─ .claude/          Claude Code 配置（技能 / 子代理 / 钩子 / opsx 命令）
├─ docs/
│  ├─ product/       PRD 与产品文档
│  ├─ architecture/  架构图与 ADR
│  ├─ adr/           架构决策记录（每条都写清代价）
│  ├─ eval/          评测报告与原始产物
│  ├─ portfolio/     演示手册 + 截图 + 脚本
│  ├─ api/           接口约定
│  └─ runbooks/      运维手册
├─ apps/             四个应用
├─ packages/         共享包
├─ infra/            Docker / Terraform / K8s
├─ scripts/          脚本（codegen / dev / 规范校验 / 机械守卫）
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
pnpm lint           # 全量 lint（含两条机械守卫）
pnpm typecheck      # 全量类型检查
pnpm test           # 全量单测
pnpm test:e2e       # 跨应用 E2E
pnpm codegen        # 从 OpenAPI 生成 api-client
pnpm spec:validate  # 校验 OpenSpec 变更与规格
pnpm plan           # 看路线图上每个模块的状态
```
