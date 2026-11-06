# 命名约定

## 通用

| 对象       | 规则                                | 例                                                  |
| ---------- | ----------------------------------- | --------------------------------------------------- |
| 目录       | kebab-case                          | `activity-publishing/`                              |
| 文件       | kebab-case（TS/JS/Vue/Python 一致） | `activity-search.service.ts` / `activity_search.py` |
| React 组件 | PascalCase `.tsx`                   | `ActivityCard.tsx`                                  |
| Vue 组件   | PascalCase `.vue`                   | `ActivityCard.vue`                                  |
| 常量       | UPPER_SNAKE_CASE                    | `MAX_DISCOVERY_COLD_START_THRESHOLD`                |
| 布尔       | `is` / `has` / `can` 前缀           | `isActive`, `hasPermission`                         |
| 事件       | 过去式                              | `activityCreated`, `enrollmentConfirmed`            |
| 数据库表   | 复数 snake_case                     | `activities`                                        |
| 数据库字段 | snake_case                          | `created_at`                                        |

## TypeScript

- 类型/接口：`PascalCase`；接口不加 `I` 前缀。
- 枚举值：`UPPER_SNAKE`（字符串枚举用 `'activity_matched'` 这类 snake 值）。
- 常量导出用 `as const` 代替 `enum`（避免运行时开销、便于 tree-shake）。
- 函数/方法：`camelCase`；私有成员前缀 `_`。

## Python

- 模块/函数/变量：`snake_case`；类 `PascalCase`；常量 `UPPER_SNAKE_CASE`。
- 私有成员前缀 `_`；Pydantic 模型字段用 `snake_case`，对外 JSON 契约用 `camelCase` 时显式配置 alias。

## API

- 路径：小写 + kebab-case，复数资源名：`/api/v1/activities`、`/api/v1/activities/{id}`。
- **不要**用动词开头（`/getActivities` ❌），动词放方法上（`POST /activities/{id}/cancel`）。
- 响应包一层：`{ "data": ..., "meta": { "page": 1, "total": 100 } }`；错误：`{ "error": { "code": "...", "message": "..." } }`。
- 错误码：大写下划线，如 `ACTIVITY_NOT_FOUND`、`ACTIVITY_FULL`。

## 跨端契约

- `packages/shared` 的文件名按领域：`contracts/activity.ts`、`contracts/enrollment.ts`。
- 字段名在 JSON 层统一 `camelCase`；数据库层 `snake_case`，转换只在 Repository 边界发生。
