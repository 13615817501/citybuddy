# Tasks

## 1. 契约层（packages/shared + packages/api-client）

- [x] 1.1 在 `apps/api/src/modules/user/dto/user-profile.dto.ts` 的 `MeProfileDto` 新增 `hostedCount: number` 字段
- [x] 1.2 新增 `PendingReviewActivityDto`、`PendingReviewActivityListDto`、`EnrollmentExportDto`
- [x] 1.3 跑 `pnpm codegen` 重新生成 `packages/api-client`（41 个类型）

## 2. 后端（apps/api）

- [x] 2.1 在 `MeProfileDto` 新增 `hostedCount: number` 字段，`UserService.me()` 聚合 `hostId = userId AND endsAt <= now AND status != CANCELLED`
- [x] 2.2 `GET /users/me/pending-reviews` 端点（**用 NOT EXISTS 在数据库层过滤**，原始 SQL）
- [x] 2.3 `GET /activities/hosted-by-me` 端点（独立端点，从令牌取 userId）
- [x] 2.4 `GET /activities/:id/enrollments/export` 端点（**显式 SELECT 字段**，物理排除紧急联系人，CSV 上传 S3）
- [x] 2.5 Swagger 注解完整；`pnpm --filter @citybuddy/api test` 全绿（450 测试）

## 3. 前端（apps/app）

- [x] 3.1 底部导航栏放开「我的」tab，`pages.json` 注册 3 个新页面路由
- [x] 3.2 个人中心页（`pages/profile/index`）：数据面板（信用分 / 评价均分 / **成局次数 = hostedCount** / 履约率）+ 我的活动两栏 tab + 待评价入口 + 导出报名表
- [x] 3.3 待评价活动列表页（`pages/review/pending`）：活动卡片（标题 / 结束时间 / 评价进度）
- [x] 3.4 评价提交页（`pages/review/submit`）：星级选择 + 到场/未到场 + 短评 + **防抖提交**
- [x] 3.5 导出报名表跨端适配：**H5 用 `window.location.href`，小程序用 `wx.downloadFile` + `wx.openDocument`**（条件编译 `#ifdef`）
- [x] 3.6 `pnpm --filter @citybuddy/app test` 全绿（165 测试）

## 4. 测试与验证

- [x] 4.1 后端单测通过（450 测试）
- [x] 4.2 前端单测通过（165 测试）
- [x] 4.3 冒烟脚本更新：新增 hosted-by-me / pending-reviews / export 权限校验
- [x] 4.4 e2e 测试新增：`tests/e2e/c06-profile.spec.ts`（评价闭环 + 导出 CSV 安全断言）
- [x] 4.5 `pnpm typecheck` 与 `pnpm lint` 全绿

## 5. 文档与归档

- [x] 5.1 Swagger 注解完整
- [x] 5.2 更新 `docs/plan/roadmap.md` 第 60 行，标记为 ✅
- [x] 5.3 跑 `openspec validate --all --strict` 验证通过
- [x] 5.4 写收尾交接单

## Workflow follow-up

- 归档前自测（`harness/conventions/pre-archive-qa.md`）
- `/opsx:archive 0008c-2-c-profile` 归档
- 更新 `docs/handoff/README.md` 索引
