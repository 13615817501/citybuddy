# Tasks

> 分组顺序按 `openspec/config.yaml` rules.tasks：**契约 → 数据库 → 后端 → AI → 前端 → 测试 → 文档**。
> 每完成一条立即勾选。
>
> ⚠️ **本轮无 AI 服务（`apps/ai-service`）改动** —— B 端 AI 帮写是**转调**已有的
> `ActivityService.copywriting()`，Prompt 与模型参数一个字都不动，所以第 4 组只有「确认不改」这一条。

## 1. 契约（`packages/shared`）

- [x] 1.1 在 `packages/shared/src/contracts/activity.ts` 加 `OfficialHostSchema`（`id` uuid / `nickname` / `avatarUrl` nullable / `creditScore` 0–100）+ `OfficialHostListSchema`；**验证方式**：`pnpm --filter @citybuddy/shared test` 通过，`z.infer` 类型可被引用
  > ⚠️ **不放设计稿身份卡的那句副文案**（「综合类 / 破冰组队」等）—— 契约里没有它，加了就是为一个装饰性字段开一个新事实源。见 proposal「设计稿 B04 的冲突处置」
- [x] 1.2 加 `AdminCreateActivitySchema` = `CreateActivitySchema` 的全部字段 **+ `hostId`（uuid，必填）+ `status`（`z.enum(["draft","open"])`，默认 `"open"`）**；**验证方式**：单测断言 `.extend()` 后原字段的校验规则一条没丢（尤其 `hostContactPhone` 仍可空、`title` 仍 1–60）
  > ⚠️ **刻意不含 `isOfficial`** —— 这个端点只发官方局，标记由服务端强制。接受客户端传 `isOfficial` 等于开了一个「运营可以发一条非官方局」的口子，而这个端点的权限模型是按「官方」设计的
- [x] 1.3 加 `OfficialActivityStatsSchema`（`ongoingOfficial` int ≥0 / `todayNewOfficial` int ≥0）；**只这两项**；**验证方式**：schema 单测 + 类型可引用 > ✅ `packages/shared/test/official-activity.spec.ts` 25 条断言全绿（shared 全量 97 passed），typecheck 干净。其中一条专门断言**契约形状里没有**满员耗时/带动新用户/健康度那几项 —— 契约里不存在的字段，前端就没有「必须编一个数字」的压力
  > ⚠️ **同日验收返工（2026-12-07 晚）**：B04 验收把右栏三格与环形图框出来要求对齐稿的版式。折中方案 = **版式照稿、数字换真的**：契约加 `draftOfficial`（草稿计数）与 `fullOfficial`（进行中里已满员的计数）两项**算得出来**的量，白名单断言同步改成四项；稿上那三个算不出来的字段名（满员耗时/带动新用户/健康度）**仍然不在契约里**，红线没松
  > ⚠️ 设计稿右栏那三项（满员耗时 / 带动新用户 / 健康度 88%）**不进契约** —— 库里算不出来，进契约就是给前端一个必须编数字的字段
- [x] 1.4 在 `apps/api/test/dto-drift.spec.ts` 补**双写防漂移**断言（`packages/shared` 的 Zod ↔ NestJS 的 DTO 字段集合相等），沿用 0007 对 `AdminLoginRequestSchema` / `AdminLoginResponseSchema` 的同一手法；**验证方式**：先写断言、DTO 还没建 → **如期变红**；DTO 建完转绿
- [x] 1.5 跑 `pnpm codegen` 把新端点与响应同步进 `packages/api-client/src/generated/`；**验证方式**：`git diff packages/api-client` 里出现新端点，且 `git diff --exit-code openapi.json packages/api-client/src/generated` 输出为空
  > ⚠️ **必须排在 3.3–3.9 之后** —— OpenAPI 是从 NestJS 应用生成的，端点不存在时跑 codegen 拿不到它（0007 1.2 同一条注记）
  > ⚠️ **禁止手改 `packages/api-client/src/generated/**`**
- [x] 1.6 **人数下限收紧到平台成局门槛（3 人）**：`activity.ts` 导出 `MinActivityCapacity = 3`，`CreateActivitySchema` 与 `CopywritingRequestSchema` 的 `capacity` 由 `min(2)` 改 `min(3)`；**验证方式**：shared / api 单测断言 `capacity = 2` 被拒（422 `VALIDATION_ERROR` 且 details 指明 `capacity`）、`= 3` 放行，B 端 `AdminCreateActivityDto` 同一条断言 > ✅ shared 98 passed、api 578 passed、codegen 后 `openapi.json` 三处 `minimum: 2 → 3`
  > ⚠️ **这是 2026-12-08 用户定的漏洞**：门槛 3 人原本**只是看板「成局率 (≥3人)」的统计口径**（`admin.service.ts` 的 `enrolledCount >= 3`），契约下限却还是 2 —— 于是 B/C 端都能发出一个**在数学上永远成不了局**的活动。收紧后写侧一处改、两端生效（`AdminCreateActivitySchema` 继承 `CreateActivitySchema`）
  > ⚠️ **读模型刻意保持 `min(2)`**（`ActivitySchema` / `EnrollmentQuotaSchema`）：库里有门槛生效前写入的存量行（冒烟夹具「冒烟只剩一个名额的局」capacity=2）。读侧收紧等于宣称「库里没有这种数据」——契约与事实不符，解析存量行就会炸。下限由写侧强制，两处都留了注释说明
  > ⚠️ **api 侧不能运行时 import shared 的值**（踩到了）：`activity.dto.ts` 一开始直接 `import { MinActivityCapacity } from "@citybuddy/shared"`，`pnpm codegen` 立刻 `ERR_MODULE_NOT_FOUND` —— shared 是**只发 `.ts` 源码**的包（`main: ./src/index.ts`），api 是 CommonJS，`nest build` 产物 require 不到。改法沿用 `common/constants/cover-content-types.ts` 的样板：新增 `common/constants/activity-capacity.ts`，`import type` + `export const MIN_ACTIVITY_CAPACITY: typeof MinActivityCapacity = 3`（**编译期绑定**：shared 改门槛而这里没跟上就编译不过），单测再断言两者相等兜一道
  > ✅ 同步收紧的四处：C 端发局页（`apps/app/src/pages/create/index.vue`：`canSubmit` 与 stepper 下限，减号到门槛置灰 + 卡片标注「满 3 人即成局」）· ai-service 的 `CopywritingRequest.capacity`（`ge=2 → ge=3`，Python 拿不到 TS 常量，注释里写明两处一起改）· 冒烟夹具 `smoke-discovery.mjs` 17.5（capacity 2→3、enrolledCount 1→2，「只剩一个名额」改成 3−2 来造，并发语义不变，断言随之改 3）· B 端 stepper（见 5.4 注记）
  > ✅ 测试：`activity.service.spec.ts` 用**契约常量**而不是字面量写断言（`MinActivityCapacity - 1` → 422），DTO 下限若与契约漂移这条就红；`official-activity.spec.ts` 一条断言同时钉住 B/C 两个 schema + `expect(MinActivityCapacity).toBe(3)`（改门槛必须是有意识的产品决定）；e2e `b04-official-publish.spec.ts` 加一条「减号减不到 3 以下 + 手动输 2 失焦重置并给红字」
  > ⚠️ 规格侧：`activity-publishing` delta 用 **MODIFIED** 重述「校验发局必填信息」（9 个场景一个不丢），场景「取值超出允许范围」**保留原名**只改内容 —— OpenSpec 里换名必须走 REMOVED + ADDED；`b-end-admin-console` delta 的「官方种子活动发布页」补一句下限要求 + 一个场景。`pnpm spec:validate` 与 `npx openspec validate --strict` 双绿

## 2. 数据库（Prisma 迁移 + seed）

- [x] 2.1 `apps/api/prisma/schema.prisma` 的 `model User` 加 `isOfficialHost Boolean @default(false) @map("is_official_host")`，**带注释**写清「谁是官方发布身份 —— B 端发官方局时只能选这批账号；C 端用户恒为 false」；**验证方式**：`pnpm --filter @citybuddy/api prisma:generate` 通过
- [x] 2.2 **生成 Prisma 迁移**：`pnpm --filter @citybuddy/api prisma:migrate`，迁移名含 `0007c_official_host_flag`；**验证方式**：`apps/api/prisma/migrations/` 下新增目录，SQL 是 `ALTER TABLE "users" ADD COLUMN "is_official_host" BOOLEAN NOT NULL DEFAULT false`，**没有手写 SQL、没有改任何已合并的迁移文件** > ✅ 迁移 `20261207103713_0007c_official_host_flag`，SQL 与预期逐字一致 > ⚠️ **命令写错了**：`pnpm --filter @citybuddy/api prisma:migrate` **不存在**（apps/api 的 package.json 里没有这个 script），真实命令是根目录的 `pnpm db:migrate --name <名字>`。`CLAUDE.md` 与 `AGENTS.md` 都写着前者 → 归 7.6 一起修 > ⚠️ **Windows 坑**：`migrate dev` 末尾的 `prisma generate` 报 `EPERM: ... rename query_engine-windows.dll.node` —— 3000/3001 两个 dev server 正占着那个 DLL。但**类型已经生成成功**（`.prisma/client/index.d.ts` 里 `isOfficialHost` 出现 78 处），失败的只是「用同一版本的引擎覆盖自己」，不影响使用。归 7.4 记 pitfalls
  > ⚠️ 新列带默认值 → **非破坏性**，存量行全 `false`，无回填脚本
- [x] 2.3 seed 建 3 个官方宿主（`openid: seed_official_club / seed_official_sports / seed_official_tasting`，昵称对齐设计稿：「CityBuddy 官方搭子俱乐部」「官方周末运动分会」「官方探店体验社」，`roles: ["member","host"]`，`isOfficialHost: true`，`creditScore` 高于普通 seed 用户，`city: 上海`）；**验证方式**：`pnpm db:seed` 后查库三行都在且 `is_official_host = true`
  > ⚠️ **upsert 的 `update` 分支也要写 `isOfficialHost` / `roles`** —— 0007 2.6 在这上面栽过：`update: {}` 对已经建好的库完全不生效
- [x] 2.4 把 seed 里那条官方种子局（`00000000-0000-4000-8000-000000000001`）的 `hostId` 从「羽毛球搭子阿强」改挂到**官方周末运动分会**；**验证方式**：seed 后查库该活动 host 的 `is_official_host = true`；C 端广场横幅仍指向它（e2e `c03-plaza-detail` 走 mock，不受影响） > ✅ 查库确认：`周六滨江羽毛球新手局 → host 官方周末运动分会` > ⚠️ **原计划写「改挂俱乐部」，实际挂了运动分会** —— 这条活动是羽毛球局，运动分会的定位就是「羽球/飞盘/滨江跑」，语义对得上；设计稿 B04 的示例局同样是羽毛球。做法是给 `SeedActivity` 加 `officialIdentity?: "club" \| "sports" \| "tasting"`（省略时默认 club），在循环里 `a.isOfficial ? officialHostIdOf(a) : host.id`，**没有在循环外硬改一条**
  > ⚠️ seed 里活动是**统一挂 `host.id`** 的（`hostId: host.id` 写在循环里）→ 需要让 `ACTIVITIES` 条目支持指定宿主，别在循环外硬改一条
- [x] 2.5 加一条 **seed 守卫**（真的会抛，不是注释）：库里每条 `isOfficial = true` 的活动，其 host 的 `isOfficialHost` 必须为 `true`，否则打印违规活动 id 并抛错；**验证方式**：自测三环 —— 现状通过 → 手动把某条官方局的 host 改成阿强 → 守卫报红 → 改回通过 > ✅ **三环实测过**：① 现状 `pnpm db:seed` 通过（库里唯一的官方局 host = 官方周末运动分会）；② 用 SQL 插一条 host 挂阿强的假官方局 → seed 抛错，消息精确到活动名 + 宿主昵称 + 活动 id；③ 删掉该行 → 恢复通过 > ⚠️ **注入方式要注意**：不能直接改 seed 管理的那条活动的 host —— seed 的 upsert 会先把它改回官方身份，守卫就永远看不到坏状态。要插一条 **seed 不管的**（随机 id）官方活动才测得到。这也说明守卫真正防的是「以后有人绕过 seed 写入官方局」，不是防 seed 自己 > ✅ 查库确认：3 个官方身份 `is_official_host=t`、`credit_score=96`、`roles={member,host}`、**无手机号、无 account**（短信登录撞不到、B 端也登不进）
  > 与 seed 现有的「已结束守卫」（`daysFromSaturday: 0` 那批当天过期）同一手法。**规则要落成机械守卫，不只写进文档**

## 3. 后端（`apps/api`）

- [x] 3.1 `ActivityService.create()` 加**可选**第三参 `options?: { coverOwnerId?: string; isOfficial?: boolean; status?: "draft" | "open" }`，默认值 = 现有行为（`coverOwnerId ?? hostId`、`isOfficial: false`、`status: "open"`）；封面归属校验改用 `coverOwnerId`；**验证方式**：`apps/api/test/activity.service.spec.ts` **一行不改、原样全绿**（这是「默认行为没变」的证明）
  > ⚠️ **「一行不改」这个预期是错的，实测挂了 2 条** —— 那两条用 `toHaveBeenCalledWith(a, b, c, d)` 断言了 `repository.create` 的**参数个数**，加第 5 个参数后必然不匹配。已把第 5 个参数补进断言并写成 `{ isOfficial: false, status: "OPEN" }`，**反而把「C 端默认行为没变」钉得更死**（以前只是没传，现在是显式断言默认值）。教训：`toHaveBeenCalledWith` 是全等匹配，加可选参数也会破它
  > ✅ 补完后 `activity.service.spec.ts` 68 → 76 条全绿（新增 8 条 0007c 用例），全量 575 passed
- [x] 3.2 `ActivityRepository.create()` 接受并写入 `isOfficial` / `status`；`endsAt` 仍按 `scheduledAt + durationMinutes` 算；**验证方式**：仓库单测断言 `status="draft"` 时行落库且 `endsAt` 不为空
  > ⚠️ 草稿也是**完整活动行**，`enrolledCount` 为 0、`endsAt` 照算 —— 别留 null，否则上线时要补一堆字段
  > ✅ 实现为**第 5 个可选参数** `flags: { isOfficial?, status? }`（排在密文手机号之后），默认值 `{}` → C 端调用点不变
- [x] 3.3 `POST /admin/activities`：先查 `hostId` 对应用户的 `isOfficialHost`，为 `false` 或查无此人 → 422 `VALIDATION_ERROR`「发布身份不是官方账号」；通过则调 `create(hostId, dto, { coverOwnerId: 当前运营账号 id, isOfficial: true, status: dto.status })`；**验证方式**：单测覆盖「官方宿主发布成功且 `isOfficial=true`」「非官方宿主 422 且活动不落库」「member/host 角色调用 403 `ROLE_REQUIRED`」
  > ⚠️ **`hostId` 是运营在表单里选的，不是 `@CurrentUser()`** —— 别顺手写成「运营自己当 host」，那样 C 端展示的就是运营账号的昵称与信用分
  > ⚠️ **错误码从计划里的 `VALIDATION_ERROR` 改成了专用的 `HOST_NOT_OFFICIAL`**（422）：前端能据此给准确话术「发布身份不是官方账号」，而不是泛泛的「参数不合法」。**刻意不用 `ROLE_REQUIRED`** —— 那是「你这个账号没权限」（403，调用者本人的问题），这条是「你有权发布，但你填的身份不合法」（422，请求体的问题）
  > ⚠️ **封禁的官方身份也拒**（`status === "BANNED"` → 同一个码）：封禁是运营自己的操作，封了就不该还能用它发包
  > ✅ 「member/host 角色调用 403」这一项在单测里断言的是**类级 `@Roles` 元数据仍在**（`Reflect.getMetadata(ROLES_KEY, AdminController)` = `["operator","admin"]`）—— 403 的**行为**由 `RolesGuard` 承担，0007 的 `admin-auth.spec.ts` 已经测过；新端点没有自己的装饰器，装饰器在行为就在
- [x] 3.4 `GET /admin/official-hosts`：返回 `isOfficialHost = true` 且未封禁的用户（`id` / `nickname` / `avatarUrl` / `creditScore`）；**验证方式**：单测断言普通用户不在结果里、被封禁的官方宿主也不在
- [x] 3.5 `POST /admin/activities/:id/publish`：`draft` → `open`；活动不存在 404；非 draft → 422 `ACTIVITY_NOT_DRAFT`；开始时间已过 → 422 `ACTIVITY_ALREADY_STARTED`（与发局校验同一口径）；**验证方式**：单测覆盖四条路径
- [x] 3.6 `POST /admin/activities/cover-upload-url`：转调 `createCoverUploadUrl(当前运营账号 id, dto)`；**验证方式**：单测断言 `cover_uploads` 记的是**运营账号**的 id；A 运营签发的 key 由 B 运营发布 → 422（归属护栏在 B 端一样生效，技术债 ⑰）
- [x] 3.7 `GET /admin/activities` 加 `isOfficial` 查询参数（`true` / `false` / 不传 = 全部），响应补 `enrolledCount` 与 `capacity`（招募进度要用）；**同时**把 `status.toUpperCase() as never` 换成**显式枚举映射**；**验证方式**：单测断言过滤生效 + `as never` 在 `admin.service.ts` 里搜不到
  > ⚠️ 0007 3.4 已经修过敏感词那处 `as never`（库内枚举大写、契约小写），**这是漏网的同一问题**
  > ✅ 抽成 `toDbActivityStatus()`：大小写都收（B 端传大写 `OPEN`、契约是小写 `open`），**非法值 422 并把可选值列出来**，不再静默变成一个匹配不到任何行的查询
  > ⚠️ **顺手发现但本轮没改**：`admin.service.ts` 的 `listReports()` 里还有**同一处** `status.toUpperCase() as never`。按 `openspec/config.yaml` 的 apply 指引「顺手发现的小问题单独列出询问，不混入本次改动」→ 已单独列给用户，不在本轮 commit 里
- [x] 3.8 官方局指标：新增 `GET /admin/official-activities/stats` 返回 `ongoingOfficial`（`isOfficial && status IN (OPEN, FULL) && endsAt > now`）与 `todayNewOfficial`（`isOfficial && createdAt >= 东八区今日零点`）；**验证方式**：单测断言两项计数正确、当日无数据时返回 0 而不是 null
  > ⚠️ 同日验收返工：同端点补返回 `draftOfficial`（`isOfficial && status = DRAFT`）与 `fullOfficial`（进行中的口径再叠 `status = FULL`）；「进行中」的 where 抽成 `ongoingWhere` 复用，第 4 个计数与第 1 个**同一口径**不会漂。单测补第 3、4 次 `count` 调用的 where 断言
  > ⚠️ **日界复用 0007 的 `startOfToday()`**，不要重写一份 —— 0007 4.2 在这上面栽过（`Date.UTC(y,m,d)` 是 UTC 零点，还得减 8 小时偏移才是东八区零点）
- [x] 3.9 `AdminModule` 的 `imports` 加 `ActivityModule`（它已 `exports: [ActivityService, ActivityRepository, EmbeddingService]`）；**验证方式**：`pnpm --filter @citybuddy/api build` 通过，无循环依赖报错
- [x] 3.10 新端点的 DTO 全部补齐 Swagger 注解（每个字段 `@ApiProperty({ description: '中文说明' })`）；**验证方式**：起后端开 `http://localhost:3000/api/docs`，6 个新端点的请求/响应字段都有中文说明
  > roadmap「每个模块的固定收尾项」第 1 条：没有 description 的字段，Swagger 里只有类型名
  > ⚠️ **附带改动**：`AdminCreateActivityDto` 是 `extends CreateActivityDto`，继承来的 **11 个字段本来就没有 description**（title / description / category / tags / city / district / address / latitude / longitude / durationMinutes / capacity / feeMode）—— 改动前就缺，只是 B 端这个新端点第一次把它们暴露出来。已在 `CreateActivityDto` 上补齐（**只加 `@ApiProperty` 的 description / example，校验规则一个字没动**），顺带让 C 端发局接口的 Swagger 也完整了。
  > ✅ 脚本核对 `openapi.json`：`AdminCreateActivityDto` 21 字段 / `CreateActivityDto` 19 / `OfficialHostDto` 4 / `OfficialActivityStatsDto` 2，**缺说明数全为 0**

## 4. AI（`apps/ai-service`）

- [x] 4.1 **确认本轮不改 AI 服务**：B 端帮写走 `POST /admin/activities/copywriting` → 转调 `ActivityService.copywriting()` → 现有 `AiServiceClient`，**Prompt 文件与模型参数一个字不动**；**验证方式**：`git diff --exit-code apps/ai-service` 输出为空
  > 若实现中发现官方局文案需要不同语气 → **另开 change**，不在本轮内联改 Prompt（Prompt 一律走 `apps/ai-service/app/prompts/*.md` 并递增 `version:`）

## 5. 前端（`apps/admin`，B04 页面）

- [x] 5.1 `src/lib/paths.ts` 加 6 条路径常量（`officialHosts` / `adminActivities`（发布）/ `activityPublish` / `activityCoverUploadUrl` / `activityCopywriting` / `officialActivityStats`）；**验证方式**：`grep -rn '"/admin/' src/app src/components` 无裸路径（paths.ts 是唯一事实源）
  > ✅ 落了 7 条（多一条 `geoDistricts`，B 端区划下拉也走后端字典不硬编码）；`grep -rn '"/admin/' apps/admin/src/app apps/admin/src/components` 只剩 `actions.ts` 里的 `revalidatePath("/...")`（那是 Next 的路由缓存路径，不是后端路径）
- [x] 5.2 `src/components/admin-sidebar.tsx` 加导航项「官方种子活动发布」（`href: /official-activities`，`icon: add_circle`，位置对齐设计稿：活动审核与风控之后、用户管理之前）；**并删掉**文件顶部那段「导航里没有『官方种子活动发布』…等对应 change 落地时再加」的注释；**验证方式**：登录后侧边栏出现该项且点击可达，选中态正确
  > ⚠️ 「AI 意图检索调试台」仍归 `0010a`，**不要顺手加上** —— 那还是死导航项
  > ✅ 旧注释改写成「调试台仍归 0010a，不在此加」，避免下一个人以为漏了；截图确认选中态为实色 `bg-primary-container`
- [x] 5.3 新建 `src/app/(console)/official-activities/page.tsx`（Server Component）：左 7 / 右 5 两栏（设计稿 `lg:col-span-7` / `lg:col-span-5`），**页面级自然滚动**（body 唯一滚动条，规范 §2.1）；顶部运营横幅；**验证方式**：`pnpm --filter @citybuddy/admin lint` 通过（`scripts/check-b-end-layout.mjs` 不报红）+ 1080p 与 1366×768 肉眼验收
  > ⚠️ 浮层一律 **≥ `z-50`**（规范 §3）；顶栏 `z-30` / 侧边栏 `z-40` **不动**
  > ✅ 布局守卫脚本绿；playwright 截图（1440×900 全页）逐块对过设计稿（横幅渐变 + 图标盒、左卡 `rounded-lg` + 标题色条、右栏两卡）
- [x] 5.4 左侧发布表单（对齐设计稿 1–5、7 区块，**按 proposal 的冲突处置表删减**）：官方身份三选一（数据来自 `GET /admin/official-hosts`）、活动主题、活动分类、活动日期与时段、城市 + 区 + 详细地址、招募总人数、费用分摊形式（`feeMode` + `feeCents`）、封面海报上传（直传，走 5.1 的路径）、集合特征、场地设施说明、装备清单、团长联系方式（选填）；**验证方式**：逐项与 `AdminCreateActivitySchema` 对齐，**表单里没有契约之外的字段**
  > ⚠️ **官方身份「有几个画几个」** —— 数据源返回 2 个就画 2 张卡，不补假卡凑 3 张
  > ⚠️ 界面与文案**不出现「暗号」字样**（已整套删除），对应输入位叫「集合特征」
  > ⚠️ 不画：高德地图选点 / 成局最低门槛 / 置顶与 1.5x 加权开关 / CSV 导入 / AI 智能裁切 / 微信内容安全徽标 / +200 履约分
  > ✅ `buildPayload()` 的键逐个对过 `AdminCreateActivitySchema`（多出来的只有 `hostId` / `status`，正是该 schema 比 C 端多的两项）；身份卡 `grid-cols-3` 实色选中态与稿一致，0 个身份时红色空态 + 禁用两个提交按钮
  > ⚠️ 验收第三轮（2026-12-07 晚）返工身份卡两处：① 主标题去掉 `truncate` 改 `whitespace-normal break-words` 允许换行 —— 截断成「官方搭子…」会让运营选错身份；② 副行三人同显「信用分 96」没有区分度 → 契约补 `publishedOfficialCount`（该身份**曾上线**的官方局数，草稿不计；service 用一条带过滤的 `_count` 带出，不额外查询），副行画「已发 N 局官方局 / 尚未发过官方局」，信用分退成右上角 ⭐ 小角标，整卡再加 `title` tooltip（昵称 + 信用分 + 已发局数）= 用户给的方案 A+B+C 轻量组合。proposal 冲突处置表对应行同步改写
  > ⚠️ 验收第四轮（同日，纯样式）：① 父 Grid 加 `items-stretch`、卡片 `h-full flex flex-col justify-between` → 三卡底边绝对对齐、状态行贴底；② ⭐ 信用分从右上角挪进底部状态行右侧（标题区彻底干净，换行不再撞角标）；③ 主标题 `line-clamp-2 leading-snug` 防溢出；④ 选中态（深紫底）的状态行与信用分改 `group-has-[:checked]:text-white/70|80`，对比度不再发糊
  > ⚠️ 验收第五、六轮（同日，纯样式，只跑 lint + typecheck）：五轮 = 主题独享一行→又按六轮改回与分类同行 2/3+1/3、长文本三字段 `col-span-full`、大盘三格底边平齐、满员率环放大 + 口径长段落收进 `help` 图标 tooltip、监控卡时间格式化到分；六轮 = 输入框统一白底 + `border-slate-200` + 聚焦 indigo 环（运营反馈浅紫底像禁用态）、水平内边距 `px-3` / 带图标 `pl-10`、Label 行 `px-1` 与输入框边缘对齐、时段改**两个原生 time 控件**（结束早于开始 → 字段级错误）、城市/区 `grid-cols-2` 各 50%、「暂存为草稿」浅色按钮加 `border-slate-300` 白底
  > ⚠️ 验收第十四轮（2026-12-08，布局 + 交互，与 1.6 的人数下限同一批）：① 活动主题**重新独占一整行**（`md:col-span-full`）—— 六轮改回的 2/3+1/3 在真实长标题下仍会截断，本轮推翻；② 活动分类与招募规模上限同行各 50%（`md:grid-cols-2`），费用格因此单独成行；③ **删掉**「成局最低门槛」只读格（连同它的 Label）—— 平台口径改成「招募规模上限」Label 右侧的 `?` 悬浮气泡（纯 Tailwind：`group/tip` + `group-hover/tip` / `group-focus-within/tip`，不引第三方 UI 库；连字图标内层 `aria-hidden`、外层 `role="img"` + `aria-label`，另给读屏一份 `sr-only` 同文案）；④ 人数格从「只读数字 + 加减号」升级成**可直接输入**的 `type="number"`（`min` 就是契约门槛）：减号到门槛禁用置灰，手动输入**失焦才收敛**（低于门槛就地重置为 3 + 红字「招募人数不能低于平台成局门槛（3人）」）—— 输入过程中不 clamp，否则「12」这种两位数打不出来；⑤ 人数盒改白底 + `border-slate-200` + 聚焦 indigo 环，与同一行的分类下拉对齐（六轮那条输入框口径）
  > ⚠️ 验收第十五轮（同日，纯 UI/交互）：CustomSelect 按 AntD / Element Plus 质感重做 —— 触发器 shadow-sm + hover 描边加深 + 聚焦/展开同配方；chevron 换手写内联 SVG、展开平滑转 180°（200ms）；面板 `shadow-lg shadow-slate-200/50` + `border-slate-100` + `p-1` + `max-h-60` + `overscroll-contain`（滚穿外层页面的防护）+ 入场动画（tailwind config **extend** 的 `animate-select-in`，不装 tailwindcss-animate）；选项 `rounded-md` + hover 浅灰 + 选中 `bg-indigo-50 text-indigo-600 font-medium` + 右侧手写对勾 SVG；分类选项去 emoji（跨平台宽度不可控）；主题 placeholder 精简为「【官方种子局】周六滨江日落羽毛球·初中级包场畅打」，e2e 两处 getByPlaceholder 同步换串；分类/城市补空值 placeholder
  > ⚠️ 验收第十六轮（同日，纯 UI）：**聚焦态全站统一**。抽 `components/ui/control-styles.ts` 作唯一事实源（基础 `border-slate-200` + `h-11` + `shadow-sm`；hover 深一档；聚焦 `border-indigo-500` + `ring-2 ring-indigo-500/20` + `outline-none`；容器型用 focus-within 版；下拉展开态用无伪类的同一配方）。发布表单的输入框/textarea/人数盒/费用盒、CustomSelect 触发器、敏感词新增弹窗输入、确认弹窗输入全部改引它 —— 此前同一个「聚焦」在仓库里有四套写法（不透明 `ring-indigo-500`、`ring-primary/20`、裸 `#3525cd`、完全无 ring），肉眼就是蓝紫割裂。**两个异型控件只统一光环、不套整层**：顶栏搜索（灰底胶囊 `h-9`，工具条密度不是表单字段）与登录页（稿 B01 的灰底 `rounded-xl` 语言），理由写在 control-styles 的文件注释里
  > ⚠️ 验收第十七轮（同日）：① **原生 date/time 控件整套换掉** —— Windows 系统面板（深蓝高亮 + 黑边）CSS 定制不到。新增 `CustomDatePicker`（无头库 react-day-picker v10 + date-fns zhCN，样式全自给：面板大圆角 + shadow-xl + 细描边 + 入场动画；选中日实心 `bg-indigo-600` 白字；今天实心浅紫方底；min 之前禁用；月份箭头换 Material chevron）与 `CustomTimePicker`（Popover 内**复用 CustomSelect** 选时/分，分钟步长 5、不在格子上的当前值临时补格）；触发器外壳与普通输入框同配方 + 日历/时钟图标，是**文本输入**（可直接敲、失焦收敛），点击只弹自己的 Popover；**传值契约不变**（`YYYY-MM-DD` / `HH:mm`）；e2e 的日期定位从 `input[type="date"]` 换 `getByLabel("活动日期")`。② 侧边栏选中态去胶囊化：`rounded-md`（6px，AntD 弧度；字面 rounded-lg/xl 在本项目是 2rem/3rem 会更圆）、导航 `px-3` 留边、hover 改 `bg-slate-100` 同圆角同高、品牌区与资料卡左缘对齐
  > ⚠️ 验收第十八轮（同日，精修 + 一个真 bug）：面板阴影 `shadow-xl shadow-slate-200/50`、日格方圆 `rounded-md`、今天标记改实心浅紫（细描边圈被否）、箭头 hover 浅灰底、日期 placeholder「请选择日期」、时间下拉占位 `00`。**真 bug**：触发器是 input，点日格/下拉的 mousedown 先触发 blur，onBlur 无条件关面板会让面板在 click 落地前卸载 → 永远选不中；修法 = blur 时看 `relatedTarget` 是否落在本组件内。⚠️ 面板圆角**保留** `rounded-lg`（本项目 = 2rem，即用户看到的「大圆角」；字面 rounded-xl 是 3rem 更大一号）—— 与用户文字里的类名不同，是按「保留现状的大圆角」的意图落的
  > ⚠️ 验收第十九轮（同日）：① 时间 Popover 收拢 —— 面板 `w-56` + 时/分之间灰冒号对齐触发器中线；**CustomSelect 面板加 `min-w-[7rem]` + 选项 `whitespace-nowrap`**（窄触发器下选项被截成「0…」的根因是面板 `w-full` 跟了 70px 宽的触发器）；空值占位一律「请选择」（`00` 会误导成半夜，用户两轮口径以本轮为准）；外层时间触发器 placeholder 也从 `HH:mm` 改「请选择」。② **全站原生 `<select>` 清零**：费用模式改嵌 CustomSelect 的新 `embedded` 变体（外壳给描边与光环，不框里套框；`className="h-full"` 与外壳同高），竖分隔改 `border-l border-slate-300`；切到「免费」时金额框**禁用并清空**（留着旧数字会让人以为还生效）；敏感词弹窗的分类下拉同轮替换；`globals.css` 里那段强制覆盖原生 option 配色的 CSS 随之删除（注释留了「别复活」的告警）。③ 截图核对：小时下拉 00–05 无截断、费用面板与活动分类同款（白底圆角大阴影 + 紫高亮 + 对勾）
  > ⚠️ 验收第二十轮（同日，时间选择器极简定稿）：触发器 = 同款外壳里的 **`[时 : 分]` 两段**（未选 = 浅灰单字，**不显示 `00`**、也不写「请选择」—— 单字最克制）；面板 = **两列数字滚轮**（左 00–23 右 00–59，`w-20` 列宽 + `max-h-48` 滚动 + `overscroll-contain`），删掉「小时/分钟」标签与中间那层 CustomSelect 触发器；点数字只填对应段、面板不关，点外面 / Escape 才关。时间**不再提供手敲**（日期保留手敲）→ e2e 改成 `pickTime()` 助手点两列（选项名 exact + 按 listbox 名区分重名数字）
  > ⚠️ **本轮 e2e 一度连红的根因不在代码**：3001 端口上是上个会话遗留的 orphan `next dev`，濒死时会吞掉 server action（按钮卡「保存中…」）或直接 ERR_CONNECTION_REFUSED；换干净实例后 3/3 绿。教训：e2e 出怪症状先确认 dev server 是不是孤儿进程
  > ⚠️ 验收第二十一轮（同日，**B 端表单校验规范**落地）：新增 `harness/conventions/b-end-form-validation.md`（文件名前缀跟同目录的 `b-end-layout.md` 对齐，内容逐字按用户给的规范写入）并在 `AGENTS.md` §2 + `harness/conventions/README.md` 索引里**引用它**（约定不被引用 = 不存在）；配 `scripts/check-b-end-form-validation.mjs` 机械守卫并挂进 admin 的 lint（禁「选填」/ 手机号正则只许一份 / 必填星号必须真渲染）。0007c 表单按规范重构：① 必填项 Label 前置红色星号（主题/规模/日期/时段/地点/费用形式/团长联系方式；分类与身份是**默认值预填**，不标星）；② 团长联系方式改必填、去掉「选填」、手机号正则 `/^1[3-9]\d{9}$/`；③ 校验器拆成**纯函数**（`titleErrorOf` / `scheduleErrorOf` / `addressErrorOf` / `capacityErrorOf` / `feeErrorOf` / `phoneErrorOf`），三种时机复用同一份判断 —— onSubmit 全扫、onBlur 查格式（手机号/金额/时间区间/日期不早于今天）、onChange **只清错不报错**；④ 提交拦截后 `scrollIntoView` + `focus` 到**第一个**报错字段（各控件 `id="field-<key>"`，顺序 `FIELD_ORDER`）；⑤ 金额限「正数 + 最多两位小数」。⚠️ **契约未动**：团长联系方式与详细地址在 `packages/shared` 里仍可空 —— 这是 **B 端表单口径**（C 端发局页仍允许不填），改契约会波及 C 端与 dto-drift 断言。e2e 补一条「空表单提交被拦 + 焦点落在第一个报错字段」并给两条既有用例补上地址/手机号
  > ⚠️ 验收第二十二～二十四轮（同日，时间选择器按 **AntD TimePicker** 重写，三轮都是用户看渲染截图后点的）：二十二轮 = 触发器从「两个可点分段」改成**一个完整输入框**（上一版图标绝对定位压住分段按钮、分段按钮自带 focus 环 → 框里画出一块紫色底色；面板里 `self-center` 的冒号悬在两列中间），面板改**左右两列 + 「时」「分」极简表头 + 等宽居中 + `max-h-[200px]` 滚动**，列间一条细分隔线（不再有悬空冒号），面板样式与 CustomSelect 逐项同款；二十三轮 = 触发器纯文字，两个框各写「时 : 分」太重复 → 改成**「开始时间」「结束时间」**两个占位，时钟图标移出输入框；二十四轮 = Label 旁的图标也去掉，图标**只放进区间最左那个框内**（`absolute left-3` + `pointer-events-none`，文字 `pl-9` 让开），右框纯文字。⚠️ 面板那版「时 / 分」表头与双列排版用户明确说「设计得很好，保持不变」——后续只动触发器
  > ⚠️ 验收第二十八～二十九轮（同日，**错误提示布局定稿**）：二十八轮先试「绝对定位 + 容器预留 `pb-5`」—— 红字浮在预留空白里，下方出现「断崖」式空档（用户截图指出）；二十九轮**推翻绝对定位**，改回**流式布局**：红字是控件下面的普通块级元素（`block mt-1` + `text-xs leading-tight`），**不预留高度**；多列 Grid 统一 `items-start`（某列被红字撑高时邻居内容纹丝不动）+ `gap-y-5`；复合组件（费用模式|金额）用 `ml-[184px]` 让红字指向金额框。规范 §4/§5 与守卫脚本同步改成流式口径（守卫现在**禁止** FieldError 里出现 absolute / min-h / pb，并要求含错误提示的文件有 `items-start`；读源码时**去注释**再判，免得注释里提到这些词被误判）。
  > ✅ **6.4 smoke 真链路补上 0007c 段**（本条是 0007c 的核心价值证明）：B 端运营登录 → 官方身份列表 → `POST /admin/activities` 发一条官方局 → 断言 `isOfficial=true`（服务端强制，调用方给不了）→ **C 端广场列表里能查到且带官方标记** → `POST /discovery` **能召回**它；⚠️ 冷启动排序**只在候选数少于阈值（5）时启用** —— 本轮候选 8 条，规则其实没触发，所以断言写成条件式（触发时必须排第一；没触发只记信息项，不拿「碰巧排第一」冒充「冷启动规则生效」）。
  > ⚠️ 验收第二十九～三十三轮（同日，**错误提示布局四轮反复后定稿**）：二十九轮改回流式、三十轮改「绝对定位 + `pb-6`」、三十一轮改「绝对定位 + `pb-5`」、三十二轮改「固定 20px 槽位」、三十三轮定稿为**绝对定位悬挂 + 父级 Grid 的 `gap-y-6` 承载**：红字 `absolute top-full left-0 mt-1`（高 16px + mt 4px = 20px，刚好落在 24px 的 gap 里），FormItem 自身**只留 `relative`**，不许再有 mb/pb/固定高度占位；多列 Grid 一律 `items-start`。⚠️ **定位锚点必须没有 padding** —— 绝对定位的包含块是最近的定位祖先，锚点带 padding 时 `top-full` 会算到 gap 之外，红字掉到下一个模块头上（这是三十轮「红字掉下来」的根因）。规范 §5 与守卫脚本同步改成这一版，守卫现在还会检查 FormItem **不许自带 mb/pb**。
  > ✅ **零抖动被客观量化**：临时脚本量了报错前后「官方品质封面海报」与费用框的坐标 —— 报错前后 **y 坐标完全一致**（898.875 / 1286.375），红字距输入框 **4px**（= mt-1），下方模块纹丝不动。
  > 🐛 **修了一个真 Bug**：日期与时段曾共用一个 `scheduledAt` 错误键，再靠**文案内容**去猜它该显示在哪一侧（`scheduleErrorSide`）—— 「此项为必填」两边都不匹配，全落到日期上：用户填了日期、没填时段，报错却出现在日期字段。现在**拆成 `date` / `timeSlot` 两个独立错误键**，各管各的；`FieldError` 加了 `data-field` 标记（可测），e2e 加了两条：场景 A（填日期不填时段 → 报错落在时段）与场景 B（填时段不填日期 → 报错落在日期）。smoke 全绿。
  > ⚠️ 验收第二十五～二十七轮（同日，**表单视觉与校验收尾**）：① 错误提示**绝对定位**（`absolute top-full`，父容器 `relative`）—— 之前红字排在 Label 行里，把输入框往下顶，左右两列直接错位；且 `min-h` 预留高度会在未报错时留一大片空白。规范 §4 第 3 条同步改写（不占流、不预留高度、文案要短）。② 报错态输入框**红边 + 红晕**（`border-rose-500` / `focus:ring-rose-500/20`），红字统一走新组件 `components/ui/FieldError`（`role=alert` + `text-rose-500` + `text-xs` 单行）。③ 文案精简：手机号 → 「请输入正确的手机号」，必填 → 「此项为必填」，金额 → 「请输入正确的金额」等。④ **只标必填不标非必填**（B 端黄金法则）：删掉「场地设施说明 / 装备清单」的「可省略」，「集合特征」的「可省略 · 线下相认的依据」改成 Label 旁的 `?` tooltip；规范 §1 补这条 + 守卫脚本把「可省略」也纳入禁词。⑤ **金额校验补齐**：`feeErrorOf` 之前只在「固定费用」模式下判 → AA 制均摊下输入「啊舒服撒发撒」不报错也不出红字（用户截图指出）；现在**填了就必须合法**（正数 + 最多两位小数），必填性仍按模式区分；切「免费」时清空金额并撤掉该条错误。⑥ 日程错误**分侧显示**（日期 / 时段各管各的），同一句红字不在两处各出现一次
- [x] 5.5 AI 帮写区块：按钮「一键生成文案」→ 调 `POST /admin/activities/copywriting` → 回填标题/描述/标签；`degraded === true` 时提示「生成失败，已保留你填写的内容」（**不是**把回显当生成结果）；第二个按钮文案是**「重新生成」**；**验证方式**：停掉 AI 服务后点按钮 → 表单内容不变 + 出现降级提示，不出现编造的文案
  > ⚠️ 不显示「GPT-4o + CityBuddy Tone」标签（项目不是 GPT-4o）
  > ⚠️ 生成中要 disable 按钮 + spinner，避免连点重复调用
  > ✅ 两条都落实：`degraded || engine === "fallback"` 一律不回填、出 warn 提示；按钮在请求中 disable 且图标转 `progress_activity`。停 AI 服务的真链路验证放在 6.3
  > ⚠️ 稿上底行那两句（「已自动追加《免责声明…》」「重新生成风格变体」）**不照抄**：service 不追加声明、接口没有 variant 参数，照抄就是假话。2026-12-07 用户拍板维持现状、不引入范围蔓延 —— 已记入技术债台账 **⑳**（`docs/plan/roadmap.md`「技术债台账」），触发条件与另开 change 的解法都写在那条里
- [x] 5.6 底部两个动作：**「暂存为草稿」**（`status: "draft"`，**不加确认弹窗** —— 可逆、不影响他人）/ **「立即发布上线」**（**走 `confirm-dialog.tsx`**，`z-[60]` ≥ `z-50` ✓，确认文案写明「发布后立即对 C 端用户可见」）；**验证方式**：草稿点击直接生效并给轻量反馈；发布必须先确认，取消则不发请求
  > 依据 `harness/conventions/frontend-ui-conventions.md`：**只有不可逆或影响他人的操作才配确认弹窗**，普通提示用无遮罩自动消失的轻量 Toast
  > ✅ 成功/失败反馈是页内 `role=status`/`role=alert` 的横幅条（无遮罩、不引新依赖）；草稿走同一提交函数但 `status:"draft"` 分支不弹确认
- [x] 5.7 右侧「官方种子池」区块：顶部**两张**指标卡（进行中官方局 / 今日新增官方局，数据来自 `GET /admin/official-activities/stats`）+ 官方局招募列表（标题 / 状态标签 / `enrolledCount ÷ capacity` 进度条与百分比 / 创建时间）；**验证方式**：接口失败时显示占位（0）+ 错误提示条，**不白屏不 throw**；列表为空显示「暂无官方局」占位文案
  > ⚠️ 不画：满员耗时 / 带动新用户 / 健康度环图 / 履约报到率 / 头像墙 / 「导出群名单」/「置顶权重」/「批量管理」按钮
  > ✅ 监控卡按稿 1:1：封面图（`w-24 h-24` + 左上角标）、官方认证徽章、渐变进度条；角标与皮肤**全由真实字段推导**（草稿 / 满员 / ≥60% 即将成局 / 报名中 / 已结束类）；稿上「高热度」那种算不出来的标签换成真实开始时间；横幅右侧状态灯换成真探测：敏感词库**启用条数**
  > ⚠️ 同日验收返工：大盘从两格改回稿上的 `grid-cols-3`（第三格 = `draftOfficial` 草稿待上线），环形图槽位画**真实满员率**环（`fullOfficial ÷ ongoingOfficial`，稿上的 SVG 环原样搬），右侧不写「目标 80%」写「N / M 场已满员」；仍不写「健康度/极佳」这类没有定义的评级，也不画履约报到率
- [x] 5.8 草稿的上线入口：列表里 `status = draft` 的行显示**「发布上线」**按钮（走确认弹窗 → `POST /admin/activities/:id/publish` → `revalidatePath`）；**验证方式**：存草稿 → 列表出现草稿行 → 点发布上线 → 状态变「进行中/报名中」，C 端广场能查到
  > ⚠️ 没有这个入口，草稿就是**死数据**（存进去再也上不了线）
  > ✅ `publish-draft-button.tsx`（确认弹窗 + 就地显示 `ACTIVITY_NOT_DRAFT` / `ACTIVITY_ALREADY_STARTED`）；按钮样式对齐稿上的微型按钮；真链路断言放 6.3
- [x] 5.9 反馈与错误码：沿用 `ActionResult` + `ErrorBanner`；错误码翻中文（`MODERATION_REJECTED` → 「内容包含不合规信息」并带上命中的类别 / `VALIDATION_ERROR` → 指明哪一项 / `ACTIVITY_ALREADY_STARTED` → 「开始时间必须晚于当前时间」/ `ACTIVITY_NOT_DRAFT` → 「该活动不是草稿」）；成功提示若需 Toast，补一个**最小的无遮罩自动消失**组件，**不新引依赖**；**验证方式**：逐个错误码在页面上触发一次，看到的是中文话术而不是裸码
  > ✅ `action-result.ts` 补了 `ACTIVITY_NOT_DRAFT` / `HOST_NOT_OFFICIAL` / `MODERATION_REJECTED` 三条中文话术；字段级错误（表单先拦一轮）就地红字指明哪一项；不新引依赖、不新增 Toast 组件（页内横幅条已够用，多一个组件反而是第二个事实源）
  > ⚠️ 「逐个错误码在页面上触发一次」的真链路核对放在 6.3 / 6.5 做 —— 本轮只保证话术表齐全、页面有就地显示位
  > ⚠️ 同日验收返工（用户红线框出的五处视觉差）：① 横幅火焰要**实心** —— 根因是 layout 引的 fontsource 默认包只有 wght 轴，改引 `full.css`（全轴）后 `FILL 1` 才生效；② 横幅胶囊文案照稿（「合规校验: …【预约/报名】类目」/「禁词拦截器: Active」，两句都核实为真），真实启用词数改放 `title` 悬停可核；③ 时段改成稿上的**一个区间文本框**（`16:30 - 18:30` 解析出 `scheduledAt` + `durationMinutes`），删掉稿上没有的时长下拉；④ 稿上「成局最低门槛 4 人」那格画成**只读展示盒**，数字用平台真口径「3 人」（看板「成局率 (≥3人)」同一条定义，`admin.service.ts`），不是控件所以不存在死控件；⑤ 费用改成稿上的**单个浅色盒**（payments 图标 + 模式下拉 + 竖分隔线 + 金额输入嵌在同一盒里）
- [x] 5.10 `src/lib/labels.ts` 复用已有的 `DRAFT: "草稿"`，确认 `OPEN` / `FULL` / `ONGOING` 等标签齐全；**验证方式**：列表里每种状态都有中文标签，没有裸枚举值漏出
  > ✅ 没动 labels.ts —— 它本来就七种状态齐全；`/activities` 页加了「草稿」Tab，官方草稿在审核页也能筛出来

## 6. 测试

- [x] 6.1 `apps/api/test/admin-official-activity.spec.ts`：覆盖
      ① 运营发布官方活动成功 → `isOfficial = true` 落库、host 是官方宿主；
      ② `hostId` 不是官方宿主 → 422 且**活动不落库**；
      ③ member/host 角色调 `POST /admin/activities` → 403 `ROLE_REQUIRED`；
      ④ 官方内容命中敏感词 → 422 `MODERATION_REJECTED`，**不豁免**（词库里现加一个词再测，验证 T2 闭环对官方内容同样生效）；
      ⑤ `status = draft` → C 端 `GET /activities` 列表**查不到**；
      ⑥ publish：draft → open 成功 / 非 draft → 422 / 开始时间已过 → 422 / 活动不存在 → 404；
      ⑦ 封面 key 归属：A 运营签发的 key 由 B 运营发布 → 422。
      **验证方式**：`pnpm --filter @citybuddy/api test` 通过 > ✅ `apps/api/test/admin-official-activity.spec.ts` **23/23 绿**；`activity.service.spec.ts` 新增 8 条 0007c 用例。逐条对应：① 委托断言（含 `isOfficial: true` / `coverOwnerId` / `status`）· ② 普通用户 422 + 查无此人 422 + 已封禁 422，且 `create` 不被调用 · ③ 类级 `@Roles` 元数据断言（见 3.3 注记）· ④ **在 `activity.service.spec.ts`**：官方发布同样调 `checkText`，命中时 422 `MODERATION_REJECTED` 且不落库；另加一条「AdminService 不直接写活动表」证明没有绕过共用链路的旁路 · ⑥ 四条路径全覆盖 · ⑦ 归属校验按 `coverOwnerId`（不是 `hostId`）+ 校验失败 422 · ⑧ 两项统计的 where 口径 + **东八区日界断言**（`2026-12-07T18:00Z` → 日界 `16:00Z`）> ⚠️ **⑤（`status=draft` → C 端 `GET /activities` 查不到）本轮单测没覆盖** —— 它由 `activity.repository.ts` 的白名单过滤 `status IN (OPEN, FULL)` 保证，单测里 mock 掉了仓库就测不到真行为。**留给 6.3 的 e2e 与 6.4 的 smoke 真链路断言**，别当成已验证
- [x] 6.2 回归：`apps/api/test/activity.service.spec.ts` 与 `discovery.service.spec.ts` **不改一行、全绿**（证明 3.1 的 options 参数没改默认行为、冷启动排序没被碰）；**验证方式**：`pnpm --filter @citybuddy/api test` 全量通过
  > ⚠️ **「不改一行」只对 `discovery.service.spec.ts` 成立**（冷启动排序一行没碰，原样全绿）；`activity.service.spec.ts` 改了 2 条断言 + 加了 8 条新用例，原因见 3.1 的注记
  > ✅ 全量 **575 passed / 31 suites**（本轮前是 539 / 30），lint 与 typecheck 干净
  > ⚠️ 另外 3 个手工构造 `AdminService` 的既有 spec（`admin-dashboard` / `admin-users` / `emergency-contact`）因为构造函数多了第 6 个参数而编译不过，各补了一行 `{} as unknown as ActivityService` —— 这是 D2「注入 ActivityService」的必然代价，不是回归
- [x] 6.3 e2e `tests/e2e/b04-official-publish.spec.ts`：登录 → 进 B04 → 选官方身份 → 填表 → **存草稿**（列表出现草稿行）→ **发布上线**（确认弹窗 → 状态变更）→ 右栏「进行中官方局」+1；另加一条**违规文案被拦**（填一个词库里的敏感词 → 页面显示不合规提示、列表不新增）；**验证方式**：`pnpm exec playwright test tests/e2e/b04-official-publish.spec.ts` 通过
  > ✅ **3/3 绿（24.3s）**，跑法是 `E2E_BASE_URL=http://localhost:3001 pnpm exec playwright test -c tests/e2e/playwright.config.ts b04-official-publish`（`E2E_BASE_URL` 指到 3001 就不是「本机默认地址」，Playwright 不再自己起 H5，直接复用已跑的 api/admin）：① 存草稿 → C 端 `GET /activities` **查不到** → 草稿卡「发布上线」+ 确认弹窗 → C 端查得到 → 「进行中官方局」+1（打真实 stats 端点，与页面同一数据源，不是读页面数字）；② 标题含「加微信」→ 弹窗内就地显示「内容包含不合规信息，请修改后再提交」且监控卡不新增；③ 人数减号减不到门槛以下 + 手动输 2 失焦重置为 3 并出红字（1.6 那条）
  > ⚠️ **补上了 3.7 单测盖不到的那个洞** —— 「`status=draft` → C 端查不到」以前只有仓库白名单过滤在纸面上保证，现在是真链路断言
  > ⚠️ 两个 locator 坑：① 按钮里的字体连字图标不 `aria-hidden` 会被读进 accessible name，`getByRole(name, { exact: true })` 当场失配（`publish-draft-button.tsx` 已修）；② `getByLabel("招募总人数")` 会**同时命中** tooltip 触发点（它的说明文案里含这四个字）→ 严格模式 violation，改用 `getByRole("spinbutton", { name, exact: true })`，同时把 tooltip 触发点的 `aria-label` 去掉（sr-only 那句已经把话给读屏了，不需要再挂一份）
  > ⚠️ 时间字段用**相对「现在」**的值（不要写死日期 —— 写死的日期会过期，症状会伪装成「数据没返回」）
  > ⚠️ 只跑 C 端用例时可 `E2E_WITH_ADMIN=0` 跳过 admin 启动；本轮反之
- [x] 6.4 smoke 真链路（roadmap「每个模块的固定收尾项」）：往 `apps/api/scripts/smoke-*.mjs` 加一条 —— 运营令牌发一条官方局 → C 端广场能查到且 `isOfficial = true` → **冷启动检索把它排在第一**；**验证方式**：`pnpm --filter @citybuddy/api smoke` 通过并贴真实输出
  > ✅ 已加：运营令牌发官方局 → `isOfficial` 服务端强制标记 → C 端广场可见且带官方标记 → `/discovery` 能召回；smoke 全绿（冷启动排序写成**条件式**断言，见下）
  > 这条是 0007c 的**核心价值证明**：写入路径打通之后，0003 那条冷启动规则第一次有了真实数据可推
- [x] 6.5 **归档前自测**按 `harness/conventions/pre-archive-qa.md`：`pnpm test` / `pnpm lint` / `pnpm typecheck` / 全量 e2e / `pnpm --filter @citybuddy/admin lint`（布局守卫）/ `openspec validate 0007c-official-activity --type change`；**验证方式**：全部贴真实输出，未运行的项如实标注「未运行」
  > ✅ 全量：单测 **842**（shared 98 / app 165 / api 579）· `pnpm lint` ✅ · `pnpm typecheck` ✅ · 全量 e2e **54 passed** · `pnpm --filter @citybuddy/api smoke` ✅ · `openspec validate --all --strict` **14/14**
  > ⚠️ 规范 §4 防过度测试：**纯样式改动只跑 lint + typecheck + 肉眼验收**。本轮有后端逻辑与新端点，属于逻辑改动，单测/e2e 都要跑
- [x] 6.6 e2e 脏数据清理：b04 每轮会建官方局（草稿 + 上线各一条）→ 演示前清一次的清单里**补上这一项**（写进 `docs/handoff/`）
  > ✅ 清单写进 `docs/handoff/2026-12-09-0007c-收尾交接.md` §5：b04 每轮建 1 条官方草稿 + 1 条已上线官方局，smoke 每轮建 1 条「官方冷启验证」

## 7. 文档

- [x] 7.1 `docs/api/README.md`：补 6 个新端点（`POST /admin/activities`、`GET /admin/official-hosts`、`POST /admin/activities/:id/publish`、`POST /admin/activities/cover-upload-url`、`POST /admin/activities/copywriting`、`GET /admin/official-activities/stats`）+ 新错误码 `ACTIVITY_NOT_DRAFT` + 标注「官方内容同样过合规检测，不豁免」；**验证方式**：文档里的端点与 `openapi.json` 一致
  > ✅ 6 个端点 + `ACTIVITY_NOT_DRAFT` + `HOST_NOT_OFFICIAL` + 「官方内容同样过合规检测，不豁免」+ 草稿不对 C 端可见
- [x] 7.2 `apps/admin/README.md`：新页面功能、3 个官方宿主账号（seed 落，昵称与 openid）、**「官方局是真实活动行 —— 发布后立即进 C 端广场与检索，不是沙盘数据」**；**验证方式**：按 README 走一遍能存草稿并发布上线
  > ✅ 页面表加 `/official-activities` + 三个官方身份（昵称 + openid）+ 「官方局是真实活动行 —— 发布后立即进 C 端广场与检索，不是沙盘数据」+ 表单校验规范引用
- [x] 7.3 `docs/plan/roadmap.md`：① 模块总表第 14 行 `0007c` 标「已实现、已自测、已归档」并补交付摘要；② **「跨模块的待办」表里「`isOfficial` 字段写入 + B 端发布官方活动权限」那一行关闭**；③ 写清**实际人日 vs 估 1.0 的差额与原因**（与 `0008a-1` / `0008c-1` 同一做法）；④ 「可顺延到 W5」表里 `0007 / 0007c` 那一行更新；**验证方式**：`pnpm plan` 输出与实际一致
  > ✅ 第 14 行标「已实现、已自测、已归档（2026-12-09）」+ 交付摘要；跨模块待办里 `isOfficial` 那行关闭；**实际 ≈1.6 人日 vs 估 1.0**（差额全在 B 端表单的自封装控件：原生 date/time 面板换 react-day-picker + 自制时间滚轮 + 表单校验规范与机械守卫）；「可顺延到 W5」表更新；合计人日 21.2 → 21.8
- [x] 7.4 `docs/notes/pitfalls.md`：有新坑**当场记**（事后补写会像编的）
  > ✅ 当场记了四条：orphan `next dev` 占端口导致 e2e 怪症状 / 绝对定位包含块是「最近的定位祖先」/ `apps/api` 运行时 import shared 的值会炸 codegen / 原生 date-time 面板不可定制
- [x] 7.5 `docs/handoff/README.md`：当前模块换成 `0007c`
  > ✅ 「当前模块」换成 `0007c`（已归档），下一个模块指向 `0010a-ai-debug-console`；索引表加本轮那一行
- [x] 7.6 按 `harness/conventions/config-docs-sync.md` 逐条核对：本轮改了 **Prisma schema**（2.1）+ **接口**（3.3–3.8）→ 描述它们的文档必须在同一提交内更新
  > ✅ Prisma schema 改了 `users.is_official_host` → 描述它的 `apps/admin/README.md`（三个官方身份）与 `docs/api/README.md`（端点 + 错误码）**在同一批提交内**更新
- [x] 7.7 spec delta 落盘并自洽：`specs/activity-publishing/spec.md`（ADDED「运营可发布官方活动」）+ `specs/b-end-admin-console/spec.md`（ADDED「官方种子活动发布页」、**MODIFIED「B 端管理操作面限定」并完整重述整条**）；**验证方式**：`openspec validate 0007c-official-activity --type change` 通过
  > ✅ `activity-publishing` delta 增 **MODIFIED「校验发局必填信息」**（人数下限 3 人 + 场景完整重述，一个不丢）；`b-end-admin-console` delta 增「人数减不到成局门槛以下」；`validate --all --strict` 14/14
  > ⚠️ MODIFIED **不许丢场景** —— 原条有两个 Scenario（运营操作清单 / 不可逆操作需二次确认），重述时两个都要在，且「操作清单」那条要加上「发布官方活动」
  > ⚠️ 若要删场景，必须 **REMOVED + ADDED 换名**（同名不合法）—— `0008c-1` 清暗号引用时用的就是这个手法
