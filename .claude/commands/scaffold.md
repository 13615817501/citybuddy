---
description: 按项目约定生成新模块骨架（NestJS 模块 / FastAPI 路由 / uni-app 页面 / Next.js 路由 / 共享契约）
argument-hint: <类型> <名称>，如 "module activity"、"page activity-list"、"contract enrollment"
---

按约定生成骨架：**$ARGUMENTS**

## 支持的类型

| 类型                 | 目标                                                      |
| -------------------- | --------------------------------------------------------- |
| `module <name>`      | `apps/api/src/modules/<name>/`                            |
| `ai-route <name>`    | `apps/ai-service/app/api/v1/<name>.py` + service + schema |
| `page <name>`        | `apps/app/src/pages/<name>/`（并注册到 `pages.json`）     |
| `admin-route <name>` | `apps/admin/src/app/<name>/`（App Router）                |
| `contract <name>`    | `packages/shared/src/contracts/<name>.ts`                 |
| `package <name>`     | `packages/<name>/`                                        |

## 生成规则

1. **先读同类已有实现**（用 Glob/Grep 找一个最接近的），照抄结构与命名，不自创风格。
2. 只生成**骨架**：目录、文件、导出、路由注册、空实现 + `// TODO`。
3. **不写业务逻辑**——业务逻辑要由 `/opsx:propose` → `/opsx:apply` 流程驱动。
4. 生成的代码必须通过 `pnpm lint` 和 `pnpm typecheck`。
5. 涉及共享契约的，提醒用户后续要跑 `pnpm codegen`。

## 完成后汇报

- 生成了哪些文件
- 需要用户补充的 TODO 清单
- 下一步建议（写 spec？实现？跑 codegen？）
