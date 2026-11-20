# Tasks：C 端详情与广场（0008b-c-detail-and-plaza）

> **分组顺序**：契约 → 后端 → AI → 前端 → 测试 → 文档。
> 本模块**没有后端任务、没有 AI 任务、没有数据库迁移** —— 契约与端点全部现成，
> 见 `design.md` D0。
> **每组自带该组欠的测试与文档**（不把测试与文档攒到最后）。

## 1. 契约（路径常量补齐）

- [x] 1.1 在 `packages/api-client/src/index.ts` 的 `paths` 里补 `emergencyContactsMe: "/emergency-contacts/me"`，并确认 `src/generated/**` **一字未改**（`EmergencyContactDto` 类型已在生成物里）——
      验证：`pnpm --filter @citybuddy/api-client typecheck` 通过；`git diff --stat packages/api-client/src/generated/` 为空。
- [x] 1.2 确认 `paths` 里已有的 `activities` / `activityById` / `enrollments` / `enrollmentByActivity` / `secretCode` 五个常量够用，不新增重复路径——
      验证：与 `design.md` 的 Context 一节逐条对得上，多余的删掉。

## 2. 展示层纯函数（`src/utils/activity-view.ts` + 状态中文表）

> ⚠️ `apps/app` 的 vitest 是 `environment: "node"`、**没有 `uni` mock** ——
> 逻辑必须抽成纯函数才测得了（`design.md` D11）。

- [x] 2.1 新建 `apps/app/src/constants/activity-status.ts`：活动状态 → 中文名（7 个状态），**前端唯一一份**——
      验证：页面里搜不到第二处状态文案（`grep -rn "已取消" apps/app/src` 只命中这张表）。
- [x] 2.2 在 `apps/app/src/utils/activity-view.ts` 里实现 `activityEndsAt(activity)`（= `scheduledAt + durationMinutes`）与 `activityJoinability(activity)`——
      验证：2.6 的单测覆盖 7 个状态。
- [x] 2.3 实现 `activityRegionLabel(activity)`（`city` / `district` / `address` 四种组合）——
      验证：2.6 的单测覆盖四种情形。
- [x] 2.4 实现 `enrollmentErrorMessage(code)`（**10 个码逐个一句**）与 `enrollmentBlocksRetry(code)`（要不要把报名入口置灰）——
      验证：2.6 的单测**逐码**断言，且未知码落兜底且仍返回可重试语义。
- [x] 2.5 实现 `hostCreditScoreText` / `hostRatingView` / `seatsHeadline` / `seatPercent` / `feeModeLabel` / `plazaRegionPill` / `activityPlaceText` / `emergencyContactMissingText`，复用已有的 `formatFee` / `formatActivityTime` / `hostInitial`（`utils/discovery-view.ts`），**不重复实现**——
      验证：2.6 的单测逐个断言；`grep` 确认没有第二份费用格式化逻辑。
- [x] 2.6 写 `apps/app/test/activity-view.spec.ts`：`activityEndsAt` / `activityJoinability`（7 个状态各一条）/ `activityRegionLabel`（4 种情形）/ `enrollmentErrorMessage`（10 个码逐码）/ `enrollmentBlocksRetry` / `emergencyContactMissingText` / `hostRatingView` / `hostCreditScoreText` / `seatPercent` / `seatsHeadline` / `feeModeLabel` / `plazaRegionPill` / `activityPlaceText`——
      验证：`pnpm --filter @citybuddy/app test` 全绿。

## 3. 图标资源

- [x] 3.1 用 `scripts/generate-design-icons.mjs` 生成本模块要用的 Material Symbols 路径并落盘到 `apps/app/src/static/icons/`（C05/C02 用到、现有没有的那些）——
      验证：每个文件是完整 SVG（`<path d="…"/>`，不是裸路径数据）；`scripts/check-h-overflow.mjs` 通过。
- [x] 3.2 在 `apps/app/src/constants/icons.ts` 里登记新图标名——
      验证：页面里**只引用清单里的名字**，不出现裸路径（`grep -rn "/static/icons/" apps/app/src/pages`）。

## 4. 前端 · API 层

- [x] 4.1 新建 `apps/app/src/api/activity.ts`：`getActivity(id)`（`GET /activities/{id}`）；**列表端点复用已有的 `discoveryApi.listActivities`**（`GET /activities`，参数已走 `activityFilterParams` 剔空值）——
      **不写第二份列表调用**（同一个端点两份封装 = 迟早漂）——
      验证：手动调一次 `GET /activities` 能拿到 `items/page/pageSize/total`；`date` 不进参数；`grep` 确认 `GET /activities` 只有一处封装。
- [x] 4.2 新建 `apps/app/src/api/enrollment.ts`：`enroll(activityId, payload)`（`POST /enrollments/activities/{id}`）、`listParticipants(activityId)`（`GET /enrollments/activities/{id}`）、`getSecretCode(enrollmentId)`（`GET /enrollments/{id}/secret-code`）——
      验证：`enroll` 的请求体只带 `agreementAccepted` / `emergencyContactName` / `emergencyContactPhone`，**没填的两个字段不进请求体**。
- [x] 4.3 新建 `apps/app/src/api/emergency-contact.ts`：`getMyEmergencyContact()`（`GET /emergency-contacts/me`），**把 404 当成「没存过」而不是失败**——
      验证：单测或手工验一次「没存过」的账号 → 返回「没存过」而不是抛错。

## 5. 前端 · 广场页（设计稿 C02）

- [x] 5.1 在 `apps/app/src/pages.json` 注册 `pages/plaza/index`（`navigationStyle: "custom"`，自绘顶栏）——
      验证：H5 能打开该页；`pages.json` 是合法 JSON。
- [x] 5.2 实现广场页：顶栏（标题「广场」+「去 AI 找局」入口）、类目胶囊（**契约的 7 个类目**，用已有的 `ACTIVITY_CATEGORY_LABELS`）、活动列表、底部分页加载（`onReachBottom`）、底部导航（广场为当前项）——
      验证：H5 里能看到列表、上拉能加载下一页、点类目会重新请求。
- [x] 5.3 广场页列表**渲染前再过滤一遍**（`status ∈ {open,full}` 且 `endsAt > now`，走 2.2 的同一个纯函数）——
      验证：手工造一个已取消的活动 → 广场里**看不到**它；单测覆盖（2.6 已含）。
- [x] 5.4 广场页四态齐全：加载中 / 暂无活动 / 失败（可重试）/ 成功——**失败不显示成「暂无活动」**——
      验证：断网看错误态 + 有重试按钮。
- [x] 5.5 **按设计稿 C02 重做卡片**：新建 `components/plaza-card.vue`（338rpx 封面 + 区域 pill + 费用 pill + 团长压封面 + 名额进度条 + 「申请入局」）；`activity-card.vue` 保持 C03 样式只补区域行。**两个组件各按各的设计稿**（design.md D8.2 / D12.2）——
      验证：广场卡片与设计稿 C02 逐项对得上；卡片上**没有距离**、没有「142 局」。

## 6. 前端 · 详情页与报名（设计稿 C05）

- [x] 6.1 在 `apps/app/src/pages.json` 注册 `pages/activity-detail/index`——
      验证：H5 能打开该页。
- [x] 6.2 实现详情页骨架：自绘顶栏（返回 / 返回首页）、封面（带占位图兜底）、标题与类目、时间与时长、**区域**（不是距离）、费用与名额、团长（昵称首字徽章 + 信用分 + **团长评分与评价条数**，无评价时不显示评分）、描述与标签——
      验证：H5 里逐项对得上；**页面上搜不到距离 / 履约率 / 成局次数**。
- [x] 6.3 实现同行名单区块：昵称 + 头像、标明发起人、标明剩余空位；**名单请求失败时单独显示失败并可重试，不显示成「无人报名」，也不阻断详情**——
      验证：断网（或 mock 名单失败）→ 详情照常、名单区块单独报错。
- [x] 6.4 实现**状态判定 → 报名入口可用性**（`activityJoinability`）：已取消 / 已下架 / 已结束 / 进行中 / 草稿 / 名额已满 → 说明原因并禁用；**我已报名**（名单里有我的 `userId`）→ 显示「你已报名」并禁用——
      验证：六种状态各手工验一遍（造数据或直接改库状态）。
- [x] 6.5 实现**内联报名表单**（设计稿 C05 的「安全与实名保护指引」区块）：紧急联系人姓名 + 电话两个输入框、免责协议勾选框；**进页时查 `GET /emergency-contacts/me`**，账号上已存 → 显示「将使用账号上已保存的紧急联系人」且**不要求重填、不回填明文**；没存 → 两项必填并标出缺哪项——
      验证：已存账号与未存账号各走一遍；只填一项时被拦下且指出缺哪项。
- [x] 6.6 实现底部固定 CTA「立即确认报名」：不勾协议 / 紧急联系人不合法 → **不提交**，就地提示并滚到表单对应位置；合法 → 提交 `POST /enrollments/activities/{id}`——
      验证：三条路径各验一遍（不勾协议、只填一项、正常提交）。
- [x] 6.7 实现报错的**逐码话术**（`enrollmentErrorMessage`）：10 个码各一句，未识别的码落兜底但仍可重试；**401 清登录态回授权页**；`VALIDATION_ERROR` **保留用户填的内容**——
      验证：手工造出重复报名 / 报名截止 / 名额已满 / 活动取消 / 活动下架 / 活动不存在各验一次。
- [x] 6.8 实现报名成功：展示**入队暗号**（优先用报名响应的 `secretCode`，没有再调 `GET /enrollments/{id}/secret-code` 兜底）、说明**团长联系方式尚未上线**（**不展示任何微信号或二维码**）、给履约提醒——
      验证：成功页里**搜不到微信号 / 二维码**。

## 7. 前端 · 底座联动（底部导航 + 登录落点）

- [x] 7.1 改 `apps/app/src/components/app-tabbar.vue`：加 `navigate` 事件（**跳转逻辑不进组件**），把「广场」项由 `disabled` 改为可点击；注释里写清「为什么现在还不能切原生 tabBar（4 项里只有 2 项有页面，等 `0008c`）」——
      验证：广场页点「AI找局」能跳；「发起 / 我的」点一下给明确提示。
- [x] 7.2 改 `apps/app/src/pages/index/index.vue` 与 `pages/auth/index.vue`：已登录 / 登录成功 → **活动广场页**——
      验证：冷启动与登录后都落到广场页。
- [x] 7.3 改 `apps/app/src/pages/discovery/index.vue`：结果卡片的「申请加入」**改为跳活动详情页**（不再提示「详情页即将上线」）——
      验证：找局页点卡片进的是详情页，且页面上不再出现「详情页即将上线」。
- [x] 7.4 改 `tests/e2e/c02-discovery.spec.ts`：加显式的 `gotoDiscovery()` helper（登录后先回找局页）——
      验证：`pnpm test:e2e` 里 `c02-discovery.spec.ts` 仍全绿。

## 8. 测试

- [x] 8.1 新写 `tests/e2e/c03-plaza-detail.spec.ts`：登录 → 落广场 → 看到活动 → 点进详情 → **区域可见** → **距离不可见** → 填紧急联系人 → 勾协议 → 报名成功 → 看到暗号 → **团长联系方式说明尚未上线**；
      并验「已下架 / 已取消的活动不出现」「失败态不显示成空」——
      验证：`pnpm test:e2e` 全绿；页面运行期无 `pageerror`。
- [x] 8.2 冒烟：登录 → `GET /activities`（含一个已取消的活动，确认广场不显示）→ `GET /activities/{id}`（已取消的那个，确认详情页显示「已取消」且报名入口置灰）→ `POST /enrollments/activities/{id}` 跑通一次成功 + 逐个跑 10 个错误码——
      验证：每条路径都有实际输出贴出来；**冒烟造的账号与活动记进演示脏数据清单**。

## 9. 文档

- [x] 9.1 更新 `docs/api/README.md`：补一句「C 端广场页 / 详情页用哪几个端点」的对照——
      验证：文档里写的端点与 `design.md` 的 Context 一致。
- [x] 9.2 更新 `apps/app/README.md`：新增两个页面与新增的 `src/utils/activity-view.ts`、`src/constants/activity-status.ts` 的说明——
      验证：目录树与仓库实际一致。
- [x] 9.3 更新 `docs/plan/roadmap.md` 模块总表第 10 行（已实现 + 摘要）——
      验证：行文与实际实现一致，**不夸大**（没做的写没做）。
- [x] 9.4 更新 `docs/handoff/README.md` 的「当前模块」段落 + 写本模块的交接单（`docs/handoff/`）——
      验证：交接单含「别改回去」清单（照抄设计稿的距离/履约率/成局次数、详情页不判状态、报名静默失败）。
- [x] 9.5 当场把踩到的坑记进 `docs/notes/pitfalls.md`（**事后补写会像编的**）——
      验证：至少记下「交接单说『评分契约里没有』，实际 `hostRatingAverage` 是有的」这一条。

## 10. 补数据源（验收后加的一轮 —— 跨层：契约 + API + 迁移）

> **为什么加这一组**：用户验收时要求「严格按照设计稿」。
> 逐条查完发现有几处**后端早就有数据、只是接口没返回**，还有两项需要新字段。
> 详见 design.md D12.4。

- [x] 10.1 契约加字段（**全是加法**）：`ActivitySchema` 加 `hostAvatarUrl` / `venueNotes` / `equipmentNotes`；`CreateActivitySchema` 加后两个；`ActivityParticipantSchema` 加 `creditScore` / `preferenceSubTags`——
      验证：`pnpm --filter @citybuddy/shared test` 全绿（54 条）；旧客户端不受影响。
- [x] 10.2 Prisma 加两列 + 迁移：`activities` 加 `venue_notes` / `equipment_notes`（**都可空**）——
      验证：`prisma migrate dev` 生成并应用 `20261119132553_add_activity_venue_and_equipment_notes`；**只加列、不动数据**。
- [x] 10.3 后端把数据带出来：活动查询 join `users.avatar_url`；名单查询 join `users.credit_score` / `preference_sub_tags`；发局请求接受那两个新字段——
      验证：`pnpm --filter @citybuddy/api test` 全绿（373 条，含 dto-drift 护栏）。
- [x] 10.4 重新生成 api-client：`pnpm codegen`——
      验证：`packages/api-client/src/generated/types.ts` 含新字段；`pnpm --filter @citybuddy/api-client build` 通过。
- [x] 10.5 前端接上：详情页的团长头像（有图用图、没图退首字徽章）、位置行副标题（`venueNotes`）、装备清单框（`equipmentNotes`）、席位信用分与偏好标签（`participantTrustLabel`）——
      验证：`pnpm --filter @citybuddy/app test` 全绿（157 条）；截图逐块对过设计稿。
- [x] 10.6 种子数据补上那两个字段（让演示能看到）——
      验证：`pnpm db:seed` 后 `GET /activities/00000000-0000-4000-8000-000000000001` 返回非空的 `venueNotes` / `equipmentNotes`。

## 11. 最后一轮验收修正

- [x] 11.1 「共2小时」只出现一次：日程安排右侧改成**设计稿原文**「轻松无压力节奏」——
      验证：截图里「共2小时」只在快速信息卡出现一次。
- [x] 11.2 「团长」/「局长」定为**团长**（PRD / 规格 / 后端全部叫团长）——
      验证：全仓搜「局长」只剩设计稿 mock 与一处旧架构文档。
- [x] 11.3 「安全警示」与「免责协议」换回**设计稿顺序**（警示在前、协议在后）——
      验证：截图逐块对过 C05。
- [x] 11.4 去掉按钮上方的**红色提示文案**，不能报名的原因写进**按钮文案**（`ctaText`）——
      验证：页面上不再有红字；禁用时按钮显示「活动已取消」这类原因。
- [x] 11.5 去掉底部「**在线问局**」按钮 ——
      ⚠️ `openspec/specs/enrollment/spec.md` 的「不提供平台内即时聊天」本来就写着
      「不出现平台内聊天入口」→ 去掉它才是**合规**，不是简化。

## 12. 分享活动 → 复制链接（验收后追加）

- [x] 12.1 详情页「分享活动」按钮改成**复制详情页链接** + toast「活动链接已复制」；
      H5 用 `#ifdef H5` 拼 `origin + pathname + "#" + 路由 + "?id="`，非 H5 端退化成复制活动名——
      验证：实测剪贴板内容是 `http://localhost:5173/#/pages/activity-detail/index?id=…`；
      另一个页面打开它 → 标题是「周六滨江羽毛球新手局」（闭环）。
- [x] 12.2 e2e 断言：点了分享 → 出现「活动链接已复制」，**不再出现「即将上线」**——
      验证：`tests/e2e/c03-plaza-detail.spec.ts` 新增用例。

## 13. 广场页顶部三处修正（验收后追加）

- [x] 13.1 去掉顶栏那个「一句话找搭子」**搜索胶囊**——
      它在设计稿里是「自然语言 + **语音**」的输入入口，语音本期不做；
      剩下的 placeholder **长得像输入框、点了却只是跳转** → 假输入框；
      而 Agent 卡就是同一个功能的入口 → 整块去掉——
      验证：e2e 断言页面上没有「一句话找搭子」，AI 找局入口是 Agent 卡。
- [x] 13.2 官方横幅的盾牌图标换成**浅绿描边**（`shieldLight`）——
      之前用深绿描边压在深绿圆底上几乎看不见——
      验证：截图里盾牌在深绿圆底上清晰可见。
- [x] 13.3 官方横幅**点了真跳转**（不是只弹提示）：标题取列表里第一个官方活动的
      **真实名字**，点击 → 跳那个活动的详情页（箭头 = 可进入）——
      验证：实测点横幅 → 跳到 `/pages/activity-detail/index?id=00000000-…-0001`，
      详情页标题与横幅一致；e2e 新增用例。

## 14. 找局结果的理由区 → 多行结构化理由（验收后追加）

- [x] 14.1 契约加 `matchReasons`（**可选**字段，加法）：`{ type: 'location'|'cost'|'preference'; text: string }[]`——
      验证：`packages/api-client/src/generated/types.ts` 里有它；旧客户端不受影响。
- [x] 14.2 后端加纯函数 `retrieval/match-reasons.ts`：位置（区域 + 同区/另一个区）·
      费用（人均 + 与意图预算的比较）· 偏好（类目吻合 / 新手包容 / AA制透明）——
      **不拼距离**（PRD：理由中不出现公里数）；每条 ≤ 40 字；没有数据的行不给——
      验证：`apps/api/test/match-reasons.spec.ts` 17 条全绿（含「不出现公里数」与「≤40 字」）。
- [x] 14.3 `discovery.service` 挂上理由：用户的偏好细分标签与偏好类目随 `userContext` 一起取——
      验证：实测返回「浦东 · 同区」「人均约 ¥40，在你的 ¥50 预算内」「活动标签：羽毛球 · 新手 · 周末」。
- [x] 14.4 C 端渲染多行（每行一个图标：位置 / 费用 / 偏好），
      **后端那句原文仍原样保留**在多行下面——
      验证：截图与设计稿同形；e2e 断言三行都在、且**理由里不出现公里数**。

## 15. 找局页标题区对齐设计稿 C03（验收后追加）

- [x] 15.1 标题前补**紫色 FILL 的 `auto_awesome` 星**（新增 `autoAwesomeSecondary.svg`，#712ae2）——
      验证：截图与设计稿同形。
- [x] 15.2 标题加 `tracking-tight`（`letter-spacing: -0.01em`）、副标题加 `tracking-wide`（`0.06em`）——
      验证：截图与设计稿同形。
- [x] 15.3 找局页顶栏**左侧**补 home 按钮（设计稿 C03 有，指向 activity-plaza）→ **真跳广场页**——
      验证：e2e 新增用例（点它 → URL 变成 `/pages/plaza/index`，页面上有「探索同城局」）。
- [x] 15.4 广场页 Agent 卡 badge 的星换成**浅绿版**（`autoAwesomeTertiary.svg`，#6ffbbe，与 badge 文字同色）——
      验证：截图与设计稿同形。

## 16. 找局页的背景与控件尺寸对齐设计稿 C03（验收后追加）

- [x] 16.1 环境光斑按设计稿改尺寸与位置（左上 176px / 右侧 192px），
      **不再用 `transform` 移位**（绝对定位负偏移会撑大可滚动区域，0008a-1 踩过）——
      验证：把设计稿 HTML 渲染出来与我们的 H5 **并排截图**比 → 标题区「左上淡紫 + 输入卡纯白」一致。
- [x] 16.2 「全城寻局」按钮按设计稿改尺寸（`px-5 py-2.5` + `label-md` → 高 ≈ 69rpx）——
      验证：并排截图里按钮大小一致。
- [x] 16.3 输入框高度按设计稿（`rows="3"` + `body-md` + `leading-relaxed` → ≈ 132rpx），
      输入卡底部补 `pt-1`——
      验证：并排截图里输入卡高度一致。

## 17. 找局页与底栏的观感修正（2026-11-20 追加）

> 全部为**纯前端观感**，不动契约、不动数据。判定过程见 `design.md` D12.11。

- [x] 17.1 标题区**删掉**上一轮加的白色渐变带（连负 margin 出血一起），回到设计稿「文字直接压在紫底上」——
      验证：`.intro` 里没有 `background`；截图里标题区与 D12.9 那张图一致。
- [x] 17.2 「让 AI 为你一键发起此局」补图标：用 `autoAwesomeSecondary`（星），**不用**设计稿源码写的 `magic_button`、不用 `✨` emoji——
      验证：页面里图标全部走 `constants/icons.ts` 的名字；`grep -rn "✨" apps/app/src` 为空。
- [x] 17.3 两处星星盒子放大到 **52rpx**（设计稿 20px 字体字形的墨迹观感），理由写进 CSS 注释——
      验证：注释里写明"SVG 只占 viewBox 的 ~73%"，防止下次按 20px 直译改回去。
- [x] 17.4 底栏「AI找局」**补非当前态图标**（`autoAwesomeMuted` 灰实心 + `iconActive` 主色实心）——
      验证：两态的 `path` 数据逐字符相同、只有 `fill` 不同（脚本比对过）；
      ⚠️ 中途的**空心版被用户否掉**（切 tab 时星星看着变形缩一圈）。
- [x] 17.5 **光斑的层叠修正**（本轮唯一的真 bug）：`.content { z-index: 0 }` + `.cb-glow { z-index: -1 }`，
      找局页与登录授权页各一份——
      验证：输入卡右上角不再被染紫、「重置」看得全；卡面回到设计稿的"干净的白"。

## Workflow follow-up

- 归档前自测：`pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e` 全绿，`openspec validate --all` 通过。
- 归档：`/opsx:archive 0008b-c-detail-and-plaza`（spec 增量合入 `openspec/specs/`）。
- 提交与合并：按 `harness/conventions/git.md` 走 Conventional Commits；
  分支 `feat/0008b-c-detail-and-plaza` → `main`。
