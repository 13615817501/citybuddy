# 架构文档

| 文档                                   | 内容                                           |
| -------------------------------------- | ---------------------------------------------- |
| [system-context.md](system-context.md) | 系统上下文、容器视图、领域模型与数据流         |
| [decisions.md](decisions.md)           | 架构决策速查（正式 ADR 在 [../adr/](../adr/)） |

## 写作约定

- 画图用 Mermaid（`mermaid` 代码块），GitHub 原生渲染。
- 图只画**真实存在**的东西；规划中的用虚线并标注「规划」。
- 每个结论要能追溯到 `openspec/specs/` 或 `docs/adr/`。

## 目录结构说明

```
apps/api         业务后端 —— 权威数据源、事务、鉴权、活动与报名的状态控制
apps/ai-service  AI 微服务 —— 模型调用、检索、评测（仅通过 HTTP 解耦）
apps/app         C 端 —— uni-app 跨端
apps/admin       B 端 —— Next.js 后台
packages/shared  跨端契约（唯一事实源）
packages/api-client  由 OpenAPI 生成
packages/config  共享构建配置
packages/ui      B 端共享组件
```
