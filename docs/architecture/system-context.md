# 系统上下文

## 容器视图

```mermaid
flowchart LR
  subgraph Clients["客户端"]
    C[微信 / 支付宝 / H5<br/>apps/app]
    A[B 端后台<br/>apps/admin]
  end

  subgraph Services["服务"]
    API[业务后端<br/>apps/api<br/>NestJS]
    AI[AI 微服务<br/>apps/ai-service<br/>FastAPI]
    WORKER[异步任务<br/>BullMQ]
  end

  subgraph Data["数据层"]
    PG[(PostgreSQL 16)]
    REDIS[(Redis 7)]
    S3[(MinIO / 对象存储)]
  end

  C -->|HTTPS /api/v1| API
  A -->|HTTPS /api/v1| API
  API -->|HTTP + X-API-Key| AI
  API --> PG
  API --> REDIS
  API --> S3
  API --> WORKER
  WORKER --> AI
  WORKER --> PG
  AI --> LLM[Anthropic API]
```

## 数据流：发布需求 → 派单

```mermaid
sequenceDiagram
  participant U as 用户(C端)
  participant API as 业务后端
  participant AI as AI 微服务
  participant DB as PostgreSQL

  U->>API: POST /service-requests
  API->>DB: 写入需求 (status=open)
  API-->>U: 201 { requestId }

  Note over API,AI: 异步（队列）
  API->>AI: POST /api/v1/match (需求 + 候选帮手)
  alt AI 可用
    AI-->>API: matches[] + reason + summary
  else AI 不可用
    AI-->>API: 降级：规则排序 + degraded=true
  end
  API->>DB: 写入 matches

  U->>API: POST /orders (helperId)
  API->>DB: 事务：校验帮手可接单 + 建订单 + 占名额
  API-->>U: 201 { orderId, status=matched }
```

## 关键约束

| 约束 | 落地位置 |
|---|---|
| 订单状态只能前进或取消 | `packages/shared/contracts/order.ts` 的 `ORDER_TRANSITIONS` |
| 同一需求至多一个进行中订单 | 数据库唯一约束 + 事务 |
| 派单原子性 | 单事务内完成校验与写入 |
| AI 不可用必须能降级 | `apps/ai-service/app/services/matching.py` 的 `_match_with_rules` |
| 契约单一来源 | `packages/shared` |

## 一致性策略

| 数据 | 策略 |
|---|---|
| 订单、账户余额、评价 | 强一致（事务） |
| 撮合候选、推荐排序 | 最终一致（异步队列） |
| 帮手档案、地理位置 | 最终一致（允许秒级延迟） |
| 热点查询结果 | 缓存 + 显式失效策略 |
