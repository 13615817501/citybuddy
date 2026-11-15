# Tasks：发局与状态流转（0005a-publish-and-status）

> 顺序：**契约 → 后端 → 契约生成 → 集成验证 → 文档**。
> 本 change **不涉及 AI 服务**（合规检测与 AI 帮写归 `0005b`），
> **不涉及前端**（C 端发局页归 `0008c`）—— 见文末说明。
> 每完成一条立即勾选。

## 0. 前置修复（阻塞 `pnpm spec:validate`）

- [x] 0.1 `scripts/spec-validate.mjs` 的 change id 正则改成允许**子模块后缀**
      （`/^\d{4}[a-z]?-[a-z0-9]+(-[a-z0-9]+)*$/`）——
      现在的 `/^\d{4}-/` 只认四位数字，认不了 `0005a-` / `0004a-` 这类子模块 id；
      验证三条都要跑：
      ① `node scripts/spec-validate.mjs` 通过（当前唯一失败项消失）；
      ② **正则级回归断言**：`node -e` 对 `0003-retrieval-pipeline` / `0004a-login-and-account` /
      `0005a-publish-and-status` / `0007-admin-console` / `0010a-ai-debug-console`
      断言全部匹配，对 `00055-x` / `0005ab-x` 断言不匹配；
      ③ `openspec validate --all --strict` 通过（7 项全绿）

## 1. 共享契约（packages/shared）

- [x] 1.1 `CreateActivitySchema` 的 `coverUrl` 字段改为 `coverKey`（对象 key），
      新增 `CoverUploadUrlRequestSchema`（`fileName` / `contentType` / `size`）与
      `CoverUploadUrlResponseSchema`（`uploadUrl` / `coverKey` / `coverUrl` / `expiresIn`）；
      验证：`pnpm --filter @citybuddy/shared typecheck` 通过，`CreateActivity` 的类型里
      不再有 `coverUrl`、新增 `coverKey`
- [x] 1.2 新增上传限制的取值常量 `CoverContentType`（`image/jpeg` / `image/png` / `image/webp`）
      与 `CoverUploadMaxBytes`（体积上限），作为跨端唯一事实源；
      验证：常量被 `CoverUploadUrlRequestSchema` 引用，`pnpm --filter @citybuddy/shared typecheck` 通过
- [x] 1.3 `ErrorCode` 新增 `ACTIVITY_NOT_HOST`（非发起人操作）与
      `STORAGE_SERVICE_UNAVAILABLE`（对象存储不可用）；
      验证：`ErrorCode` 类型里两个新键存在，`pnpm --filter @citybuddy/shared typecheck` 通过

## 2. 数据模型与配置

- [x] 2.1 `apps/api/prisma/schema.prisma`：`activities` 加 `endsAt DateTime @map("ends_at")`、
      `coverKey String? @map("cover_key") @db.VarChar(300)`，并加索引 `@@index([status, ends_at])`；
      验证：`pnpm db:generate` 通过，Prisma Client 里出现新字段
- [x] 2.2 **生成 Prisma 迁移**：`prisma migrate dev --create-only` 生成迁移文件后，
      在同一文件里追加一条回填
      `UPDATE activities SET ends_at = scheduled_at + (duration_minutes * INTERVAL '1 minute');`，
      再 `prisma migrate dev` 应用；
      验证：`prisma migrate diff` 的三处检查（status / schema 漂移 / 迁移历史漂移）全部 empty，
      `SELECT count(*) FROM activities WHERE ends_at IS NULL` 为 0
- [x] 2.3 `apps/api/src/config/app.config.ts`：`envSchema` 接入 `S3_ENDPOINT` / `S3_REGION` /
      `S3_ACCESS_KEY` / `S3_SECRET_KEY` / `S3_BUCKET` / `S3_FORCE_PATH_STYLE` /
      `S3_PUBLIC_BASE_URL` / `S3_UPLOAD_URL_TTL_SECONDS`；密钥类变量**不给默认值**（缺失即启动失败）；
      验证：不配 `S3_ACCESS_KEY` 时 API 启动失败并报出缺哪个变量；配齐后正常启动
- [x] 2.4 `.env` 与 `.env.example` 补 `S3_PUBLIC_BASE_URL`（本地值 `http://localhost:9000/citybuddy`）
      与 `S3_UPLOAD_URL_TTL_SECONDS`；
      验证：两份文件里八个 `S3_*` 变量齐全，且 `.env.example` 里不含真实密钥

## 3. 后端 —— 发局必填校验与错误码口径

- [x] 3.1 `activity.service.ts` 的 `create()` 按 design.md D3 的错误码表改抛异常类型：
      参数类 → `UnprocessableEntityException`（422 `VALIDATION_ERROR`），
      开始时间已过 → `UnprocessableEntityException`（422 `ACTIVITY_ALREADY_STARTED`）；
      **现状是 `BadRequestException`（400），与 `docs/api/README.md` 的错误码表对不上** ——
      同一个 `VALIDATION_ERROR` 码，DTO 缺字段时是 422、service 判重时是 400；
      `cancel()` 的同类问题在 5.1 一并改；
      验证：`activity.service.spec.ts` 里断言**状态码**（不只是异常类型）的用例通过，
      且断言的是 422
- [x] 3.2 DTO 层保证「缺标题 / 缺开始时间 / 取值越界」的响应**指明字段**
      （`VALIDATION_ERROR` 的 `details` 里带 `field`）；
      验证：新增用例断言缺标题时 `details` 含 `title`、缺开始时间时含 `scheduledAt`
- [x] 3.3 补齐 spec 的其余发局场景：固定费用缺金额（含 0 与未填两种）被拒、
      非固定费用模式不要求金额、人数上限小于 2 被拒、校验失败不创建活动；
      验证：对应的单测用例全部存在且通过

## 4. 后端 —— 状态惰性判定与列表过滤

- [x] 4.1 新增状态判定函数：按「库里是 CANCELLED/OFFLINE → 原样；否则 `now >= endsAt` → completed；
      否则 `now >= scheduledAt` → ongoing；否则用库里那个值」算出对外状态，
      接入 `toActivity()` 这一个映射边界；
      **注意：`ONGOING` / `COMPLETED` 不落库** —— 不写进 `activities.status`、
      不加定时任务刷新（主规格 P5 的 Scenario 明写「状态判定不依赖定时任务」）；
      验证：单测覆盖「已取消的活动在开始时间之后仍显示已取消」
      「到达开始时刻判为进行中」「到达结束时刻判为已结束」三条，
      并断言 `activities.status` 里始终没有 `ONGOING` / `COMPLETED`
- [x] 4.2 `activity.repository.ts`：创建活动时写入 `ends_at`；`findMany` 增加 `endsAt > now` 过滤；
      验证：单测断言列表不返回已结束的活动，且返回的活动 `endsAt` 与
      `scheduledAt + durationMinutes` 一致
- [x] 4.3 确认 **AI 找局链路不受影响**：`discovery/retrieval/retrieval.service.ts` 的 `isVisible()`
      口径保持原样；验证：`pnpm --filter @citybuddy/api test` 里 discovery 相关用例全绿

## 5. 后端 —— 取消规则

- [x] 5.1 `cancel()`：非发起人 → 403 `ACTIVITY_NOT_HOST`；已取消 → 409 `ACTIVITY_CANCELLED`；
      已下架 → 409 `ACTIVITY_OFFLINE`；**到达开始时间后 → 422 `ACTIVITY_ALREADY_STARTED`**；
      **现状是 `BadRequestException`（400），与错误码表（409 / 422）对不上**；
      验证：单测覆盖四个分支，**逐个断言 HTTP 状态码**（403 / 409 / 409 / 422），
      并断言拒绝时活动状态与已有报名不变
- [x] 5.2 取消原因真正落库：`repository.cancel(id, reason)` 把 `CancelActivityDto.reason` 传下去
      （**现状是 service 调 `this.repository.cancel(id)`，把 reason 丢了**，
      `activity.repository.ts` 的 `cancel(id, reason?)` 形参根本没人传）；
      验证：单测断言取消后 `cancelReason` 等于提交的原因；未填原因时该字段为 `null`
- [x] 5.3 时间边界与状态判定口径一致：`now === scheduledAt` 在两处都算「已开始」；
      验证：单测用同一个时间点分别断言「状态是进行中」与「取消被拒」

## 6. 后端 —— 封面图直传

- [x] 6.1 新增 `apps/api/src/common/constants/cover-content-types.ts`：
      `import type` + 本地 `as const satisfies` + `Exclude` 穷尽性断言
      （照抄 `common/constants/preference-tags.ts` 的样板），体积上限同理；
      验证：`pnpm --filter @citybuddy/api typecheck` 通过；
      并在 shared 增删一个 `CoverContentType` 时验证**编译不过**
- [x] 6.2 新增 `apps/api/src/modules/storage/`：`StorageService` 负责
      ①惰性创建 `S3Client`（用到才 new，不影响 API 启动）②桶不存在时创建
      （忽略「已属于你」错误）③生成服务端对象 key（`activities/{yyyy}/{mm}/{uuid}.{ext}`）
      ④签发**带 `Content-Type` 约束**的预签名 PUT URL ⑤按 `S3_PUBLIC_BASE_URL` 派生 `coverUrl`；
      验证：单测（mock 掉 SDK）断言「返回的 `coverKey` 匹配约定格式」
      「`coverUrl` 由 `S3_PUBLIC_BASE_URL` + 桶 + key 拼出」「TTL 取自配置」
- [x] 6.3 新增端点 `POST /activities/cover-upload-url`：接收 `fileName` / `contentType` / `size`，
      **校验类型与体积超限即拒绝**（返回 422 `VALIDATION_ERROR` 并说明上限），
      对象存储不可用时返回 503 `STORAGE_SERVICE_UNAVAILABLE`；
      验证：单测覆盖「类型超限被拒」「体积超限被拒」「正常签发」「对象存储不可用」
- [x] 6.4 发局接口接受 `coverKey`：校验其**匹配对象 key 格式**（非法则 422 并拒绝创建活动），
      落库 `cover_key` 并同步写入派生的 `cover_url`；
      验证：单测断言「合法 key 发布成功且能读回封面图地址」「非法 key 被拒且不创建活动」
- [x] 6.5 确认**文件不经过业务后端**：新增端点只返回地址，不接收文件流；
      验证：检查 API 路由里没有接收 multipart 文件的端点（代码走查 + 单测断言请求体只含三个字段）

## 7. 契约生成与漂移防线

- [x] 7.1 跑 `pnpm codegen` 生成 `packages/api-client`；
      验证：**连跑两次 diff 为空**（无漂移），生成的类型里有新的上传请求/响应类型，
      `CreateActivity` 类型里是 `coverKey` 而不是 `coverUrl`
- [x] 7.2 `apps/api/test/dto-drift.spec.ts` 纳入新增的响应 DTO；
      验证：`pnpm --filter @citybuddy/api test` 通过，
      DTO 少声明或多声明字段时该测试会失败（临时改一处验证它真的会红）

## 8. 集成验证

- [x] 8.1 `pnpm typecheck`、`pnpm lint`、`pnpm --filter @citybuddy/api test` 全绿；
      验证：贴出真实输出（不许写「应该能过」）
- [x] 8.2 冒烟脚本 `apps/api/scripts/smoke-discovery.mjs` 补「**带坏令牌 → 401**」用例
      （roadmap 技术债⑫，触发条件就是 0005a 开工）：
      现有脚本只测了「**未携带令牌** → 401」（`smoke-discovery.mjs:190` 的第 10 条），
      守卫的 401 分支还有一条腿没走 ——
      新用例要带**两种坏令牌**打受保护端点（`GET /activities`）：
      ①**伪造签名**的令牌 ②**已过期**的令牌（如 `exp` 已过期的手工签发令牌），
      两条都断言返回 401 且响应体不含资源内容；
      验证：`pnpm --filter @citybuddy/api smoke` 全绿，
      且输出里能看到这两条新用例的 `check` 通过行
- [x] 8.3 冒烟脚本补封面图全链路（取上传地址 → 直传对象存储 → 带 `coverKey` 发局 →
      读回封面图地址）；
      验证：`pnpm --filter @citybuddy/api smoke` 全绿，且能在输出里看到封面图地址可访问
- [x] 8.4 按 `harness/conventions/pre-archive-qa.md` 做**归档前自测**：
      逐条核对 spec 的 Scenario 有没有对应断言，把真实结果写进报告；
      验证：报告里每个 Scenario 都有结论（通过 / 未覆盖 / 不适用），P0 当场修

## 9. 文档

- [x] 9.1 `docs/api/README.md`：接口清单加 `POST /api/v1/activities/cover-upload-url`，
      错误码表加 `ACTIVITY_NOT_HOST`（403）与 `STORAGE_SERVICE_UNAVAILABLE`（503），
      并修正 `ACTIVITY_CANCELLED` / `ACTIVITY_ALREADY_STARTED` 的状态码说明；
      验证：文档里的每个码都能在 `packages/shared/src/contracts/common.ts` 找到
- [x] 9.2 `docs/plan/roadmap.md`：缺口台账③「封面图上传」标为已做（接口部分），
      模块总表第 4 行补上本模块的完成情况；
      验证：文档里不再有「封面图上传：待做」的过期表述
- [x] 9.3 `docs/notes/pitfalls.md`：把本次踩到的坑**当场**记进去
      （如：service 层抛 `BadRequestException` 导致错误码与错误码表对不上；
      `repository.cancel(id, reason)` 的 reason 形参没人传导致取消原因被丢）；
      验证：新条目在文件顶部的「已推翻」标记之后，且写清了现象与修法
- [x] 9.4 `docs/api/README.md` 与 `infra/docker/README.md` 补一句对象存储的使用方式
      （本地 MinIO 控制台地址、桶名、公开地址前缀）；
      验证：按文档写出来的地址能真的取到一张封面图

## 本 change 不涉及的分组（说明，不是任务）

- **AI 服务（`apps/ai-service`）**：本 change 不碰 AI。文本合规检测（P2）与 AI 帮写（P3）归 `0005b`；
  AI 找局的候选可见性沿用 `0003` 已有的口径，不动。
- **前端（`apps/app` / `apps/admin`）**：C 端发局页与图片上传交互归 `0008c`，
  B 端归 `0007`。本 change 只提供接口与契约。
- **对象存储部署形态**：生产桶 / CDN / 域名 / 备份归 `0009a`，本 change 只要求本地 MinIO 可用。

## Workflow follow-up

- 归档前跑 `openspec validate --all`，再用 `/opsx:archive 0005a-publish-and-status` 归档。
- 归档后更新 `docs/plan/roadmap.md` 的模块总表与周计划（W2）。
