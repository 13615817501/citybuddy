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
├─ common.ts     分页、错误响应、错误码、**PhoneSchema（手机号判定标准的唯一事实源）**
├─ user.ts       用户、信用分、偏好标签
├─ activity.ts   活动（局）：类别、状态、费用模式、列表与创建
├─ enrollment.ts 报名、紧急联系人、名额、**HostContactSchema（团长联系方式）**
└─ trust.ts      举报、敏感词、合规检测结果、匹配日志
```

> ⚠️ **`PhoneSchema` 是「手机号格式」的唯一判定标准** ——
> 登录手机号与团长联系方式都用它。
> **紧急联系人电话是另一回事**：那两个字段**故意宽松**
> （`min(6).max(20)`，允许座机与境外号码），**不要**改成严格版。

## 使用

```ts
import { ActivitySchema, type Activity, ErrorCode } from "@citybuddy/shared";

const activity = ActivitySchema.parse(raw); // 外部数据先校验再用
if (err.code === ErrorCode.ACTIVITY_FULL) {
  /* ... */
}
```

后端可以直接 import 同一份类型；前端与服务端共用，保证不漂移。
