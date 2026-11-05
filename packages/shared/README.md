# @citybuddy/shared — 跨端契约

**唯一事实源**。跨端消费的字段、枚举、错误码只在这里定义。

## 规则

1. 用 **Zod** 定义 schema，用 `z.infer` 导出 TS 类型 —— 一处定义，两处使用。
2. 枚举用 `as const` 数组，**不用** TS `enum`。
3. JSON 层字段 `camelCase`；数据库层 `snake_case`，转换只在后端 Repository 边界。
4. 改契约后必须跑 `pnpm codegen` 更新 `packages/api-client`。
5. 各端**不得**复制接口类型。

## 目录

```
src/contracts/
├─ common.ts   分页、错误响应、错误码
├─ helper.ts   帮手档案与搜索
├─ order.ts    订单状态机与迁移规则
└─ request.ts  服务需求
```

## 使用

```ts
import { HelperSchema, type Helper, ErrorCode } from '@citybuddy/shared';

const helper = HelperSchema.parse(raw); // 外部数据先校验再用
if (err.code === ErrorCode.HELPER_UNAVAILABLE) { /* ... */ }
```

后端可以直接 import 同一份类型；前端与服务端共用，保证不漂移。
