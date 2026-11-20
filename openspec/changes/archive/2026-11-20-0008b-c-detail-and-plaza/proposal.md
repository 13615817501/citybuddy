# Change：C 端详情与广场（0008b-c-detail-and-plaza）

> **模块**：roadmap 模块总表第 10 行（演示链路 ① 的最后一个 C 端模块）
> **能力域**：`c-end-plaza`（新建）、`c-end-activity-detail`（新建）
> **设计稿**：`docs/design/screens/c-end/02-plaza.html`（C02 广场）、
> `docs/design/screens/c-end/05-activity-detail.html`（C05 详情）
> **可归档最低条件**：详情页能报名；广场能浏览并跳详情；展示区域而非距离；已下架活动不显示
> **姊妹 change**：`0008a-1-c-base-and-auth`（C 端底座）、`0008a-2-c-discovery`（C 端 AI 找局页），均已归档

## Why

`0008a-2` 结束时，C 端**能登录、能说一句话找到匹配的局** —— 但**找到之后没地方去**：

```
apps/app/src/pages/
  auth/index.vue      ← 0008a-1（设计稿 C01）
  discovery/index.vue ← 0008a-2（设计稿 C03）
```

找局页的结果卡片上那个「申请加入」按钮，点了只会弹一句「详情页即将上线」（`0008a-2` 的 D9）。
**用户被带到了局面前，却看不到局的详情、也报不了名** —— MVP 闭环
「AI 匹配 → 看局 → 报名 → 线下见面 → 评价 → 信用分回流」**卡在第二步**。

而**后端这一段早就齐了**：`GET /activities/{id}`（详情，`0005a`）、
`GET /activities`（广场列表，`0005a`）、`POST /enrollments/activities/{id}`（报名，`0006a`）、
`GET /enrollments/activities/{id}`（同行名单，`0006a`）四个端点全部就绪，
`packages/api-client` 里连路径常量与 DTO 都生成好了 —— 前端**一个都没接**。
缺的不是能力，是**把能力露出来的那两页**。

这是 **12/01 投递口径的最后一个 C 端缺口**：roadmap 写明必绿模块是
`0003 + 0004a + 0005a + 0006a + 0008a-1 + 0008a-2`，本模块做完后
「登录 → 找局 → 看局 → 报名」整条演示链路才真正闭合。

同时它也是整个仓库里**设计稿与契约落差最集中的一页**：
C05 画了「距你 1.5km」「履约到场率 100%」「18 次成功成局」，
C02 画了「距离 1.2km」「履约信用 98」「近 1h 匹配成功 142 局」——
其中**大部分后端给不出来**。照抄 = 前端自己编数字 = 直接违反 PRD 的幻觉防护硬约束。
本模块的方案主体，就是**逐条处置这些落差**（先例见 `0008a-2` 的 design.md D2）。

## What Changes

- **NEW `c-end-plaza`**（C 端活动广场页，设计稿 C02）：
  - **浏览列表**：`GET /activities` 的分页结果，按开始时间排序，**上拉加载更多**。
  - **类目筛选**：按契约的 7 个类目出筛选胶囊（`category` 参数）。
  - **卡片展示区域**：城市与区（`city` / `district`），**不展示距离**。
  - **空 / 加载 / 失败 / 成功四态**：失败不显示成「没有活动」。
  - **跳详情**：点卡片进 `pages/activity-detail/index`。
  - **底部导航「广场」点亮**（`0008a-2` 的 D10 留的这一笔）。
- **NEW `c-end-activity-detail`**（C 端活动详情页，设计稿 C05）：
  - **详情展示**：封面、标题、类目、时间与时长、城市与区（**区域，不是距离**）、
    费用模式与人均参考、名额进度、团长（昵称 + 有效信用分 + 评价均分与条数）、
    活动描述、**同行名单**（昵称与头像，来自 `GET /enrollments/activities/{id}`）。
  - **状态处置**：`GET /activities/{id}` **不按状态过滤**，详情页**自己判断**
    「已下架 / 已取消 / 已结束 / 进行中」——不可报名时**禁用报名入口并说明原因**。
  - **报名交互**：免责协议必勾 + 紧急联系人（姓名与电话，**两者要么都填要么都不填**，
    都不填时复用账号上已保存的）；9 个报名错误码**逐个给独立话术**。
  - **报名成功**：展示**入队暗号**（`GET /enrollments/{id}/secret-code`），
    **团长联系方式明确说明尚未上线**（归 `0006b`，W4）。
- **登录后的落点改为活动广场页**（原为 AI 找局页）——
  设计稿 C02 的顶栏标题是「首页」、底部导航第一项是「广场」；
  广场页上有一个「去 AI 找局」入口通往找局页，链路不断。
- **MODIFIED `c-end-discovery`**（两条）：
  - **MODIFIED「尚未上线的入口给出明确说明」** —— 找局页结果卡片的「申请加入」
    **改为跳转到活动详情页**（不再提示「详情页即将上线」）。
  - **MODIFIED「底部导航只有已上线的入口可用」** —— 「广场」入口**由不可用改为可用**。
- **MODIFIED `c-end-entry`**（一条）：
  - **MODIFIED「用户以微信授权登录进入应用」** —— 登录后的落点
    **从 AI 找局页改为活动广场页**（设计稿 C02 的顶栏标题就是「首页」，
    底部导航第一项也是「广场」；广场页上有通往 AI 找局页的入口）。

### Out of Scope（本次不做）

- **团长联系方式 / 站内聊天** —— 归 `0006b`（W4）。PRD 明写「MVP 不做平台内即时聊天」。
  报名成功后只展示**入队暗号**（有端点），团长微信**不编**，明确说明尚未上线。
- **发局页与个人中心** —— 归 `0008c`。底部导航「发起 / 我的」仍置灰。
- **位置授权与真实距离** —— 契约里**没有距离维度**，「精确距离」在 `activity-discovery`
  规格里是 P1 升级路径。本期**不显示距离**（设计稿上的「距你 1.5km」不实现）。
- **团长的履约率与成局次数** —— `ActivityDto` **没有这两个字段**，本期不显示，
  **不靠改契约补**（理由见 `design.md` D2）。
- **详情页的日程时间轴与装备清单** —— 契约里**没有日程数组**，设计稿上的
  「19:00 集合 / 19:15 热身 / 20:30 合影」是画上去的，**不编**。
- **原生 tabBar** —— 底部导航继续用自定义组件：微信原生 tabBar 要求**每项对应一个已注册页面**，
  而「发起 / 我的」还没有页面（`0008c`）。→ 等 `0008c` 落地再评估（`0008a-2` 的 D10 已预告）。
- **实名认证** —— 设计稿信任卡那个「实名认证 · 信用担保」徽章：`users` 表**没有实名字段**，
  后端也**没有核验流程** → **不在本模块范围内**（平台级能力，要证件上传 + B 端核验）。
  徽章位改成**有数据的那一半**：官方活动显示「官方认证」（`isOfficial`）。
- **距离与日程的结构化字段** —— 「距你 1.5km」要位置授权（PRD 里是 P1 升级路径）；
  「三段时间轴」要团长录入（发局页归 `0008c`）→ 本期**不编**，
  日程区块用**真实时刻 + 团长写的说明**承载。
- **B 端页面** —— 归 `0007`。

## Capabilities

### New Capabilities

- `c-end-plaza` —— C 端活动广场页的可观察行为：列表浏览、类目筛选、
  卡片呈现的维度（**区域而非距离**）、跳转到详情、空/加载/失败/成功四态、
  底部导航的「广场」入口可用。
- `c-end-activity-detail` —— C 端活动详情页的可观察行为：详情各维度的呈现、
  不可报名状态的识别与说明、报名表单的两道硬门槛、报名的逐错误码话术、
  报名成功后的展示、入队暗号的取用。

### Modified Capabilities

- `c-end-discovery` —— 两条 MODIFIED：
  - **MODIFIED「尚未上线的入口给出明确说明」** —— 详情页已上线，
    找局页卡片上的「申请加入」**改为跳转到活动详情页**。
  - **MODIFIED「底部导航只有已上线的入口可用」** —— 「广场」入口**已上线，改为可点击**。
- `c-end-entry` —— 一条 MODIFIED：
  **MODIFIED「用户以微信授权登录进入应用」** —— 登录后的落点
  **从 AI 找局页改为活动广场页**。
- `activity-publishing` —— 一条 ADDED：
  **发局可填写场地设施说明与装备清单**（两个**可选**字段 `venueNotes` / `equipmentNotes`）。

> 规格增量见 [`specs/c-end-plaza/spec.md`](specs/c-end-plaza/spec.md)、
> [`specs/c-end-activity-detail/spec.md`](specs/c-end-activity-detail/spec.md)、
> [`specs/c-end-discovery/spec.md`](specs/c-end-discovery/spec.md)、
> [`specs/c-end-entry/spec.md`](specs/c-end-entry/spec.md)、
> [`specs/activity-publishing/spec.md`](specs/activity-publishing/spec.md)。

## Impact

- **受影响代码**（**跨层**：前端 + API + 契约 + 一次迁移）：
  - **新增**：`apps/app/src/pages/plaza/index.vue`（C02 广场页）、
    `apps/app/src/pages/activity-detail/index.vue`（C05 详情页）、
    `apps/app/src/api/activity.ts`（活动详情与报名人名单）、
    `apps/app/src/api/enrollment.ts`（报名与入队暗号）。
  - **新增**：`apps/app/src/utils/activity-view.ts`（详情与广场的展示层纯函数：
    状态判定、区域文案、名额进度、费用文案、**9 个报名错误码的话术表**）。
  - **改**：`apps/app/src/pages.json`（注册两个页面）、
    `apps/app/src/constants/icons.ts`（新增图标）、
    `apps/app/src/constants/activity-status.ts`（**新建**：活动状态中文名，前端唯一一份）、
    `apps/app/src/components/app-tabbar.vue`（「广场」项由禁用改为可点击）、
    `apps/app/src/components/activity-card.vue`（补区域行；卡片仍与找局页共用）、
    `apps/app/src/pages/index/index.vue`（已登录 → 广场页）、
    `apps/app/src/pages/auth/index.vue`（登录成功 → 广场页）、
    `apps/app/src/pages/discovery/index.vue`（「申请加入」改为跳详情）、
    `apps/app/src/api/discovery.ts`（复用列表端点，或把列表调用移到新的 api 文件）。
  - **改**：`packages/api-client/src/index.ts` 的 `paths` —— 补
    `emergencyContactsMe`（`GET /emergency-contacts/me`，用于判断账号上是否已存紧急联系人）。
    ⚠️ 该端点**后端早已存在**，只是路径常量没进清单；`src/generated/**` **不动**，
    类型 `EmergencyContactDto` 已在生成物里。
  - **改**（**验收后补的一轮**，把设计稿对上）：
    - `packages/shared/src/contracts/activity.ts`：`ActivitySchema` 加 `hostAvatarUrl` /
      `venueNotes` / `equipmentNotes`；`CreateActivitySchema` 加后两个（**都可选**）。
    - `packages/shared/src/contracts/enrollment.ts`：`ActivityParticipantSchema` 加
      `creditScore` / `preferenceSubTags`。
    - `apps/api/prisma/schema.prisma`：`activities` 加 `venue_notes` / `equipment_notes`（**都可空**）。
    - `apps/api/src/modules/activity/**`：DTO、查询、映射。
    - `apps/api/src/modules/enrollment/**`：名单查询多带两个字段。
    - 一次迁移：`20261119132553_add_activity_venue_and_equipment_notes`（**只加两列，不动数据**）。
    - `packages/api-client/src/generated/**`：随 `pnpm codegen` 重新生成。
- **受影响端**：C 端（`apps/app`）**一个端**（后端只是把**已有的数据**带出来）。
- **跨端契约变更**：**有，但是加法**（不破坏兼容）：
  `ActivitySchema` 与 `ActivityParticipantSchema` 各加**可选**字段；
  `CreateActivitySchema` 加两个**可选**字段 → 旧客户端不受影响。
  设计稿上**仍然没有**的维度（距离、履约率、成局次数、结构化日程）
  一律**不靠改契约补**，而是**不显示**（`design.md` D2 有逐条清单）。
- **数据库变更**：**一次加列迁移**（两个可空列，不改已有数据、不回填）。
- **文档变更**：`docs/api/README.md`（补一句「C 端详情页与广场页用这几个端点」的对照）、
  `docs/plan/roadmap.md`（模块总表第 10 行改成已归档）、
  `apps/app/README.md`（页面与目录说明）、
  `docs/notes/pitfalls.md`（当场记坑）。
- **依赖**：`apps/app` **不加新依赖**。

## Risks

| 风险                                                | 影响                                 | 缓解                                                                    |
| --------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------- |
| 照抄设计稿 → 前端自己编距离、履约率、成局次数、日程 | 直接违反 PRD 的幻觉防护硬约束        | **逐条处置清单**（`design.md` D2）；缺维度就**不显示**                  |
| 详情页不判断状态 → 已下架 / 已取消的活动仍能报名    | 用户报名了一个不存在的局             | 详情页**自己判断状态**并禁用报名入口（后端**不按状态过滤**）            |
| 报名失败只弹一句「报名失败」                        | 用户不知道为什么，不知道下一步做什么 | 9 个错误码**逐个给独立话术**（`design.md` D6）                          |
| 报名表单把「紧急联系人可省略」做成「必填」          | 账号上已存过联系人的人被逼重填       | **先查账号上的已存联系人**；有就别逼用户重填                            |
| 广场列表与详情页两处各写一套过滤口径                | 后端口径一变，前端悄悄漏出下架活动   | 过滤口径抽成**同一个纯函数**，两处共用                                  |
| 底部导航点亮「广场」后，「发起 / 我的」仍置灰       | 演示时看起来像没做完                 | 置灰是**诚实**的（那两个页面归 `0008c`）；点一下给明确提示              |
| 报名成功后展示不了团长联系方式                      | 用户报完名不知道找谁                 | 展示**入队暗号**（有端点）；团长联系方式明确说明**尚未上线**（`0006b`） |
