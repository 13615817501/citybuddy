# @citybuddy/app — C 端（uni-app + Vue 3）

跨端：微信小程序 / 支付宝小程序 / H5 / App。

> **当前状态**：C 端入口、找局页、**广场页与详情页**已实现
> （`0008a-1` + `0008a-2` + `0008b-c-detail-and-plaza`）——
> 授权登录与偏好设置页（设计稿 C01）、区划选择、偏好与常住区域保存、
> **AI 智能寻局页（设计稿 C03）**：自然语言找局、意图回显、结果卡片与理由、
> 降级可见、空结果引导、转普通条件筛选；
> **活动广场页（设计稿 C02）**：浏览、类目筛选、跳详情；
> **活动详情页（设计稿 C05）**：详情、同行席位、**报名**（免责协议 + 紧急联系人两道硬门槛）。
> 登录后**落在广场页**（设计稿 C02 的「首页」）；找局页从底部导航进，
> 偏好设置从找局页顶栏的「设置」入口进。

## 目录

```
src/
├─ main.ts             应用入口
├─ App.vue             全局样式（设计 token + 原子样式）+ 启动恢复登录态
├─ pages.json          ★ 页面注册表（新增页面必须在这里注册）
├─ manifest.json       平台配置
├─ api/
│  ├─ client.ts        请求封装（baseURL / 鉴权头 / 错误 / 401 判定）
│  ├─ auth.ts          微信授权登录
│  ├─ geo.ts           行政区划列表（选常住区）
│  ├─ user.ts          我的资料 / 更新偏好与常住区域
│  ├─ discovery.ts     AI 找局（POST /discovery）+ 普通条件筛选（GET /activities）
│  ├─ activity.ts      活动详情 + 发局 + 封面图直传地址 + AI 帮写 + 团长联系方式
│  ├─ enrollment.ts    报名（POST）+ 同行名单（GET）
│  ├─ report.ts        提交举报（**只有提交，没有查询** —— 举报列表只对运营开放）
│  └─ emergency-contact.ts 本人已存的紧急联系人（**404 = 没存过，不是失败**）
├─ stores/user.ts      Pinia：令牌、用户资料、退出登录
├─ constants/
│  ├─ preference-groups.ts  偏好分组与映射（**映射表来自 @citybuddy/shared**）
│  ├─ activity-categories.ts 活动类目的中文名（**前端只有这一份**）
│  ├─ activity-status.ts     活动状态中文名（**前端只有这一份**）
│  ├─ placeholders.ts        占位图地址（封面图为空/加载失败时用）
│  └─ icons.ts               图标清单（名字 → `static/icons/` 下的路径）
├─ components/
│  ├─ district-picker.vue   常住区字段（卡片内）
│  ├─ district-sheet.vue    常住区底部弹层（**必须挂在页面根级**）
│  ├─ activity-card.vue     找局结果卡片（**设计稿 C03**，**只渲染后端给的数据**）
│  ├─ plaza-card.vue        广场页活动卡片（**设计稿 C02** —— 与 C03 的卡片是两个设计，故分两个组件）
│  └─ app-tabbar.vue        自定义底部导航（**不用原生 tabBar**）
├─ utils/
│  ├─ initial-query.ts      初始检索词（**只取服务端的细分标签**）
│  ├─ discovery-intent.ts   意图回显（**只渲染后端给了的维度**）
│  ├─ discovery-view.ts     找局卡片文案格式化 + 页面状态判定
│  ├─ activity-view.ts      广场/详情/发局页文案与状态判定（**状态口径、10 个报名错误码话术、发局逐码话术**）
│  └─ upload.ts             封面图**直传对象存储**（跨端读文件 + PUT）
├─ static/icons/       图标资源（**从设计稿提取 / 生成的 SVG**，见下）
├─ static/placeholders/ 占位图（活动封面图没有时用的默认图）
├─ styles/
│  ├─ tokens.scss      设计 token（色板 / 圆角 / 字号 / **行高** / 间距）
│  └─ common.scss      原子样式（玻璃面 / 渐变 / 胶囊标签）
└─ pages/
   ├─ index/index.vue     入口（只做重定向：已登录 → 广场页；未登录 → 授权页）
   ├─ auth/index.vue      授权登录与偏好设置（设计稿 C01）
   ├─ discovery/index.vue AI 智能寻局（设计稿 C03）
   ├─ plaza/index.vue     活动广场（设计稿 C02）
   ├─ activity-detail/index.vue 活动详情与报名（设计稿 C05）
   └─ create/index.vue     发起活动（设计稿 C04）
```

## 图标资源

图标**不是随手画的** —— 规则见
[`harness/conventions/frontend-ui-conventions.md`](../../harness/conventions/frontend-ui-conventions.md)：
**① 优先从设计稿提取 → ② 没有切图就生成干净 SVG → ③ 仅极简几何允许纯 CSS**，
**严禁用 div + 伪元素拼图标**。

```bash
pnpm icons:extract    # 从设计稿 .html 提取 inline <svg> → src/static/icons/
pnpm icons:generate   # 生成没有现成切图的图标 → src/static/icons/
```

页面通过 `constants/icons.ts` 的**名字**引用（不写裸路径）：

```vue
<image class="ic" :src="iconUrl('tune')" mode="aspectFit" />
```

⚠️ **为什么是文件而不是页面里的内联 `<svg>`**：微信小程序**不支持 `<svg>` 标签**
（只在 `<image>` 里支持 svg 文件），而 H5 与小程序要跑同一套代码。
这是对「内联」的平台适配，**不是**降级成 CSS 拼图。

## 命令

```bash
pnpm --filter @citybuddy/app dev:h5            # H5
pnpm --filter @citybuddy/app dev:mp-weixin     # 微信小程序
pnpm --filter @citybuddy/app build:h5
pnpm --filter @citybuddy/app build:mp-weixin
pnpm --filter @citybuddy/app typecheck
pnpm --filter @citybuddy/app test              # vitest
```

## 本地跑起来（演示前照这个顺序）

```bash
# ① 起 API（3000）
cd apps/api && node dist/apps/api/src/main.js

# ② 起 H5（5173）
pnpm --filter @citybuddy/app dev:h5

# ③ 打开 http://localhost:5173
```

**登录怎么走**：本机 `WECHAT_APP_ID` / `WECHAT_APP_SECRET` 是空的 → 真微信授权必然 503，
所以 C 端在**非生产环境**用 `VITE_WECHAT_DEV_CODE`（根 `.env`）换一个开发码交给后端。
后端把「以 `WECHAT_DEV_CODE` 开头的码」放行，并**恒定**映射到同一个账号 →
**同一个安装每次登录都是同一个账号**（回访登录成立）。
⚠️ 生产环境前端与后端**都**禁用这条路（真正的边界在后端：生产完全忽略开发码）。

## 环境变量

| 变量                   | 作用                                                                         |
| ---------------------- | ---------------------------------------------------------------------------- |
| `VITE_API_BASE_URL`    | 后端地址。**H5 开发走 `/api/v1` 相对路径 + Vite 代理**；小程序端需要绝对地址 |
| `VITE_APP_ENV`         | `development` / `production`（决定开发码能不能用）                           |
| `VITE_WECHAT_DEV_CODE` | 开发期固定授权码前缀，**生产必须留空**                                       |

> ⚠️ `vite.config.ts` 里 **`envDir` 指向仓库根** —— 不设的话 Vite 只读
> `apps/app/.env*`，根 `.env` 里的 `VITE_*` 根本读不到，
> 小程序端会拿到相对路径 `/api/v1`（必然失败）。

## 实现时的约定

1. **页面必须在 `pages.json` 注册**，否则不生效。
2. **不用 `window` / `document`**（非 H5 端不存在）；需要时用条件编译 `#ifdef`。
3. 组件不写请求逻辑——走 `@/api/client`，按领域加 `xxxApi`。
4. **四态齐全**：加载 / 空 / 错误 / 成功。**失败与「没有数据」必须分开**。
   ⚠️ 找局页还多一态「**还没搜过**」（`idle`）—— 用户刚进页面就显示
   「没有符合条件的活动」是**假消息**。
5. 触控目标 ≥ 44×44（88rpx）。
6. 外部数据先用 `packages/shared` 的 Zod schema 校验再用。
7. localStorage 只存 token 与用户概要。
8. **接口类型一律从 `@citybuddy/api-client` 取**（codegen 生成），前端不手写。
9. **偏好标签的映射表只在 `@citybuddy/shared` 里**（`C01_PREFERENCE_TAG_MAP`），
   前端只读不算 —— 写一份就会漂。
10. **玻璃容器（`backdrop-filter`）里不能放 `position: fixed` 的弹层** ——
    毛玻璃会创建包含块，把 fixed 关在容器里（见 `district-sheet.vue` 的注释）。
11. 交互先定规格：走 `/opsx:propose` → `/opsx:apply`，别直接开写页面。
12. ⚠️ **发请求前把空值参数剔掉** —— `uni.request` 会把 `undefined` 序列化成
    字符串 `"undefined"`，后端带正则校验的字段（如 `date`）直接 422
    （见 `utils/discovery-view.ts` 的 `activityFilterParams`）。
13. ⚠️ **页面上显示的每个数字都要能追溯到后端返回的数据** ——
    后端没给的维度（距离 / 难度 / 履约率 / 成局次数）**一律不显示**，
    不靠前端估算、不靠改契约补（见 design.md D2）。
    ⚠️ **「展示区域」不是「展示距离」** —— 区域取 `city` / `district` / `address`，
    距离**契约里没有**，前端算出来的是前端自己编的。
14. ⚠️ **图片必须有设计过的兜底**：封面图为空、或图片加载失败（`@error`）时，
    落到 `static/placeholders/` 里的占位图 ——
    **不能留白**（看着像没渲染）、**不能是灰底**、**更不能是破图图标**
    （微信小程序端根本没有那个图标，只有一个空框）。
15. ⚠️ **两个页面的卡片是两个组件** —— 设计稿 C02 与 C03 的卡片**本来就是两个设计**
    （C02 有区域 pill / 团长压封面 / 名额进度条；C03 有契合度胶囊 / 匹配理由区），
    硬合成一张，两边都不像设计稿（见 `design.md` 的 D8.2 / D12.2）。
16. ⚠️ **字号与行高成对**：设计稿的 Tailwind `fontSize` 每项都是
    `[字号, { lineHeight }]` —— 行高是**排版的一部分**，用 `tokens.scss` 的
    `--cb-lh-*`（如 `body-sm` = 12px/16px = 23rpx/31rpx）。
    **行高小于字号**会让两行字挤在一起（用户验收时踩过）。

## 端到端

```bash
pnpm --filter @citybuddy/app dev:h5   # 另开一个终端
pnpm --filter @citybuddy/api dev      # 或 node dist/apps/api/src/main.js
pnpm test:e2e                         # tests/e2e/{c01-auth,c02-discovery,c03-plaza-detail}.spec.ts
```

`c01-auth.spec.ts` 验证的是**真链路**：区划列表来自接口、偏好提交的是类目、
令牌带在请求头上、**回访登录真的更新了偏好与常住区**（那个静默丢弃的 Bug 的护栏）。

`c02-discovery.spec.ts` 验证找局页：登录后落到找局页、
**初始检索词只取服务端的细分标签（勾 1 个不摊成 4 个）**、
结果带契合度与匹配理由、意图回显只显示有数据的维度、
降级要看得见、「转为筛选」切过去后不显示契合度与理由、
尚未上线的入口点了有明确提示。

`c03-plaza-detail.spec.ts` 验证广场与详情：登录后**落在广场页**、
列表展示**区域而非距离**、**已下架 / 已取消 / 已结束的活动不显示**、
失败态**不显示成「没有活动」**；详情页不展示距离 / 履约率 / 成局次数，
**不勾免责协议与紧急联系人不全都拦在提交之前**，报名成功能看到**集合特征与指引**
（团长自填的集合特征 + 活动时间与集合地点；团长没写时显示占位说明，**不编造**），
且**明确说明当前无法通过平台联系团长**。
