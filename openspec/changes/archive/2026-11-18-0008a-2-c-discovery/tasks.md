# Tasks

> 顺序即依赖顺序。每组自带**该组要落的测试与文档**（不把测试与文档堆到最后 —— 那会让失败一路回滚到前面每一组）。
> 方案见 [`design.md`](design.md)，行为口径见 [`specs/c-end-discovery/spec.md`](specs/c-end-discovery/spec.md)。

## 1. 图标与类目常量（页面要用，先备齐）

- [x] 1.1 用 `scripts/generate-design-icons.mjs` 生成新图标到 `apps/app/src/static/icons/`：`rocket-launch` / `refresh` / `psychology` / `stars` / `magic-button` / `add-task` / `add-circle` / `person` / `arrow-back` / `auto-awesome-white` / `auto-awesome-primary` / `explore-outline` —— 照抄 Material Symbols 形态，**颜色烤进文件**，验证：每个文件是合法 SVG 且能被 `<image>` 引用渲染
- [x] 1.2 在 `apps/app/src/constants/icons.ts` 注册这些图标（复用已有的 `autoAwesome`/`explore`/`tune`/`place`/`schedule`）—— 验证：`iconUrl()` 返回的路径都能在 `static/icons/` 里找到对应文件
- [x] 1.3 新增 `apps/app/src/constants/activity-categories.ts`：7 个类目枚举值（小写）→ 中文名 —— 验证：覆盖 `sports/food/outdoor/culture/boardgame/study/other` 全部类目，且**只有这一份**（前端别处不再写第二张类目映射表）

## 2. 接口层与初始检索词

- [x] 2.1 新增 `apps/app/src/api/discovery.ts`：`POST /discovery`（自然语言匹配）与 `GET /activities`（条件筛选），请求参数与响应类型**从 `@citybuddy/api-client` 取**（不手写接口类型）—— 验证：`pnpm --filter @citybuddy/app typecheck` 通过
- [x] 2.2 实现初始检索词的拼装函数：读 `GET /users/me` 的 `preferenceSubTags` + `profile.district` 拼成中文描述，**绝不按 `preferenceTags`（类目）反推** —— 验证：单测断言「只存了 1 个细分标签时，拼出来的串里只出现这 1 个，不出现同类的其它细分标签」（`0008a-1` 刚修的坑）
- [x] 2.3 补 `apps/app` 单测：初始检索词拼装（空偏好 → 空串；含常住区；含多个细分标签）—— 验证：`pnpm --filter @citybuddy/app test` 通过
- [x] 2.4 更新 `apps/app/README.md` 的接口层说明（新增 `api/discovery.ts`）—— 验证：文档里写的调用方式与代码一致

## 3. 找局页骨架、输入区与状态

- [x] 3.1 新增 `apps/app/src/pages/discovery/index.vue` 的页面骨架与 `pages.json` 注册（**注册顺序保持入口页在最前**）—— 验证：H5 能打开该路由
- [x] 3.2 实现输入区：多行输入框 + 快捷 chip（**追加不覆盖**）+ 「全城寻局」CTA + 「重置」；**空内容时阻止搜索并提示** —— 验证：单测断言 chip 追加不覆盖已有输入、空内容不发请求
- [x] 3.3 实现初始检索词预填（用 2.2 的函数）：**预填后不自动搜索** —— 验证：进页面后无网络请求，输入框有内容
- [x] 3.4 实现**五态**：闲（还没搜过）/ 加载 / 空 / 错误（可重试）/ 成功 —— **失败与空严格分开**，**没搜过时不显示「没有符合条件的活动」** —— 验证：单测覆盖五个判定分支
- [x] 3.5 令牌失效（401）时清登录态并回授权页（复用 `api/client.ts` 的 `isUnauthorized`）—— 验证：手工把 token 改成无效值后搜索，回到授权页

## 4. 意图胶囊与结果卡片

- [x] 4.1 实现意图胶囊：把 `intent` 的 `categories` / `earliestHour`+`latestHour` / `district` / `budgetCents` 渲染成中文条件标记；**缺失的维度不产生标记**（不显示「预算 ¥0」这类占位）；**不渲染「难度」** —— 验证：单测断言四维映射正确、缺维度不产生标签、大写类目转小写后能查到中文名
- [x] 4.2 新增 `apps/app/src/components/activity-card.vue`：封面、标题、类目与首个 tag、时间、名额、费用、团长昵称与信用分（**用昵称首字圆形徽章**，不假装是头像照片）、契合度胶囊 —— 验证：卡片渲染出的数值与接口返回逐项一致
- [x] 4.3 卡片里的匹配理由**原样渲染后端那一句**；**理由缺失 → 整个理由区不渲染**；**不显示距离、不显示履约率、不显示成局次数** —— 验证：单测断言理由区在 `matchReason` 缺失时不存在
- [x] 4.4 结果按契合度从高到低排列；卡片上的「用时」用**前端自测耗时**（标签写「用时」，不写「召回耗时」）—— 验证：单测断言排序正确

## 5. 降级、冷启动、空结果与未上线入口

- [x] 5.1 `degraded=true` 时显示「AI 服务暂时不可用，已按条件为你筛选」；未降级时不显示 —— 验证：单测断言提示的出现与不出现
- [x] 5.2 `coldStart=true` 时显示「活动较少，已优先展示官方活动与高信用分局长的局」 —— 验证：单测断言该说明可见
- [x] 5.3 空结果时显示「没有符合条件的活动」+ 发局引导卡（**「让 AI 为你一键发起此局」**）；点击提示「发局功能即将上线」，**不跳转、不发请求** —— 验证：单测断言点击后有提示且无跳转
- [x] 5.4 卡片上的「申请加入」点击提示「详情页即将上线」，**不跳转、不发请求** —— 验证：同上
- [x] 5.5 所有提示用**原生 `uni.showToast` + `mask: false`**，不新建 Toast 组件 —— 验证：代码里没有自定义 Toast 组件；提示期间页面仍可操作

## 6. 「转为筛选」

- [x] 6.1 实现「转为筛选」：用 `intent` 的结构维度调 `GET /activities`（`category` 转小写、`city` 用常住城市名、`date` 用 `intent.dateFrom`），**不传 `keyword`、不传 `latitude`/`longitude`** —— 验证：请求参数符合设计；单测断言 `keyword` 与坐标参数**没有被传**
- [x] 6.2 **发请求前剔掉空值参数**（`activityFilterParams`）—— `uni.request` 会把 `undefined` 序列化成 `"undefined"`，后端 `date` 的正则校验直接 422 —— 验证：单测断言 `date` 不在参数里；e2e 里「转为筛选」真的切过去
- [x] 6.3 筛选模式复用同一张结果卡片，**不显示契合度与匹配理由**；底部把「转为筛选」换成「**回到 AI 匹配**」—— 验证：单测断言筛选结果里没有契合度与理由，且能切回
- [x] 6.4 筛选请求失败 → 说明失败 + 可重试，**不显示成「没有符合条件的活动」** —— 验证：单测覆盖该分支

## 7. 底部导航与路由跳转

- [x] 7.1 新增 `apps/app/src/components/app-tabbar.vue`：固定在**页面根级**的四项自定义导航（广场 / AI找局 / 发起 / 我的），**只有「AI找局」可点**，其余置灰；点击置灰项提示尚未上线 —— 验证：单测断言当前项被标记为选中、不可用项点击有提示且不跳转
- [x] 7.2 改 `apps/app/src/pages/index/index.vue`：已登录 → 找局页；未登录 → 授权页（**跳转放在 `onLoad`，不放 `onLaunch`**）—— 验证：两种登录态各进一次，落点正确
- [x] 7.3 改 `apps/app/src/pages/auth/index.vue`：登录成功后 `redirectTo` 找局页（**用 `redirectTo` 不用 `navigateTo`**，避免返回键退回登录页）—— 验证：登录后按返回键直接退出应用，不回到授权页
- [x] 7.4 **找局页顶栏加「设置」入口** → 偏好设置页（登录后的落点改了，偏好设置不能没入口）；偏好设置页顶栏出现返回箭头 —— 验证：从找局页能进偏好设置页并能退回来
- [x] 7.5 同步 `openspec/specs/c-end-entry/spec.md` 的 Requirement「用户以微信授权登录进入应用」→ 「进入 AI 找局页」（与 `specs/c-end-entry/spec.md` 的增量一致）—— 验证：规格文本与本模块的增量一致

## 8. 集成验证与文档

- [x] 8.1 新增 `tests/e2e/c02-discovery.spec.ts`：落点 → 初始检索词不摊开 → 结果带契合度与理由 → 意图回显只有有数据的维度 → 降级可见 → 转筛选 → 回到 AI → 未上线的入口有提示 —— 验证：`npx playwright test -c tests/e2e/playwright.config.ts` 全绿
- [x] 8.2 修 `tests/e2e/c01-auth.spec.ts`：**登录后的落点变了**（旧用例隐含假设「登录后停在偏好设置页」）→ 加 `gotoPreferences()` helper —— 验证：c01 与 c02 两组 e2e 都通过
- [x] 8.3 手工（H5）走一遍：登录 → 落到找局页 → 看预填 → 点 chip → 搜索 → 看意图胶囊 → 看结果与理由 → 转筛选 → 转回来 → 空结果看引导 → 断网看错误态 —— 验证：每一步的现象与规格一致（截图逐屏核对过）
- [x] 8.4 `pnpm --filter @citybuddy/app typecheck` 与 `pnpm --filter @citybuddy/app lint` 通过；`pnpm --filter @citybuddy/app test` 全绿 —— 验证：三条命令都退出 0
- [x] 8.5 更新 `docs/plan/roadmap.md` 模块总表第 9 行（改成已实现 + 一句话摘要）—— 验证：文档里的表述与实际实现一致
- [x] 8.6 更新 `docs/api/README.md`：补「C 端找局页（0008a-2）」一节（两个端点 + 页面只显示后端给的数据 + 空值参数 + 细分标签口径）—— 验证：对照表里的端点确实被 C 端调用
- [x] 8.7 把本模块踩的坑当场记入 `docs/notes/pitfalls.md`（5 条：`undefined` 序列化 / 设计稿是视觉稿 / 初始检索词用类目反推 / 改落点挂掉上一个模块的 e2e / textarea 默认高度）—— 验证：坑的描述与代码现状对得上
- [x] 8.8 演示前清掉冒烟造的账号与活动（属演示脏数据）—— 验证：库里没有「冒烟」字样的残留数据

## Workflow follow-up

- 归档前跑 `openspec validate --all`（本 change 的四件产物 + 已归档的 change 都要过）。
- 归档：`/opsx:archive 0008a-2-c-discovery`（把 `specs/c-end-discovery/` 与 `specs/c-end-entry/` 的增量合并进主规格）。
- 归档后按 `harness/conventions/session-handoff.md` 写收尾交接单，**「别改回去」一节必须包含**：
  「别按类目反推细分标签做初始检索词」与「别照抄设计稿补契约里没有的维度」两条，各带原因；
  外加「别用 `undefined` 当查询参数值」（`uni.request` 会序列化成字符串）。
- 归档后更新 `docs/handoff/README.md` 顶部的「当前模块」段与索引表。
- 合并进 `main` 并推送（**索引与改名同 commit**，见 `harness/conventions/git.md`）。
