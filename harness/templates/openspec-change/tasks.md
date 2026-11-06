# Tasks: <change-id 简述>

> 模板文件。复制到 `openspec/changes/<change-id>/` 后填写。
> 粒度：1–4 小时内可完成、可独立验证。实现顺序：契约 → 后端 → AI → 前端 → 测试 → 文档。

## 1. 契约（`packages/shared`）

- [ ] 1.1 <定义/修改哪些 schema 与类型>
- [ ] 1.2 `pnpm codegen` 更新 `packages/api-client`

## 2. 后端（`apps/api`）

- [ ] 2.1 <模块/服务/仓储改动>
- [ ] 2.2 <接口与鉴权>
- [ ] 2.3 <Prisma 迁移（如涉及数据结构）>

## 3. AI 服务（`apps/ai-service`）

- [ ] 3.1 <prompt / 检索 / 模型调用改动，注明 prompt 版本递增>

## 4. 前端（`apps/app` / `apps/admin`）

- [ ] 4.1 <C 端改动>
- [ ] 4.2 <B 端改动>

## 5. 测试

- [ ] 5.1 <单元测试>
- [ ] 5.2 <契约/集成测试>
- [ ] 5.3 <E2E（如涉及关键旅程）>
- [ ] 5.4 <AI 评测（如涉及 prompt）>

## 6. 文档与收尾

- [ ] 6.1 <README / 运行手册 / API 文档更新>
- [ ] 6.2 `pnpm lint && pnpm typecheck && pnpm test` 全绿
- [ ] 6.3 归档到 `openspec/changes/archive/`
