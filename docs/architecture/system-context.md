# 系统上下文

## 容器视图

```mermaid
flowchart LR
  subgraph Clients["客户端"]
    C[微信 / 支付宝 / H5 / App<br/>apps/app]
    A[B 端后台<br/>apps/admin]
  end

  subgraph Services["服务"]
    API[业务后端<br/>apps/api<br/>NestJS]
    AI[AI 微服务<br/>apps/ai-service<br/>FastAPI]
  end

  subgraph Data["数据层"]
    PG[(PostgreSQL 16)]
    REDIS[(Redis 7)]
    S3[(S3 对象存储)]
  end

  C -->|HTTPS /api/v1| API
  A -->|HTTPS /api/v1| API
  API -->|HTTP + X-API-Key| AI
  API --> PG
  API --> REDIS
  API --> S3
  AI --> LLM[Anthropic API]
```

## 核心实体

```mermaid
erDiagram
  User ||--o{ Activity : "发起"
  User ||--o{ Enrollment : "报名"
  Activity ||--o{ Enrollment : "包含"
  User ||--o{ Report : "举报人"
  Activity ||--o{ Report : "被举报"
  User ||--o{ MatchLog : "匹配日志"
```

| 实体            | 说明                                                                                 |
| --------------- | ------------------------------------------------------------------------------------ |
| `User`          | 用户。既是局长也是搭子；带信用分、偏好标签、封禁状态                                 |
| `Activity`      | 活动（局）：时间、地点、人数上限、费用模式、状态、是否官方；**团长联系方式（密文）** |
| `Enrollment`    | 报名：紧急联系人、免责协议时间                                                       |
| `Report`        | 举报：针对活动或用户（**多态指针** —— 两个外键列各管一种）                           |
| `CoverUpload`   | 封面图上传记录：`(coverKey, userId)` —— 用来校验封面图 key 的归属                    |
| `SensitiveWord` | 敏感词库                                                                             |
| `MatchLog`      | AI 匹配日志：意图提取、三路召回打分、降级标记                                        |

## 数据流：找局 → 报名 → 线下相认

```mermaid
sequenceDiagram
  participant U as 用户(C端)
  participant API as 业务后端
  participant AI as AI 微服务
  participant DB as PostgreSQL

  U->>API: POST /api/v1/discovery（自然语言）
  API->>DB: 取候选活动
  alt AI 可用（5s 内）
    API->>AI: POST /api/v1/discovery
    AI-->>API: 活动 + 分数 + 理由 + 三路打分
  else AI 超时或不可用
    API->>API: 降级：按时间/距离条件筛选
    API-->>U: 降级结果（degraded=true）
  end
  API->>DB: 写 MatchLog
  API-->>U: 活动列表 + 匹配理由

  U->>API: POST /enrollments/activities/{id}
  Note over API: 事务：校验名额 → 建报名 → 占名额 → 活动转 full
  API-->>U: 报名成功
```

## 关键约束

| 约束                               | 落地位置                                                                          |
| ---------------------------------- | --------------------------------------------------------------------------------- |
| 不展示微信号/二维码、不做站内聊天  | `packages/shared/src/contracts/enrollment.ts`（报名记录里**没有任何相认类字段**） |
| 团长自填集合特征，双方线下互相核对 | `packages/shared/src/contracts/activity.ts`（`meetingFeature`）                   |
| **团长联系方式仅报名者可见**       | `GET /activities/{id}/host-contact`（独立端点，**不在活动详情里**）               |
| **团长联系方式加密存储**           | `activities.host_contact_phone` + **独立的 HKDF 派生域**（不复用手机号那组）      |
| **解密失败降级而非报错**           | `ActivityService.hostContact`（catch → `phone: null` + 日志，**不是 500**）       |
| **举报多态外键**                   | `reports.target_activity_id` / `target_user_id` 两列各带各的外键                  |
| 报名必须勾选免责协议               | `apps/api/src/modules/enrollment/enrollment.service.ts`                           |
| 名额校验与占用必须原子             | `EnrollmentRepository.enrollWithQuota`                                            |
| AI 匹配 5s 超时必须降级            | `apps/api/src/modules/discovery/discovery.service.ts`                             |
| 发布前必须过合规检测               | `apps/api/src/modules/activity/activity.service.ts`                               |
| 契约单一来源                       | `packages/shared`                                                                 |

## 一致性策略

| 数据           | 策略                                     |
| -------------- | ---------------------------------------- |
| 报名与名额     | 强一致（单事务）                         |
| 活动发布与下架 | 强一致                                   |
| 信用分         | 最终一致（异步累计，看板可容忍延迟）     |
| 匹配结果与日志 | 最终一致（异步写日志，失败不影响主流程） |
