# Tasks: 冷启动期官方种子活动兜底推荐

## 1. 契约

- [ ] 1.1 在 `packages/shared/src/contracts/activity.ts` 的 `ActivitySchema` 增加 `isOfficial`（布尔，默认 false）
- [ ] 1.2 `pnpm codegen` 更新 `packages/api-client`

## 2. 后端

- [ ] 2.1 `apps/api/prisma/schema.prisma` 的 `Activity` 模型增加 `isOfficial Boolean @default(false) @map("is_official")`
- [ ] 2.2 生成 Prisma 迁移：`pnpm db:migrate`
- [ ] 2.3 `ActivityRepository` 查询时带出 `isOfficial`
- [ ] 2.4 `ActivityService` 的映射函数补上 `isOfficial`
- [ ] 2.5 `DiscoveryService` 实现冷启动排序：结果少于 5 个时，官方活动优先、其次按 `hostCreditScore` 降序
- [ ] 2.6 新增配置项 `DISCOVERY_COLD_START_THRESHOLD`（默认 5），加入 `app.config.ts`
- [ ] 2.7 B 端发布活动接口支持 `isOfficial`（仅 operator/admin 角色可置为 true）

## 3. 前端

- [ ] 3.1 C 端 `ActivityCard` 对官方活动展示「官方」角标
- [ ] 3.2 B 端活动发布表单增加「官方活动」开关（仅 operator/admin 可见）

## 4. 测试

- [ ] 4.1 单测：候选不足阈值时走冷启动排序
- [ ] 4.2 单测：候选充足时保持原有打分排序
- [ ] 4.3 单测：非 operator 不能发布官方活动

## 5. 文档与收尾

- [ ] 5.1 `openspec/specs/activity-discovery/spec.md` 合并本次增量
- [ ] 5.2 `pnpm lint && pnpm typecheck && pnpm test` 全绿
- [ ] 5.3 `openspec validate --all` 通过
- [ ] 5.4 归档到 `openspec/changes/archive/`
