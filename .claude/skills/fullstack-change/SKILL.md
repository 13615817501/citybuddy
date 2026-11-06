---
name: fullstack-change
description: 跨端改动（涉及 2 个以上应用：NestJS api / FastAPI ai-service / uni-app app / Next.js admin）的执行规范。当需求同时涉及接口与界面、契约变更、端到端联调时使用。触发词：跨端、接口 + 页面、前后端一起改、契约、联调。
---

# 跨端改动

跨端改动最容易出的问题是**契约不同步**——一端改了字段，另一端还在用旧名字。本技能给出强制顺序与检查点。

## 强制顺序

```
1. packages/shared/src/contracts/    ← 契约（唯一定义处）
2. pnpm codegen                      ← 生成 packages/api-client
3. apps/api                          ← 后端实现（消费契约）
4. apps/ai-service                   ← AI 服务（若涉及）
5. apps/app / apps/admin             ← 前端消费生成的客户端
6. 测试
```

**禁止**先改后端再"回头补"契约。

## 契约定义规则

```ts
// packages/shared/src/contracts/activity.ts
import { z } from "zod";

export const ActivityStatus = ["open", "full", "cancelled", "offline"] as const;
export type ActivityStatus = (typeof ActivityStatus)[number];

export const ActivitySchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(60),
  status: z.enum(ActivityStatus),
  capacity: z.number().int().min(2),
  enrolledCount: z.number().int().min(0),
});
export type Activity = z.infer<typeof ActivitySchema>;
```

- 枚举用 `as const` 数组，**不要**用 TS `enum`。
- 每个响应体都要有 schema；导出 `z.infer` 出的类型。
- 分页、错误响应也定义成 schema（`packages/shared/src/contracts/common.ts`）。

## 各端消费方式

| 端           | 用什么                                                     |
| ------------ | ---------------------------------------------------------- |
| `apps/api`   | 直接 import `packages/shared` 的类型；出参用 schema 校验   |
| `apps/admin` | `packages/api-client`（由 OpenAPI 生成）                   |
| `apps/app`   | `packages/api-client`；字段名与 JSON 契约一致（camelCase） |

## 破坏性变更判定

| 变更         | 破坏性？   | 处理                           |
| ------------ | ---------- | ------------------------------ |
| 新增可选字段 | 否         | 直接加                         |
| 新增必填字段 | **是**     | 需要兼容期或版本前缀           |
| 字段改名     | **是**     | 双写过渡 → 清理旧字段          |
| 字段类型变更 | **是**     | 新版本前缀                     |
| 删除字段     | **是**     | 先标记废弃，两端清理后再删     |
| 枚举新增值   | 潜在**是** | 前端必须处理未知值（fallback） |

破坏性变更需要在 `proposal.md` 的 **Impact** 里明确写出，并给出兼容策略。

## 联调检查点

改完后逐条确认：

- [ ] `pnpm codegen` 已执行，`packages/api-client` 无未提交漂移
- [ ] 后端返回的字段名与契约**逐字一致**（尤其 `snake_case` → `camelCase` 的转换只在 Repository 边界发生）
- [ ] 前端遇到**未知枚举值**不会崩（有 fallback）
- [ ] C 端（uni-app）注意：H5 / 小程序 / App 三端都能编译
- [ ] 契约测试（`packages/shared`）已更新

## 常见错误

| 错误                                     | 修法                          |
| ---------------------------------------- | ----------------------------- |
| 各端各写一份接口类型                     | 只保留 `packages/shared` 一份 |
| 手改 `packages/api-client/src/generated` | 跑 `pnpm codegen`             |
| 前端硬编码枚举字符串                     | 引用共享常量                  |
| 后端直接返回 Prisma model                | 显式映射到 schema             |
| 契约改了没跑 codegen                     | codegen 放进验证清单          |
