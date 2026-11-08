# 上下文装配规则

> 代理的失败往往不是"不够聪明"，而是"看了太多无关的东西"。本文件定义**每个任务类型该加载什么**。

## 通用装配顺序

```
1. 任务描述（用户输入）
2. 交接单                         ← 存在时：docs/handoff/ 最新那份（见 session-handoff.md）
3. AGENTS.md                      ← 永远：硬约束、目录地图
4. openspec/config.yaml          ← 永远：项目上下文、技术栈、写作规则
5. 任务关联的 open spec delta     ← 存在时：openspec/changes/<id>/
6. 角色卡                        ← 按任务类型选 1 个（见下表）
7. 相关源码                       ← 只读会被修改的那几个文件 + 直接依赖
8. 相关契约                       ← 跨端时读 packages/shared/src/contracts/
```

**不加载**的东西：与任务无关的应用目录、历史归档（`openspec/changes/archive/`）、生成物（`dist/`、`.next/`）、lockfile。

> **交接单优先于其他文档**：它是上一个会话留下的「接手须知」，
> 里面可能有本次任务必须知道的前提（已定位的 bug、试过的方案、别改回去的决策）。
> 详见 [`harness/conventions/session-handoff.md`](../conventions/session-handoff.md)。

## 按任务类型

| 任务类型             | 角色卡            | 额外加载                                                             | 明确不加载         |
| -------------------- | ----------------- | -------------------------------------------------------------------- | ------------------ |
| 需求不清、跨端设计   | architect         | `openspec/specs/**`、现有 `docs/adr/`                                | 具体实现细节       |
| 接口 / 业务逻辑      | backend-engineer  | `apps/api/src/modules/<domain>/**`、`packages/shared/src/contracts/` | 前端与 AI 服务代码 |
| Prompt / 模型 / 检索 | ai-engineer       | `apps/ai-service/app/prompts/**`、`harness/evals/`                   | 前端代码           |
| 页面 / 交互          | frontend-engineer | 目标页面、共享 UI、api-client                                        | 后端实现           |
| 「这改动安全吗」     | qa-engineer       | 变更 diff、相关测试、`openspec/changes/<id>/tasks.md`                | 无关模块           |
| 纯咨询               | 无角色卡          | 仅第 1–3 步                                                          | 全部源码           |

## 上下文预算

- 单次任务读取的源码文件 **≤ 12 个**；超了就说明任务太大，应拆分。
- 优先读 **接口签名与类型定义**（`*.d.ts`、schema、types 文件），再按需读实现。
- 重复探索同一目录时，改用 `Grep` 精准定位，不要整目录读。

## 冲突消解顺序

当发现信息矛盾时，按此优先级采信：

```
运行中的代码/测试  >  自动化检查结果  >  spec 与文档  >  注释与命名  >  你的先验
```

文档过期时，**修正文档**（在同一个 change 里），而不是绕过。

## 记录不确定

任何与上述结论冲突、或规格没写清的点，记到 `openspec/changes/<id>/tasks.md` 的"待澄清"里，不要自行猜测后静默推进。
