# Project Context

> 这是 `openspec/` 空间里所有 change 和 spec 的**项目上下文**。代理在写任何 spec 前先读这里。

## Purpose

CityBuddy 是一个**同城互助**平台：用户（求助者）发布需要帮忙的需求（如搬运、代排队、临时照看），平台匹配合适的帮手（helper），完成交易与评价。AI 能力集中在**需求理解、语义匹配、候选排序与撮合解释**。

## Tech Stack

| 层 | 技术 | 说明 |
|---|---|---|
| 业务后端 | NestJS 11 + TypeScript + Prisma + PostgreSQL 16 | 权威数据源、事务、鉴权、订单状态机 |
| AI 微服务 | Python 3.12 + FastAPI + Pydantic v2 + Anthropic SDK | 模型调用、检索、评测；与业务后端**仅通过 HTTP/队列解耦** |
| C 端 | uni-app + Vue 3 + Vite + Pinia | 微信/支付宝/H5/App |
| B 端后台 | Next.js 15 (App Router) + React 19 + Tailwind | 运营、风控、数据看板 |
| 共享 | pnpm workspaces + `packages/shared`(Zod) + `packages/api-client`(生成) | 跨端契约单一来源 |
| 基础设施 | Redis（缓存/队列）、S3 对象存储（本地用 rclone serve s3）、Docker Compose（本地）、Terraform（IaC） | |

## Project Conventions

### Architecture

- **分层**：Controller（校验/转发）→ Service（领域逻辑）→ Repository（数据访问）。禁止跨层调用。
- **单向依赖**：`apps/*` → `packages/*`；`packages/*` 互不依赖；`apps` 之间不互相 import。
- **AI 隔离**：任何 LLM 调用只发生在 `apps/ai-service`。业务后端通过 `AI_SERVICE_URL` 调用；prompt 不写在 NestJS 里。
- **契约单一来源**：跨端字段定义在 `packages/shared/src/contracts/`，由 Zod 定义并导出类型；`packages/api-client` 由 OpenAPI 生成，**禁止手改**。

### Code Style

- TS 禁 `any`；Python API 边界禁裸 `dict`；跨端 JSON 字段 `camelCase`，数据库 `snake_case`，转换只在 Repository 边界。
- 迁移只走 Prisma；prompt 只放 `apps/ai-service/app/prompts/` 且带版本号。
- 详见 `harness/conventions/`。

### Testing

- 单元测试贴近实现；契约测试覆盖 `packages/shared`；E2E 覆盖关键旅程（发布需求 → 匹配 → 派单 → 完成 → 评价）。
- AI 相关改动必须跑 `harness/evals/`，并记录 token 与延迟。

### Git

- Conventional Commits，一个分支对应一个 change id。详见 `harness/conventions/git.md`。

## Domain Context

### 核心实体

| 实体 | 说明 |
|---|---|
| `User` | 用户（求助者或帮手，同一账号可兼具两种角色） |
| `HelperProfile` | 帮手档案：技能、评分、可服务区域、接单状态 |
| `ServiceRequest` | 求助者发布的需求：类别、时间、地点、预算、描述 |
| `Match` | 撮合结果：`ServiceRequest` × `HelperProfile`，含匹配分与解释 |
| `Order` | 交易：状态机 `pending → matched → accepted → in_progress → completed → cancelled` |
| `Review` | 评价：双向，影响帮手评分 |

### 术语表

| 术语 | 定义 |
|---|---|
| 帮手 helper | 提供服务的一方，有档案与评分 |
| 需求 request | 求助者发布的一次服务需求 |
| 撮合 match | 系统为某个需求推荐的候选帮手集合 |
| 派单 assign | 把订单正式绑定到某个帮手的动作（需原子性） |
| 半径 radius | 帮手的可服务距离上限，默认 5km |

### 状态机与不变量

- `Order` 的状态迁移**只能前进或走取消**，非法迁移由后端拒绝（不是前端禁用按钮）。
- 同一 `ServiceRequest` 在同一时刻只能有一个 `matched`/`accepted` 的订单（唯一约束保证，不靠应用层检查）。
- 派单必须**原子**：校验帮手仍可接单 + 写入订单 + 扣减可接单数，一个事务内完成。

## Constraints & Preferences

- 技术选型：优先选**已被验证**的库；引入新依赖需在 change 的 `design.md` 里写明理由与替代方案。
- 数据库：PostgreSQL 16；地理查询用 `earthdistance`/PostGIS 或经纬度范围过滤（当前版本用范围过滤 + 距离计算）。
- 实时性：撮合结果允许最终一致（异步队列）；订单状态必须强一致。
- 安全：JWT 短时效访问令牌 + 可撤销刷新令牌；敏感字段加密存储；日志不打印个人信息与令牌。

## Out of Scope

- 支付与结算（本期只记录订单金额，不接入支付通道）
- 实时聊天（本期用站内消息，不做 IM）
- 多租户与国际化

## External Dependencies

| 依赖 | 用途 | 失败时的降级 |
|---|---|---|
| Anthropic API | 需求理解、匹配解释、客服问答 | 降级为关键词召回 + 规则排序 |
| Redis | 缓存、限流、队列 | 缓存不可用时直查数据库（限流降级为不生效） |
| 对象存储 | 图片、凭证 | 图片上传失败走占位图 |

## Getting Started

```bash
pnpm install && cp .env.example .env && docker compose up -d
pnpm db:migrate && pnpm dev
```
