# Tasks

## 1. 契约

- [x] 1.1 在 `packages/shared/src/contracts/auth.ts` 加 `AdminLoginResponseSchema`（`accessToken` / `refreshToken` / `expiresIn` / `user: { id, nickname, roles }`）；验证方式：`pnpm --filter @citybuddy/shared test` 通过，schema 的 `z.infer` 类型能被 `packages/api-client` 引用
- [x] 1.2 跑 `pnpm codegen` 把新端点与响应同步进 `packages/api-client/src/generated/types.ts`；验证方式：`git diff packages/api-client` 里出现 `AdminLoginResponse` 与 `POST /auth/login/admin`，且**没有手改 generated 目录** > ⚠️ **必须排在 2.3 之后** —— OpenAPI 是从 NestJS 应用生成的，端点不存在时跑 codegen 拿不到它 > ⚠️ **B 端登录的形状有两份**（后端 NestJS DTO + `packages/shared` 的 Zod，因为 `apps/admin` **不依赖** api-client）→ 在 `dto-drift.spec.ts` 加了**双写防漂移**断言

## 2. 后端 —— B 端鉴权

> ⚠️ **实现阶段用户拍板改凭证形态**（按设计稿 B01 1:1 还原）：
> 「手机号 + 验证码」→「**管理员账号（email 形态）+ 密码**」。
> 涉及 `users.account` / `users.password_hash` 两列（迁移
> `20261124003926_0007_admin_account_password`）、scrypt 哈希
> （`common/crypto/password-hash.ts`，零新依赖）、seed 演示账号
> `haolin.lin@citybuddy.internal`（与设计稿示例一致）。
> 下面 2.1–2.3 的描述保留原方案文字，**以本注记为准**。

- [x] 2.1 `apps/api/src/modules/auth/auth.service.ts` 拆出 `findByPhone(phone)`（**只查不建**），`loginWithSms` 保持 upsert 行为不变；验证方式：单元测试断言 `findByPhone` 对陌生手机号返回 `null` 且**不新增用户行** > ⚠️ 改账号+密码后 `findByPhone` 无人使用，**已删**（死代码不留）；「只查不建」语义由 `loginWithAdmin` 按 `account` 查库承接，单测断言 `upsert` 不被调用
- [x] 2.2 实现 `loginWithAdmin(dto)`：校验凭证 → 查不到账号返回 401 → 角色不含 `operator`/`admin` 返回 403 `ROLE_REQUIRED` → 通过则 `issueTokens(user.id, user.roles)` 并回传角色；验证方式：单元测试覆盖「运营账号成功」「普通账号 403」「账号不存在 401 且不建号」「密码错 401」「封禁 403」> ⚠️ **「账号不存在」与「密码错」回同一个码 `INVALID_CREDENTIALS`** —— 区分开等于给攻击者枚举工具；且账号不存在时**也对固定假哈希跑一次 scrypt**，对齐两种路径的耗时（时间侧信道同样能枚举）
- [x] 2.3 新增 `POST /auth/login/admin` 端点（`auth.controller.ts`）并标 `@Public()`；验证方式：`curl -X POST http://localhost:3000/api/v1/auth/login/admin -H 'Content-Type: application/json' -d '{"account":"...","password":"..."}'` 返回令牌与角色 > ✅ 实测四条路径：运营账号 200（JWT 载荷含 `roles:["member","operator"]`）· 普通账号 403 `ROLE_REQUIRED` · 陌生账号 401 `INVALID_CREDENTIALS` · 密码错 401 `INVALID_CREDENTIALS`
- [x] 2.4 修 `apps/api/src/common/guards/roles.guard.ts`：**先读 `IS_PUBLIC_KEY`，公开路由直接放行**；验证方式：给 `geo` 控制器加 `@Roles("member","host")` 后，`GET /geo/districts` 仍返回 200（用完撤掉该装饰器）
- [x] 2.5 给 **7 个** C 端控制器加类级 `@Roles("member", "host")`（`activity` · `activity-feedback` · `discovery` · `emergency-contact` · `enrollment` · `report` · `user`），**不加** `auth` / `geo` / `health`；验证方式：单元测试断言运营-only 账号调 `GET /users/me` 返回 403 `ROLE_REQUIRED`，普通账号仍返回 200 > ⚠️ **原计划写「8 个」是数错了** —— 全项目 11 个控制器里，`admin` / `auth` / `geo` / `health` 之外正好 **7 个** C 端控制器。design.md D2 已同步更正
- [x] 2.6 在 seed 里给演示运营账号加 `roles: ["member","operator"]`；验证方式：`pnpm db:seed` 后查库该账号 `roles` 含 `operator`，且用它登录 C 端正常 > ⚠️ upsert 的 `update` 分支**也要写 roles**（原来 `update: {}` → 改了对已建好的库不生效）；原来只有 `["operator","admin"]`，**没有 `member`** → 加完 `@Roles` 后它连 C 端都登不进

## 3. 后端 —— 敏感词库接库

- [x] 3.1 `apps/api/src/modules/moderation/sensitive-words.ts` 的 `matchSensitiveWords(text, extraWords)` 增加一组「来自数据库的额外硬命中词」参数，**函数返回形状不变**（`hits` / `categories`）；验证方式：单元测试断言传入额外词时命中该词，不传时行为与原先一致
- [x] 3.2 `apps/api/src/modules/moderation/moderation.service.ts` 的 `checkText()` 取词库并传入；**词库读取失败时降级为只查静态表**并记降级日志，不阻断发局；验证方式：单元测试模拟词库查询抛异常 → 断言静态词仍能拦住（硬命中词仍生效）、且返回值标记为降级
- [x] 3.3 新增词库读取服务（缓存启用中的词表，TTL 60 秒；读失败**抛出去**由调用方降级）；验证方式：单元测试断言连续两次读取只查库一次（第二次命中缓存），TTL 到期后重新查库 > ⚠️ **D6 在实现阶段改了**（Redis → 进程内）：`ioredis` 虽在 `package.json`，但**后端从未接过 Redis**（限流服务的注释明说），CI 的 e2e job 也只起 postgres。详见 design.md D6
- [x] 3.4 `admin.service.ts` 的 `addSensitiveWord` 写库后**主动清缓存**；新增 `PATCH /admin/sensitive-words/:id`（改 `enabled`）+ `admin.controller.ts` 对应端点；验证方式：新增词后立刻查库能查到、且下一次匹配立刻生效（不等 TTL）；停用后立刻不再拦截 > ⚠️ 库里的枚举是**大写**（`PORN`），规则层分类是**小写**（`porn`）→ 加了 `fromDbCategory` / `toDbCategory` 显式映射，顺手替掉原先的 `as never`

## 4. 后端 —— 看板聚合

- [x] 4.1 `admin.service.ts` 的 `dashboard()` 修 DAU 口径：`matchLog` 查询加 `where: { userId: { not: null } }` 并取 distinct；验证方式：单元测试断言未登录用户的匹配日志不计入 DAU
- [x] 4.2 `startOfToday()` 改为**显式按东八区**切日界（不再用服务器本地时区）；验证方式：单元测试断言 UTC 时刻跨日界时的归属日期正确 > ⚠️ 实现时踩了个坑：`Date.UTC(y,m,d)` 得到的是 **UTC 零点**，还得再减掉 8 小时偏移量才是「东八区零点」的真实 UTC 时刻 —— 少这一步整体差 8 小时，测试当场抓出来了
- [x] 4.3 确认 AI 成功率 / 降级率口径**不动**（`engine` 与 `degraded` 恒等 → 两个计数不重叠）；验证方式：单元测试断言造一条 `degraded=true` 的日志后，`aiSuccess + aiDegraded` 等于总匹配数（不重复计数）

## 5. 前端 —— 登录与会话

- [x] 5.1 `apps/admin/src/app/login/page.tsx`：**账号 + 密码**表单（按设计稿 B01 **1:1 还原**：左侧 52% 深色品牌面板 + 右侧表单，含密码可见切换、「记住登录状态（30天）」真实生效为 cookie 时长），提交走 Server Action → 调 `POST /auth/login/admin` → 令牌写 **httpOnly cookie** → 重定向首页；错误码翻成中文（`INVALID_CREDENTIALS` → 「账号或密码不正确」，`ROLE_REQUIRED` → 「该账号不是运营人员」）> ⚠️ 设计稿的「忘记密码？」是 `href="#"` 死链 —— 不留死控件，点击给真实指引「联系平台管理员重置」
- [x] 5.2 `apps/admin/src/middleware.ts`：无 cookie 访问 B 端路由 → 重定向 `/login`；有 cookie 访问 `/login` → 重定向首页
- [x] 5.3 `apps/admin/src/lib/api.ts` 增加从 cookie 取令牌并透传的能力；令牌**不出现在任何客户端可读的位置**（不写 localStorage、不进页面 HTML）；验证方式：登录后浏览器 DevTools 的 Application → Local Storage 为空，Cookies 里是 httpOnly

## 6. 前端 —— 看板

- [x] 6.1 重写 `apps/admin/src/app/page.tsx`：Server Component 调 `GET /admin/dashboard`，展示当日用户数、今日发布活动数、AI 匹配成功率、AI 降级率、待处理举报数；**删掉 `openRequests` / `activeOrders` / `helpersOnline` 那套假字段**
- [x] 6.2 取数失败时渲染占位数据（各项 0）+ 顶部错误提示，**不 throw 不白屏**；验证方式：停掉 API 后刷新页面，看到占位与提示而不是错误页

## 7. 前端 —— 五个管理页

- [x] 7.1 共享组件：确认弹窗（Client Component，接收标题/后果说明/确认回调）、错误提示条；下架 / 封禁 / 停用 / 纠偏一律走确认弹窗
- [x] 7.2 活动管理页 `apps/admin/src/app/activities/page.tsx`：Server Component 拉列表（标题/发起人/状态/创建时间），支持按状态筛选；下架操作填原因后提交，成功刷新列表；未填原因时前端就拦下并提示
- [x] 7.3 用户管理页 `apps/admin/src/app/users/page.tsx`：列表（昵称/手机号掩码/信用分/状态）+ 关键词搜索；封禁操作（可选时长）；信用分纠偏表单（绝对值 + 原因 + 有效期天数），值超范围时前端先拦
- [x] 7.4 举报处理页 `apps/admin/src/app/reports/page.tsx`：默认筛「待处理」，可切「已处理」；处理操作填结果后提交；空列表显示「暂无待处理举报」
- [x] 7.5 敏感词管理页 `apps/admin/src/app/sensitive-words/page.tsx`：列表（词名/分类/状态）+ 按分类筛选；新增（词名 + 分类）；停用（确认文案写明「停用后不再拦」）；空列表显示「暂无敏感词」

## 8. 测试

- [x] 8.1 `apps/api/test/admin-auth.spec.ts`：覆盖 B 端登录的四条路径（运营成功 / 普通账号 403 / 陌生手机号 401 且不建号 / 验证码错 401）与「运营-only 账号调 C 端 403」；验证方式：`pnpm --filter @citybuddy/api test` 通过 > ✅ **先写断言后加装饰器**：加 `@Roles` 之前先跑，7 条 C 端断言**如期变红**；加完 35/35 转绿
- [x] 8.2 `apps/api/test/sensitive-words-db.spec.ts`：覆盖「库里启用的词能拦住发局」「停用后不拦」「词库读取失败时静态词仍生效」；验证方式：`pnpm --filter @citybuddy/api test` 通过
- [x] 8.3 `apps/api/test/admin-dashboard.spec.ts`：覆盖 DAU 口径（不含匿名）、成功率与降级率不重复计数、日界时区；验证方式：`pnpm --filter @citybuddy/api test` 通过
- [x] 8.4 e2e `tests/e2e/b01-admin-login.spec.ts`：运营账号登录成功进入后台、密码错/账号不存在给**同一句**提示（防枚举）、未登录访问被重定向、登出后不能再进；验证方式：`pnpm exec playwright test tests/e2e/b01-admin-login.spec.ts` 通过（**5/5 绿**）
- [x] 8.5 e2e `tests/e2e/b02-admin-console.spec.ts`：看板五指标渲染、活动下架（原因必填→状态变更）、按手机号搜索+掩码+信用纠偏（绝对值）+封禁、举报页、**敏感词 T2 闭环**（新增的词真的拦住发局 422 `MODERATION_REJECTED` → 停用后立刻放行）；验证方式：`pnpm exec playwright test tests/e2e/b02-admin-console.spec.ts` 通过（**5/5 绿**）> ⚠️ Playwright webServer 新增了第三个服务 `admin`（3001 端口，`next dev`）；只跑 C 端用例时可 `E2E_WITH_ADMIN=0` 跳过 > ⚠️ 掩码断言用**测试内现建的用户**（`login/sms`）—— seed 用户的密文是 `.env` 密钥加密的，Playwright 自起的 API 可能带另一把测试密钥，解不开只会显示 `****`（降级路径，单测已覆盖两种形态）

## 9. 文档

- [x] 9.1 `apps/admin/README.md`：写清启动方式（`pnpm dev:admin`）、登录方式（**账号 + 密码**，seed 演示凭证）、各页面功能、目录结构与约定；验证方式：按 README 走一遍能登录并完成一次下架操作（e2e b01/b02 已覆盖同链路）
- [x] 9.2 `docs/api/README.md`：补 `POST /auth/login/admin` 与 `PATCH /admin/sensitive-words/{id}` 两个端点，并标注「敏感词库从本轮起真正参与发局检测」；验证方式：文档里的端点与 `openapi.json` 一致
- [x] 9.3 `docs/notes/pitfalls.md`：记两条 —— ① `RolesGuard` 认 `@Public()` 之前，类级 `@Roles` 会误伤公开接口；② H5 是 hash 路由，e2e 里 `page.goto` 必须带 `#` > ✅ 实际记了 **6 条**（另加：东八区日界少减偏移 / `as never` 藏枚举大小写 / e2e 密钥不一致 / cherry-pick 漏实现）
- [x] 9.4 `docs/plan/roadmap.md`：把 `0007-admin-console` 标为「已实现、已自测、已归档」并补上本轮交付内容摘要；验证方式：roadmap 里该行状态与实际一致
- [x] 9.5 `docs/handoff/README.md`：添加 `0007-admin-console-b-mgmt` 条目；验证方式：索引里能找到该条目

## Workflow follow-up

- 归档前确认所有 task 已勾选，且 spec 增量已合入 `openspec/specs/b-end-admin-console/spec.md`
- 把 change 目录整体移动到 `openspec/changes/archive/`，保留决策历史
- 提交遵循 Conventional Commits，分支 `feat/0007-admin-console-b-mgmt` 与 change id 一一对应

## 10. 布局规范落地（harness/conventions/b-end-layout.md）

- [x] 10.1 新建 `harness/conventions/b-end-layout.md`（控制台页面级自然滚动 / 登录页 min-h-screen 防御式 / 规范 > 设计稿的优先级声明）
- [x] 10.2 控制台重构：侧边栏 `fixed h-screen`、顶栏 `fixed`→**`sticky top-0 z-50`**、主区去掉 `pt-16` 占位改自然撑高；验证：e2e 断言滚动 600px 后顶栏 y=0、主内容区无嵌套滚动容器
- [x] 10.3 登录页重构：`h-screen overflow-hidden` 回退为 **`min-h-screen`**（小屏不再裁掉登录按钮）；验证：e2e 断言 1080p 无滚动条、620px 高可滚且 CTA 可触达
- [x] 10.4 机械守卫 `scripts/check-b-end-layout.mjs` 接入 `pnpm --filter @citybuddy/admin lint`；验证：自测三环（现状通过 → 注入违规报红 → 恢复通过）> ⚠️ 守卫第一版有两个自伤 bug，都被自测抓出：`\bh-screen\b` 误报 `min-h-screen`（连字符处断词）→ 改 lookbehind；注释里的字面量「严禁 h-screen」把自己判违规 → 扫描前剥注释
