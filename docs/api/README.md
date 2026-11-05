# API 文档

## 权威来源

**接口的权威来源是 `apps/api` 的代码 + `packages/shared` 的契约**，不是本文档。

本文档只记录**约定**与**索引**；具体字段看 Swagger：`http://localhost:3000/api/docs`。

## 基础约定

| 项 | 约定 |
|---|---|
| 前缀 | `/api/v1`（破坏性变更走 `/api/v2`） |
| 资源命名 | 小写 kebab-case 复数：`/helpers`、`/service-requests`、`/orders` |
| 动词 | 放在方法上，不放在路径里：`POST /orders/{id}/accept` |
| 鉴权 | `Authorization: Bearer <accessToken>` |
| 服务间调用 | `X-API-Key: <AI_SERVICE_API_KEY>` |
| 字段命名 | JSON 层 camelCase；数据库层 snake_case |
| 分页 | `?page=1&pageSize=20`，pageSize 上限 100 |

## 响应格式

成功：

```json
{ "data": { }, "meta": { "page": 1, "pageSize": 20, "total": 100 } }
```

失败：

```json
{ "error": { "code": "HELPER_NOT_FOUND", "message": "帮手不存在或已下线" } }
```

## 错误码

见 `packages/shared/src/contracts/common.ts` 的 `ErrorCode`。前端**按 code 分支**，不按 HTTP 状态猜。

| 码 | HTTP | 含义 |
|---|---|---|
| `UNAUTHORIZED` | 401 | 未登录或令牌失效 |
| `ROLE_REQUIRED` | 403 | 角色不匹配 |
| `VALIDATION_ERROR` | 422 | 参数校验失败 |
| `HELPER_NOT_FOUND` | 404 | 帮手不存在或已下线 |
| `HELPER_UNAVAILABLE` | 409 | 帮手当前不可接单 |
| `HELPER_CAPACITY_REACHED` | 409 | 帮手接单数已满 |
| `ORDER_NOT_FOUND` | 404 | 订单不存在 |
| `ORDER_INVALID_TRANSITION` | 409 | 非法状态迁移 |
| `ORDER_ALREADY_ASSIGNED` | 409 | 该需求已有进行中的订单 |

## 接口清单

| 方法 | 路径 | 说明 | 鉴权 |
|---|---|---|---|
| GET | `/health` | 健康检查 | 否 |
| POST | `/api/v1/auth/login/sms` | 手机号验证码登录 | 否 |
| GET | `/api/v1/helpers` | 搜索帮手 | 是 |
| GET | `/api/v1/helpers/{id}` | 帮手详情 | 是 |

> 新增接口时同步更新本表，并确保 Swagger 注解完整（`pnpm --filter @citybuddy/api codegen`）。
