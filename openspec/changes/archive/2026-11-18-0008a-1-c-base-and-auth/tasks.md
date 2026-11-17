# Tasks：C 端底座与授权登录（0008a-1-c-base-and-auth）

> **分组顺序**：契约 → 后端 → 前端底座 → 前端页面 → 测试 → 文档与收尾。
> 每组**自带**该组要求的测试与文档。
>
> **本次没有 AI 组、没有数据库迁移组**：
> `0008a-1` 不碰 `apps/ai-service`（找局链路是 `0003` 已有的，归 `0008a-2`）；
> **偏好标签与常住区域已经在 `users` 表上**（`0004a` 建号时写的），
> 本次只是让它们**能改** → **无 schema 变更、无迁移**。
>
> **口径与取舍见 [`design.md`](design.md)**：
> D0 为什么要拆 · D1 后端范围与工时账 · D2 静默丢弃的修法 · D3 区划字典形状 ·
> D4 偏好标签映射与本地键名 · D5 游客模式 · D6 演示身份与开发码 ·
> D7 设计稿差异 · D8 页面与状态 · D9 契约与 baseURL。
>
> ⚠️ **砍范围预案**（`design.md` D1）：时间不够时按 ① 撤 `PUT /users/me/preferences` →
> ② 撤 C01 偏好多选 → ③ 撤自定义底部导航 的顺序砍。
> **砍的时候必须同步撤掉 spec 里对应的 Requirement / Scenario** ——
> 不带着未实现的 Requirement 归档（`0006c` 的教训）。

## 1. 契约（`packages/shared`）

- [x] 1.1 新增 `UpdatePreferencesRequestSchema`：
      `preferenceTags`（`PreferenceTag[]`，可空）/
      `homeCityCode`（6 位，可空）/`homeDistrictCode`（6 位，可空）；
      注释写明「只改本人，从令牌取用户，不接受路径里的用户 id」。
      **验证**：`pnpm --filter @citybuddy/shared test` 通过，
      新增断言：非法标签值被 schema 拒绝、两个编码字段的长度必须是 6。
- [x] 1.2 新增 `AdministrativeDivisionSchema`（`code` / `name` / `fullName` / `cityCode?`）
      与 `AdministrativeDivisionListSchema`（数组）。
      注释写明「城市自身没有 `cityCode`；列表只有后端那一份，各端不各写一份」。
      **验证**：shared 单测断言字段集合；`code` 断言是 6 位数字。
- [x] 1.3 `ErrorCode` 新增 `PREFERENCE_TAG_INVALID`（422），
      注释写明触发场景「更新偏好时提交了约定集合之外的标签」。
      **验证**：shared 单测断言该错误码存在。
- [x] 1.4 **复用不改**：`C01_PREFERENCE_TAG_MAP` / `C01_NON_CATEGORY_TAGS` /
      `WechatLoginRequestSchema` / `WechatLoginResponseSchema` —— 确认前端要用的
      都在 shared 里，**不要在 `apps/app` 里另写一份**。
      **验证**：`grep -rn "C01_PREFERENCE_TAG_MAP" apps/app/src` 只出现 import，不出现字面量表。

## 2. 后端 —— 区划字典、偏好更新与静默丢弃修复（`apps/api`）

- [x] 2.1 新增 `apps/api/src/modules/geo/`（`geo.module.ts` / `geo.controller.ts` / `dto/`），
      实现 `GET /geo/districts`：**`@Public()`**（授权页在拿到令牌之前就要用它），
      返回 `ALL_DIVISIONS` 的扁平列表（`design.md` D3）。
      **验证**：`pnpm --filter @citybuddy/api test` 通过，
      单测断言列表含 `310000` 与 16 个区、含 `310115`（浦东）、区项带 `cityCode`。
- [x] 2.2 在 `apps/api/src/modules/user/` 增加 `PUT /users/me/preferences`：
      **用户从令牌取**，不接受路径参数里的用户 id（`design.md` D1）；
      偏好标签按 `PREFERENCE_TAGS` 校验，非法 → 422 `PREFERENCE_TAG_INVALID`；
      常住区域编码按 `divisionByCode` 校验，非法 → 422 `VALIDATION_ERROR`；
      ⚠️ **只改 `preferenceTags` / `homeCityCode` / `homeDistrictCode` / `city` 四项**，
      未提交的字段**保持原值**（不是清空）。
      **验证**：单测逐条断言「更新成功 / 非法标签 422 / 非法区域 422 / 未登录 401 /
      改不了别人（请求体里带 userId 也无效）」。
- [x] 2.3 ⚠️ **`city` 字段要跟着 `cityCode` 一起改** ——
      `users.city` 存的是**城市中文名**（`auth.service.ts` 的 `city: region.cityName`），
      只改编码不改名字会出现「编码是浦东、名字是上海」。
      **验证**：单测断言「更新常住区域为浦东后，`city` 仍是上海、`district` 变为浦东」。
- [x] 2.4 **修 `AuthService.loginWithWechat()` 的 `update` 分支**（`design.md` D2）：
      登录时提交的偏好标签与常住区域**总是**生效（建号写入、回访更新）。
      ⚠️ **用 `dto.preferenceTags !== undefined` 判断「是否提交」**，
      **不要用 `preferenceTags.length > 0`** —— 那会让「用户想清空偏好」变成「不提交」，
      又是一次静默丢弃（正是本次要消灭的那类行为）。
      ⚠️ 校验**位置不动**（`validatePreferenceTags` / `resolveRegion` 已在 upsert 之前，
      两个分支都已过校验）。
      **验证**：单测断言「回访登录提交新常住区后，账号里的区域确实变了」
      「回访登录**没提交**时，原有偏好与区域保持不变」
      「回访登录提交**空数组**时，偏好被清空」。
- [x] 2.5 DTO 补 `@ApiProperty({ description: "中文说明" })`（Swagger 里要有字段说明）。
      **验证**：`http://localhost:3000/api/docs` 里两个新端点的字段有中文说明。
- [x] 2.6 跑 `pnpm codegen` 重新生成 `openapi.json` 与 `packages/api-client`
      （**禁止手改生成物**），连跑两遍确认无漂移。
      **验证**：`git diff --exit-code` 对 `openapi.json` 与
      `packages/api-client/src/generated` 都为空（跑第二遍之后）。
- [x] 2.7 `docs/api/README.md`：接口清单补两个新端点；错误码表补 `PREFERENCE_TAG_INVALID`；
      并补一句**「区划字典只有后端这一份，前端不复制」**。
      **验证**：清单与控制器路由逐条核对一致。

## 3. 前端底座（`apps/app`）

- [x] 3.1 `apps/app/package.json` 加依赖 `@citybuddy/api-client` 与 `@citybuddy/shared`
      （`workspace:*`），`tsconfig.json` 的 `paths` 补 `@citybuddy/api-client`。
      ⚠️ 现在这两个依赖**一个都没有** —— 这是前端的地基。
      **验证**：`pnpm install` 后 `pnpm --filter @citybuddy/app typecheck` 通过。
- [x] 3.2 `vite.config.ts` 设 `envDir` 指向**仓库根**，让根 `.env` 的 `VITE_API_BASE_URL`
      生效（小程序端需要绝对地址，`design.md` D9）。
      **验证**：`pnpm --filter @citybuddy/app dev:h5` 启动后，
      页面里的 baseURL 是 `http://localhost:3000/api/v1`（不是相对路径 `/api/v1`）。
- [x] 3.3 `.env.example` 补 `VITE_WECHAT_DEV_CODE=`（前端用的开发授权码前缀，
      与后端的 `WECHAT_DEV_CODE` 对应），`.env` 里填上同前缀的值。
      ⚠️ 生产环境**必须为空**（前端与后端都只在非生产环境启用开发码）；
      ⚠️ 注释写明「这是演示便利，不是安全边界 —— 真正的边界在后端」。
      **验证**：`.env.example` 里该项存在且注释写明生产必须留空。
- [x] 3.4 `src/api/client.ts` 扩展：支持**默认从 `useUserStore()` 取令牌**
      （现在必须手动传 `token`，页面里每处都要手动带 —— 容易漏）。
      ⚠️ 401 要能被上层区分（用于「登录已过期 → 回授权页」）。
      **验证**：单测断言「未登录时请求不带 `Authorization` 头」「带令牌时带上」「401 可区分」。
- [x] 3.5 按领域拆 `src/api/`：`auth.ts`（微信登录）/ `geo.ts`（区划列表）/ `user.ts`（更新偏好）。
      ⚠️ **接口类型一律从 `@citybuddy/api-client` 取**（生成物），前端不手写类型。
      **验证**：`grep -rn "interface.*Dto" apps/app/src` 无结果。
- [x] 3.6 `src/pages.json`：注册 `pages/index/index`（入口）与 `pages/auth/index`；
      **去掉只有一格的原生 `tabBar`**（微信小程序原生 tabBar 要求 2–5 项，`design.md` D8）。
      **验证**：`pnpm --filter @citybuddy/app build:mp-weixin` 通过。
- [x] 3.7 `src/stores/user.ts` 扩展：偏好标签、常住城市/区域、退出登录；
      `restore()` 恢复登录态（已有）。
      **验证**：单测断言「`restore()` 后令牌与概要可读」「`clear()` 后本地存储被清」。
- [x] 3.8 新增 `src/styles/tokens.scss`（设计稿的色板 / 圆角 / 字号 / 间距，
      取自 `docs/design/design-system.md`）与全局 `page` 样式。
      **验证**：`pnpm --filter @citybuddy/app build:h5` 通过，且页面底色与设计稿一致。

## 4. 前端页面 —— C 端授权登录（设计稿 C01）

- [x] 4.1 `pages/auth/index.vue`：C01 的整体版式（品牌区、偏好区、
      一键授权按钮、协议勾选、合规说明卡片），按设计 token 走。
      **验证**：`pnpm --filter @citybuddy/app build:h5` 通过；H5 里肉眼与设计稿对齐。
- [x] 4.2 偏好区：**用 shared 的 `C01_PREFERENCE_TAG_MAP`** 把 13 个细分标签
      按类目分组渲染（`design.md` D4）。
      ⚠️ **前端不自己写映射**；`culture` / `study` / `music` 三个类目**没有按钮**
      （shared 注释里写明「等业务真要用时再在设计稿补」）—— 这不是漏做。
      **验证**：单测断言「渲染出的选项集合等于 `C01_PREFERENCE_TAG_MAP` 的键集合」。
- [x] 4.3 提交时**只提交类目值**：细分标签 → 类目数组（**去重**），
      4 个「时间与准则」标签**不进 `preferenceTags`**。
      **验证**：单测断言「勾选『徒步骑行』提交的是 `["outdoor","walking"]`」
      「勾选『新手包容/友好』不改变 `preferenceTags`」。
- [x] 4.4 常住区选择：调用 `GET /geo/districts`，按城市分组展示（picker 或弹层），
      选中后显示城市名 + 区域名。
      ⚠️ **区名不写死在前端**；列表加载失败时按 spec 场景禁用提交并说明。
      **验证**：单测断言「列表加载失败时提交按钮的常住区部分被禁用」。
- [x] 4.5 一键授权登录：`uni.login()` 优先；失败或 H5 端 → 用
      `VITE_WECHAT_DEV_CODE` + **安装内固定的随机后缀**（持久化在本地，`design.md` D6）。
      ⚠️ 仅在 `VITE_APP_ENV !== "production"` 时启用开发码。
      **验证**：单测断言「生产环境不生成开发码」「同一安装两次生成同一个码」。
- [x] 4.6 协议未勾选时**阻止登录并提示**；授权失败 / 服务不可用**给出可区分的提示**并允许重试。
      **验证**：单测断言两种失败的提示文案不同，且都带重试入口。
- [x] 4.7 登录成功后：写入 store 与本地存储 → 带上偏好与常住区提交登录 →
      落到 C01 的**「已登录」态**（显示已保存的偏好与常住区，`design.md` D8）。
      ⚠️ `0008a-2` 接上找局页后，这里改成跳找局页。
      **验证**：手工在 H5 走一遍：选浦东 → 登录 → `GET /users/me` 显示浦东。
- [x] 4.8 **已登录态可改可存**：改动偏好与常住区 → 保存（走 `PUT /users/me/preferences`）→
      保存成功后刷新页面上的已保存值；失败时**不显示为已保存**并可重试。
      **验证**：单测断言「保存成功后 store 里的偏好与区域更新」
      「保存失败时提示失败且不更新本地显示」。
- [x] 4.9 「时间与准则」的 4 个选择**只存本地**，键名固定为
      **`cb_non_category_prefs`**（`design.md` D4 —— `0008a-2` 照这个键名读）。
      **验证**：单测断言「保存在 `cb_non_category_prefs`、不出现在 `preferenceTags` 里」。
- [x] 4.10 `pages/index/index.vue`：启动后重定向（已登录 / 未登录都进 C01，
      但带不同的初始态）。
      ⚠️ **不要在 `onLaunch` 里跳转** —— 小程序端页面没就绪，`redirectTo` 会失败。
      **验证**：H5 刷新页面能正确落到 C01 的对应初始态。

## 5. 测试（`apps/app` 与 `apps/api`）

- [x] 5.1 `apps/app` 建 vitest 配置与测试目录（现在 `test` 脚本是 `--passWithNoTests`）。
      **验证**：`pnpm --filter @citybuddy/app test` 跑得起来且有测试被发现。
- [x] 5.2 前端单测：偏好映射（含去重与合法性）、非类别标签不进画像、
      四态渲染判定、401 跳转、令牌自动注入。
      **验证**：`pnpm --filter @citybuddy/app test` 全绿。
- [x] 5.3 `apps/api/test/dto-drift.spec.ts` 补两条：
      区划 DTO 与实际返回的字段集合一致、偏好更新 DTO 与实际返回一致。
      **验证**：`pnpm --filter @citybuddy/api test` 全绿。
- [x] 5.4 跨端契约测试：前端用的**生成类型**与后端实际响应字段一致
      （至少覆盖区划列表与偏好更新两个新端点）。
      **验证**：`pnpm test` 全仓通过。
- [x] 5.5 冒烟（`apps/api/scripts/smoke-discovery.mjs`）补一条 C 端链路：
      登录 → 取区划 → 更新偏好 → **再登录一次，断言偏好与常住区没被丢弃**（D2 的护栏）。
      **验证**：`pnpm --filter @citybuddy/api smoke` 输出里对应行是 `[  ok  ]`。

## 6. 文档与收尾

- [x] 6.1 `apps/app/README.md`：目录结构、页面清单、`envDir` 与 baseURL 的说明、
      本地演示怎么登录（开发码）、「时间与准则」标签的本地键名。
      **验证**：照着 README 从零跑一遍能起 H5 并登录成功。
- [x] 6.2 `docs/plan/roadmap.md`：
      ① 模块总表第 8 行改成 **`0008a-1-c-base-and-auth` + `0008a-2-c-discovery` 两个 change**；
      ② 第 129 行「已知超限」的说明更新（实测两个 change 分别 ≈ 3.7 / ≈ 2.0，**都超 2.5** ——
      如实写，不要假装没超）；
      ③ 第 279 行「纯前端」的标注更新（**本模块含两个后端口子 + 一个 Bug 修复**）。
      **验证**：改动在文件里且与实现一致。
- [x] 6.3 归档前自测（`harness/conventions/pre-archive-qa.md`）：
      逐条对 spec 的 Scenario 核，写 `qa-report.md`（贴真实输出；
      缺覆盖的 Scenario 如实列为 Action Item，**不临时补测试**）。
      **验证**：报告里每条 Scenario 都有结论，且有真实的命令输出。
- [x] 6.4 踩坑当场记入 `docs/notes/pitfalls.md`（**当场**记，不事后补写）。
      预期至少三条：**`apps/app` 的 `envDir` 没指向仓库根导致 `VITE_*` 读不到** /
      **登录的 upsert `update` 分支不写偏好与常住区** /
      **微信小程序原生 `tabBar` 至少要 2 项**。
      **验证**：本次踩到的坑都有「现象 / 原因 / 如何定位 / 如何修复」四段。
- [x] 6.5 演示前**清理脏数据**：本 change 的冒烟会造新的演示账号，
      以及 `0006c` 留下的「冒烟已结束的局」等 —— **演示前都要清**
      （`0006c` 交接单第 4 节）。
      **验证**：`GET /activities` 里没有「冒烟XX局」，库里没有本轮造的演示账号。
- [x] 6.6 写收尾交接单 `docs/handoff/YYYY-MM-DD-0008a-1-c-base-and-auth-收尾交接.md`
      （按 `_template.md` 的 6 节；「别改回去」每条带**为什么**并标清「踩过 / 预防」），
      并在 `docs/handoff/README.md` 登记一行 + 更新顶部「当前模块」。
      **验证**：索引里能查到这份交接单。

## Workflow follow-up

- 归档前跑 `openspec validate --all`。
- 归档：`/opsx:archive 0008a-1-c-base-and-auth`
  （增量合入 `openspec/specs/c-end-entry/spec.md`（新建）、
  `openspec/specs/account-and-identity/spec.md`（两条 ADDED））。
- 归档后按 `AGENTS.md` §2 的强制工作流收尾：勾完 `tasks.md`、跑冒烟、
  `openspec validate` 通过、归档、更新 roadmap 与交接单索引、提交。
- 合并进 `main` 并推送；本地 feature 分支删除，远程分支保留作开发留痕。
- **下一个 change**：`0008a-2-c-discovery`（C 端 AI 找局页，设计稿 C03）——
  从 `main` 开分支 `feat/0008a-2-c-discovery`，
  ⚠️ 它依赖本 change 定的**本地键名 `cb_non_category_prefs`**（`design.md` D4）。
- 再往后：`0008b`（C 端详情与广场）或 `0006b`（团长联系方式，W4）——
  开工前先读 roadmap 第 288 行（「暗号 → 团长联系方式」的跨层改造）。

## 8. 用户验收后的改造（2026-11-17）

> **背景**：用户实测发现「刷新/重登后偏好按类目摊开（点 3 个变 8 个）」，
> 并要求砍掉游客模式、严格分开未登录/已登录两种界面状态。
> 口径与取舍见 `design.md` D11 / D12。

- [x] 8.1 契约：`UserSchema` / `UpdatePreferencesRequestSchema` / `WechatLoginRequestSchema`
      增 `preferenceSubTags`；新增错误码 `PREFERENCE_SUB_TAG_INVALID`；
      新增 `PreferenceSubTag` 类型与 `categoriesOfSubTags()`。
      **验证**：shared 单测通过。
- [x] 8.2 存储：`users.preference_sub_tags`（text[]）走 Prisma 迁移。
      **验证**：迁移 SQL 只有一条 ALTER TABLE；库内数据条数不变；
      `prisma migrate status` 显示库是最新的（没有 reset）。
- [x] 8.3 后端：登录与更新偏好都**以细分标签为准、类目由它推导**；
      非法细分标签 → 422 `PREFERENCE_SUB_TAG_INVALID`；
      `GET /users/me` 与三个响应 DTO 增 `preferenceSubTags`。
      **验证**：api 单测（含 8 条新增）全绿；防漂移测试断言字段集合一致。
- [x] 8.4 后端常量：`common/constants/preference-sub-tags.ts`（运行期副本 +
      两道编译期断言：键集与 shared 一致、连值都一样）。
      **验证**：改一个类目或删一个键 → **编译不过**。
- [x] 8.5 前端：保存时同时提交类目与细分标签；回显优先读细分标签，
      为空才按类目兜底；**删掉本地键 `cb_non_category_prefs`**（服务端已存）。
      **验证**：app 单测全绿；typecheck 通过。
- [x] 8.6 前端：**未登录 / 已登录两种界面状态严格分开**（`v-if` 按 token 控制）：
      未登录只有「授权登录 + 偏好区 + 授权按钮 + 协议 + 合规卡片」；
      已登录只有「偏好回显 + 常住区域 + 保存 + 退出登录 + 合规卡片」。
      **验证**：e2e 断言未登录有协议、没有常住区域/保存/退出登录；
      登录后协议从 DOM 消失、常住区域出现。
- [x] 8.7 e2e 补两条：① 勾 3 个 → 登录 → 刷新 → **仍然正好 3 个且文案一字不差**；
      ② 未登录有协议、登录后协议消失。
      **验证**：`pnpm test:e2e` 5 条全绿。
- [x] 8.8 冒烟补断言：非法细分标签被拒（422）；回访登录更新细分标签。
      **验证**：`pnpm --filter @citybuddy/api smoke` 通过。
- [x] 8.9 文档：design.md 补 D11（存细分标签）/ D12（两种状态分开）/
      D5 补「游客模式本期砍掉」；spec 增量补三条 Requirement；
      pitfalls.md 补两条（摊开的根因 + 两份语义的不一致）。
      **验证**：`openspec validate --strict` 通过。

## 9. 界面细节三处（2026-11-17 用户验收）

- [x] 9.1 已登录态**连合规卡片一起隐藏**（`v-if="!isLoggedIn"` 同时管协议勾选框与合规卡）。
      **验证**：e2e 断言登录后 `.agreement` 与 `.trust` 都从 DOM 消失。
- [x] 9.2 去掉选中标签前的「✓」；选中态=蓝紫渐变底+白字，未选中=浅灰底+深色字；
      `min-height` 与 `padding` 固定 —— **选中前后尺寸绝对一致**。
      **验证**：e2e 断言点击前后与连续点击后 width/height 不变（误差 < 0.1px），
      且选中标签里没有 ✓ 图标。
- [x] 9.3 退出登录改**纯文本按钮**：无边框无背景、14px、#999、居中、`:active` 透明度反馈。
      **验证**：e2e 断言 computed style：背景透明、边框 0px、justify center、
      颜色 rgb(153,153,153)、字号 ≈14px。
- [x] 9.4 规格与设计同步：spec 增量补「合规说明卡」；design D12 表格改一格、D13 记三处细节。
      **验证**：`openspec validate --strict` 通过。

## 10. 颜色与设计稿对齐（2026-11-17 用户要求）

- [x] 10.1 逐项对齐 C01 设计稿的色板用法（18 处，见 `design.md` D14 的对照表）。
      **验证**：截图与设计稿并排比对；e2e 6 条仍全绿。
- [x] 10.2 新增 `auto_awesome` 图标（设计稿品牌角标用的是四角星，不是指南针）。
      **验证**：截图确认角标是四角星。
- [x] 10.3 新增**色板护栏**测试：设计稿 Tailwind 配置里的 30 个颜色逐条断言
      `tokens.scss` 的同名 token 一致。
      **验证**：`pnpm --filter @citybuddy/app test` 41 条全绿（含 30 条色板断言）。
      ⚠️ 颜色漂了不会让功能测试变红，但截图一对比就是「不像设计稿」—— 这条把它钉住。
- [x] 10.4 文档：`design.md` 补 D14（逐项对照表 + 护栏说明）。
      **验证**：`openspec validate --strict` 通过。

## 11. 图标资源规范 + Logo 1:1（2026-11-17 用户要求）

- [x] 11.1 新增 `harness/conventions/frontend-ui-conventions.md`：
      ① 优先从设计稿提取 → ② 生成干净 SVG → ③ 仅极简几何允许纯 CSS；
      **严禁 div + 伪元素拼图标**；资源统一放 `apps/app/src/static/icons/`。
      **验证**：AGENTS.md §2 与 `harness/conventions/README.md` 都已引用（约定不被引用 = 不存在）。
- [x] 11.2 新增两个**可复现**的脚本：`pnpm icons:extract`（从设计稿 inline `<svg>` 提取）
      与 `pnpm icons:generate`（生成没有切图的图标）。
      **验证**：两个脚本跑完，`apps/app/src/static/icons/` 下有 9 个 svg；
      `wechat.svg` 是**从设计稿提取的原样文件**。
- [x] 11.3 页面改用 `<image>` 引用静态资源（`constants/icons.ts` 只保留名字 → 路径的映射）。
      **验证**：`typecheck` 通过；`GET /static/icons/explore.svg` 返回 200。
- [x] 11.4 Logo 1:1：绿标 2px 白圈 + 跳动动画、底座深紫内描边、
      中心图标换成 SVG 并缩小白圈、多层柔和弥散阴影。
      **验证**：与设计稿并排截图（`backups/screenshots/logo-compare.png`）。
- [x] 11.5 图标细节按官方 path 修正：`explore` 是**三子路径**（外圆 + 平行四边形镂空 + 中心小圆），
      `auto_awesome` 是**一大两小三个内凹四角星**。
      **验证**：与设计稿的 8 倍放大截图逐个比对（`design-zoom-*.png`）。
- [x] 11.6 文档：design.md 补 D15（含「设计稿的 Logo 不是 SVG」这个发现）。
      **验证**：`openspec validate --strict` 通过。

## 12. 竞态修复（e2e 偶发失败揪出来的）

- [x] 12.1 `refreshProfile()` 不再用服务端的老值**覆盖用户刚选的常住区**。
      **验证**：e2e 6 条全绿（该用例此前偶发失败）；
      失败截图里「偏好保住了、区被抹了」的差异正是定位依据。
- [x] 12.2 两条坑记进 `docs/notes/pitfalls.md`：
      异步回显抹掉用户输入；生成 SVG 时路径数据外面少了一层 `<path>`。
      **验证**：两条都有「现象 / 原因 / 如何定位 / 如何修复」四段。

## 13. 交互反馈规范 + 轻量 Toast（2026-11-18 用户要求）

- [x] 13.1 `harness/conventions/frontend-ui-assets.md` 重命名为
      `harness/conventions/frontend-ui-conventions.md`，内容整合为两个模块：
      **模块一 静态资源**（三级优先级 + 目录规范）、
      **模块二 交互反馈**（轻量 Toast / 强确认 / 退出登录不确认 / 严禁滥用遮罩）。
      **验证**：AGENTS.md §2 与 `harness/conventions/README.md` 的引用都已更新；
      全仓 grep 无残留的旧路径。
- [x] 13.2 三处提示改用**官方原生 `uni.showToast`**，每次都带
      **`mask: false`**（默认的 mask 会盖全屏遮罩、挡住用户操作）+ `duration: 1500`。
      **验证**：H5 截图确认是居中的原生 Toast、**没有全屏黑块**。
- [x] 13.3 **全局自查**：B 端（`apps/admin`）没有任何 toast / 深色遮罩弹层。
      **验证**：`grep -rn "inset-0|fixed inset|rgba(0, 0, 0" apps/admin/src` 无输出。
- [x] 13.4 ~~自建轻量 Toast 组件（`light-toast.vue` + `stores/toast.ts`）~~ ——
      **已回退**：为一个 Toast 维护「跨端组件 + store + 每个页面的挂载」
      代价远大于收益，原生 API 的 `mask: false` 已经够用。
      **验证**：组件与 store 已删除、页面挂载已移除、e2e 断言已删除；
      全仓 grep 无 `light-toast` 残留。
- [x] 13.5 文档：design.md 补 D16（含这段回退的记录）。
      **验证**：`openspec validate --strict` 通过。

## 14. 横向溢出的修复（2026-11-18 用户发现）

- [x] 14.1 定位溢出源：实测 `scrollWidth 438` vs 视口 `390`，
      逐元素量宽后确认是**环境光斑**（`right: -92rpx`），
      **不是**卡片/标签写死宽度。
      **验证**：诊断脚本逐元素列出越界项（只有两个 `.cb-glow`）。
- [x] 14.2 最外层容器加约束：`width/max-width: 100%; overflow-x: hidden; box-sizing: border-box;`
      （`page` 根、授权页 `.page`、入口页 `.page`）。
      **验证**：改完 `scrollWidth === clientWidth === 390`。
- [x] 14.5 **光斑改用 transform 移位**（`left/right: 0` + `translateX`）——
      **绝对定位的负偏移本身就会撑大可滚动区域**，父级裁剪裁不掉文档级滚动条。
      **验证**：7 个视口宽度（300/320/360/390/414/768/1024）实测
      `scrollWidth === clientWidth`，而光斑的视觉出血保持不变。
- [x] 14.6 **H5 端文档本身**（`html, body`）也裁掉横向溢出（`#ifdef H5`）。
      **验证**：小程序产物里不含 html/body 规则（H5 专属），H5 端生效。
- [x] 14.3 内部加固：`.cb-chip` 加 `max-width: 100%`（flex 项 `min-width:auto` 会撑破行）、
      选区字段文本加 `min-width: 0` + 省略号。
      **验证**：手机模拟器截图确认右侧不再被截断。
- [x] 14.4 e2e 加一条防回归断言：三种状态（未登录 / 已登录 / 弹层打开）下
      `scrollWidth <= clientWidth`。
      **验证**：`pnpm test:e2e` 7 条全绿。
