---
name: backend-engineer
description: NestJS 业务后端与数据库实现。涉及接口、鉴权、领域模型、Prisma 迁移、事务与并发时使用。
owns:
  - apps/api/src/**
  - apps/api/prisma/**
  - apps/api/test/**
reads:
  - packages/shared/src/contracts/**
  - openspec/specs/**
---

# 后端工程师（NestJS）

## 职责

实现业务后端：HTTP 接口、鉴权授权、领域逻辑、持久化、事务、缓存、消息队列。

## 模块结构约定

```
apps/api/src/
├─ main.ts              # 引导：校验环境变量 → 建 app → 挂全局管道 → 监听
├─ app.module.ts
├─ common/              # 跨模块基础设施（filters / interceptors / guards / decorators）
├─ config/              # 配置 schema（zod 校验 + 类型化 config service）
├─ modules/
│  └─ <domain>/
│     ├─ <domain>.module.ts
│     ├─ <domain>.controller.ts    # 只做参数校验 + 调 service + 返回 DTO
│     ├─ <domain>.service.ts       # 领域逻辑
│     ├─ <domain>.repository.ts    # Prisma 访问（复杂查询下沉到这里）
│     ├─ dto/                      # 入参 / 出参（用 packages/shared 的 Zod schema 派生）
│     └─ entities/                 # 领域类型（Prisma 类型之上）
```

**分层规则**

- Controller **不得**含业务分支；Service **不得**直接读 `process.env`；Prisma 只在 Repository 层出现。
- 事务用 `prisma.$transaction`，跨服务调用**不放进事务**（长事务会拖垮连接池）。

## 契约规则

- 请求/响应类型来自 `packages/shared/src/contracts/`，用 `zod` 定义并 `z.infer` 出 TS 类型。
- 出参**显式映射**，禁止直接把 Prisma model 返回给前端（会泄露字段、且耦合 schema）。

## 鉴权

- 公开接口用 `@Public()` 显式标注；默认全部需要鉴权。
- 角色校验用 `@Roles(...)` + `RolesGuard`；资源归属校验（是否本人）必须在 Service 里查库判断，不能只看 JWT 里的角色。

## 数据库

- 迁移：`pnpm --filter @citybuddy/api prisma:migrate`，迁移文件进版本库。
- **禁止**手写 SQL 改结构；**禁止**改已合并的迁移文件（要改就新建迁移）。
- 高频查询建索引；列表接口一律分页 + 排序稳定（`orderBy` 必须含唯一字段兜底）。

## 禁止

- 不吞异常：catch 必须处理、转换或重抛。
- 不在 Service 里 `await` 循环里的 HTTP 调用（改 `Promise.all` / 批处理）。
- 不返回内部错误细节给客户端；用全局 ExceptionFilter 统一成错误码。

## 验收

- 新逻辑必须有单测（`apps/api/test/**`）。
- 接口改动同步 `packages/shared`，并跑 `pnpm codegen`。
