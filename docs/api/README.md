# API 文档

## 权威来源

**接口的权威来源是 `apps/api` 的代码 + `packages/shared` 的契约**，不是本文档。

本文档只记录**约定**与**索引**；具体字段看 Swagger：`http://localhost:3000/api/docs`。

## 基础约定

| 项         | 约定                                                                  |
| ---------- | --------------------------------------------------------------------- |
| 前缀       | `/api/v1`（破坏性变更走 `/api/v2`）                                   |
| 资源命名   | 小写 kebab-case 复数：`/activities`、`/enrollments`、`/admin/reports` |
| 动词       | 放在方法上，不放在路径里：`POST /activities/{id}/cancel`              |
| 鉴权       | `Authorization: Bearer <accessToken>`                                 |
| 服务间调用 | `X-API-Key: <AI_SERVICE_API_KEY>`                                     |
| 字段命名   | JSON 层 camelCase；数据库层 snake_case                                |
| 分页       | `?page=1&pageSize=20`，pageSize 上限 100                              |

## 响应格式

成功：

```json
{ "data": {}, "meta": { "page": 1, "pageSize": 20, "total": 100 } }
```

失败：

```json
{ "error": { "code": "ACTIVITY_FULL", "message": "活动名额已满" } }
```

## 错误码

见 `packages/shared/src/contracts/common.ts` 的 `ErrorCode`。前端**按 code 分支**，不按 HTTP 状态猜。

| 码                           | HTTP | 含义                                      |
| ---------------------------- | ---- | ----------------------------------------- |
| `UNAUTHORIZED`               | 401  | 未登录或令牌失效                          |
| `ROLE_REQUIRED`              | 403  | 角色不匹配 / 无权访问该资源               |
| `VALIDATION_ERROR`           | 422  | 参数校验失败                              |
| `WECHAT_AUTH_FAILED`         | 401  | 微信授权凭证无效 / 已过期 / 已用过        |
| `WECHAT_SERVICE_UNAVAILABLE` | 503  | 微信授权服务不可用（上游错误或超时）      |
| `PHONE_IN_USE`               | 422  | 手机号已归属其他账号                      |
| `ACTIVITY_NOT_FOUND`         | 404  | 活动不存在或已下架                        |
| `ACTIVITY_FULL`              | 409  | 名额已满                                  |
| `ACTIVITY_CANCELLED`         | 409  | 活动已取消或已下架                        |
| `ACTIVITY_ALREADY_STARTED`   | 422  | 开始时间必须晚于当前时间                  |
| `ENROLLMENT_DUPLICATED`      | 409  | 重复报名                                  |
| `ENROLLMENT_NOT_FOUND`       | 404  | 报名记录不存在                            |
| `AGREEMENT_REQUIRED`         | 422  | 未勾选《线下活动安全免责协议》            |
| `MODERATION_REJECTED`        | 422  | 内容未通过合规检测                        |
| `USER_BANNED`                | 403  | 账号被封禁                                |
| `AI_UNAVAILABLE`             | 503  | AI 服务不可用（通常已降级，不会直接返回） |

> **参数校验失败统一 422 / `VALIDATION_ERROR`**（Nest 默认是 400 / `BAD_REQUEST`，
> 与这张表对不上）。前端按 `error.code` 分支，不按 HTTP 状态猜。

## 接口清单

### C 端

| 方法 | 路径                                   | 说明                                                           | 鉴权 |
| ---- | -------------------------------------- | -------------------------------------------------------------- | ---- |
| GET  | `/health`                              | 健康检查                                                       | 否   |
| POST | `/api/v1/auth/login/sms`               | 手机号验证码登录                                               | 否   |
| POST | `/api/v1/auth/login/wechat`            | 微信授权登录（首次授权自动建号，建号时写入偏好标签与常住区域） | 否   |
| GET  | `/api/v1/activities`                   | 活动广场列表                                                   | 是   |
| GET  | `/api/v1/activities/{id}`              | 活动详情                                                       | 是   |
| POST | `/api/v1/activities`                   | 发起活动                                                       | 是   |
| POST | `/api/v1/activities/{id}/cancel`       | 取消活动（仅发起人）                                           | 是   |
| POST | `/api/v1/discovery`                    | AI 找局（自然语言）                                            | 是   |
| POST | `/api/v1/enrollments/activities/{id}`  | 报名                                                           | 是   |
| GET  | `/api/v1/enrollments/mine`             | 我参与的活动                                                   | 是   |
| GET  | `/api/v1/enrollments/{id}/secret-code` | 查看入场暗号                                                   | 是   |

### B 端（operator / admin）

| 方法     | 路径                                    | 说明                                  |
| -------- | --------------------------------------- | ------------------------------------- |
| GET      | `/api/v1/admin/dashboard`               | 看板：日活、发布量、AI 成功率与降级率 |
| GET      | `/api/v1/admin/activities`              | 活动审核列表                          |
| POST     | `/api/v1/admin/activities/{id}/offline` | 强制下架                              |
| GET      | `/api/v1/admin/users`                   | 用户列表                              |
| POST     | `/api/v1/admin/users/{id}/ban`          | 封禁用户                              |
| POST     | `/api/v1/admin/users/{id}/credit-score` | 调整信用分                            |
| GET      | `/api/v1/admin/reports`                 | 举报列表                              |
| POST     | `/api/v1/admin/reports/{id}/resolve`    | 处理举报                              |
| GET/POST | `/api/v1/admin/sensitive-words`         | 敏感词库                              |
| GET      | `/api/v1/admin/ai-debug`                | AI 调试台：意图提取与三路召回打分     |

### AI 微服务（apps/ai-service，服务间调用）

| 方法 | 路径                            | 说明            |
| ---- | ------------------------------- | --------------- |
| POST | `/api/v1/discovery`             | 自然语言找局    |
| POST | `/api/v1/discovery/copywriting` | AI 帮写活动文案 |
| GET  | `/health`                       | 健康检查        |

> 新增接口时同步更新本表，并确保 Swagger 注解完整（`pnpm --filter @citybuddy/api codegen`）。
