# Change：C 端底座与授权登录（0008a-1-c-base-and-auth）

> **模块**：`0008a` 的**前半段** —— 后端的债 + 前端底座 + C 端入口页（设计稿 C01）
> **能力域**：`c-end-entry`（新）+ `account-and-identity`（改：偏好与常住区域可更新、区域列表可获取）
> **排期**：W3（roadmap 模块总表第 8 行；**12/01 投递口径必须绿的五个模块之一**）
> **设计稿**：`docs/design/screens/c-end/01-wechat-auth-preferences.html`（C01）
> **可归档最低条件**：H5 能跑通授权登录，能保存常住区与偏好
> **姊妹 change**：`0008a-2-c-discovery`（C 端 AI 找局页，设计稿 C03）
>
> ⚠️ **本 change 是从 `0008a-c-auth-and-discovery` 拆出来的** ——
> 原方案实测拆下来 **≈ 4.1 人日**，超出「单模块 ≤ 2.5 天」的上限（roadmap 第 128 行）。
> 拆分决定与理由见 [`design.md`](design.md) D0。

## Why

后端到 `0006c` 为止已经攒齐了「登录 → 找局」的**全部零件**：微信授权登录换令牌（`0004a`）、
自然语言找局与可解释理由（`0003`）、评价与信用分回流排序（`0006c`）。
但 `apps/app` 里**只有一个占位页** —— 零件都在，人看不到：

```
apps/app/src/pages/index/index.vue
  <text class="placeholder">CityBuddy C 端 —— 待实现</text>
```

这是 **12/01 投递口径的硬缺口**：roadmap 第 44 行写明「12/01 前可用 14 个工作日」，
必绿模块是 `0003 + 0004a + 0005a + 0006a + 0008a = 11.1 人日`，
前四个都已归档，**只剩本模块这一个纯前端模块没做**。
后端再完善也变不出「能点的东西」。

而这个模块不是「照着设计稿画一个页面」那么简单 —— 开工前查代码查出**三处落差**，
它们决定了这个模块的真实工作量，也决定了它**不能是纯前端**：

1. **「选常住区」没有区划列表可选**。
   `apps/api/src/common/geo/districts.ts` 里那份 GB/T 2260 字典（上海 + 16 区）躺在后端，
   文件末尾第 18 行自己写着「前端不需要这份字典：……『选常住区』的区列表由 API 的
   `GET /geo/districts` 提供」—— **而这个接口从来不存在**。
   全仓库搜下来，`GET /geo/districts` 是**一句注释里的承诺**，代码里没有。
2. **「用户后续可自行修改常住区」是规格里的承诺，实现里没有**。
   `openspec/specs/account-and-identity/spec.md` 的「首次建号时写入偏好标签与常住区域」
   里明写着场景「未提交常住区域 → 账号中的常住区域取平台的默认城市，**用户后续可自行修改**」。
   而 `AuthService.loginWithWechat()` 的 upsert **只在 `create` 分支写** `preferenceTags` /
   `homeCityCode` / `homeDistrictCode` —— **回访登录（`update` 分支）一个字段都不写**。
   这不是「缺一个功能」，是**静默丢弃**：用户在授权页选了常住区，
   系统收下了、没报错、也没生效。本机 `WECHAT_DEV_CODE` 固定
   （同一个码恒定映射到同一个账号），所以**演示时第二次登录就会撞上它** ——
   用户当场看到自己选的东西没生效。
3. **前端的依赖与工程底座还没铺**：`apps/app/package.json` 里既没有 `@citybuddy/api-client`
   也没有 `@citybuddy/shared`；`src/api/client.ts` 是**空骨架**（「没有具体业务接口」）；
   `src/pages.json` 里挂着一个**只有一格的 `tabBar`**（微信小程序原生 tabBar 要求 2–5 项，
   一项会挂）。

本 change 的存在意义：**把「授权登录」这条链路端到端接上** ——
后端补上区划接口、修掉静默丢弃的 Bug；前端把底座铺好、把 C01 授权页做出来，
让「登录 → 选常住区与偏好 → 保存成功」这条路径**在 H5 上真能走通**。

## What Changes

- **NEW `c-end-entry`**（C 端入口，设计稿 C01）：
  - **授权登录页**：偏好标签多选（设计稿 13 个细分标签 → 契约 8 个类目，映射表用
    `packages/shared` 已有的 `C01_PREFERENCE_TAG_MAP`，**前端不自己造一份**）、
    **常住区选择**（先列可选区域再选）、微信一键授权、隐私协议勾选。
  - **登录态**：令牌与用户概要落本地存储；再次进入应用恢复登录态；
    已登录时进偏好设置页看到的是**已保存的偏好与常住区**，可改可存。
  - **四态齐全**：加载 / 空 / 错误 / 成功；失败与「没有数据」分开。
- **MODIFIED `account-and-identity`**（两条 ADDED）：
  - **ADDED「用户可更新偏好标签与常住区域」**：
    ① 修掉 `AuthService` 回访登录静默丢弃的 Bug（登录时提交的偏好与常住区域**总是**生效）；
    ② 新增 `PUT /users/me/preferences`，让**已登录**的用户在偏好设置页直接保存
    （不必为了改设置重新走一遍授权登录）。
  - **ADDED「提供可选择的常住区域列表」** —— 新增 `GET /geo/districts`，
    兑现 `districts.ts` 里那句「由 API 的 `GET /geo/districts` 提供」的承诺，
    让 C 端不必在前端复制一份区划字典。
- **错误码新增**：`PREFERENCE_TAG_INVALID`（422）—— 偏好标签不在约定集合内时，
  更新偏好被拒绝（**拒绝而不是静默丢弃**：用户明确勾选的东西被丢掉会让人以为选上了）。
- **`apps/app` 工程底座**：加 `@citybuddy/api-client` / `@citybuddy/shared` 依赖、
  请求层接上登录态、按领域拆 `src/api/*`、页面注册（`pages.json`）、
  去掉只放一格的原生 `tabBar`、`vite` 的 `envDir` 指到仓库根（否则 `VITE_*` 读不到）。

### Out of Scope（本次不做）

- **AI 找局页（设计稿 C03）** —— 归姊妹 change **`0008a-2-c-discovery`**。
  本次**不做**找局请求、不做结果卡片、不做意图胶囊、不做降级提示。
- **活动广场页 / 活动详情页 / 发局页 / 个人中心** —— 归 `0008b` / `0008c`。
- **游客模式（不登录也能逛）** —— 设计稿 C01 有「暂不登录，以游客身份先去逛逛活动广场」，
  但广场页归 `0008b`；且 `POST /discovery` **需要鉴权**，本期**不放行**
  （理由见 `design.md` D4）。设计稿里的游客入口本期不出现。
- **手机号授权与绑定** —— 微信 `code2session` 不返回手机号，
  拿手机号要走小程序单独授权接口（需资质）；本期不采集手机号。
- **C01 那 4 个「时间与准则」标签落库** —— 见 `design.md` D3：本期**不落** `preferenceTags`
  （它们不是活动类别，塞进去会污染画像语义）。**「拼进初始检索词」那一步在 `0008a-2`** ——
  本次只做到「勾选结果留在本地、不进画像」。
- **B 端页面** —— 归 `0007`。

## Capabilities

### New Capabilities

- `c-end-entry` —— C 端入口：授权登录、偏好与常住区域的选择与保存、登录态的记住与恢复
  （对应设计稿 C01）。

### Modified Capabilities

- `account-and-identity` —— 两条增量：
  1. **ADDED「用户可更新偏好标签与常住区域」**：
     补上「用户后续可自行修改」的落点（今天只有建号时写入，回访登录还会静默丢弃）。
  2. **ADDED「提供可选择的常住区域列表」**：
     让「选常住区」有数据来源，且区划字典**只有一份**（后端那份）。

> 规格增量见 [`specs/c-end-entry/spec.md`](specs/c-end-entry/spec.md)、
> [`specs/account-and-identity/spec.md`](specs/account-and-identity/spec.md)。

## Impact

- **受影响代码**：
  - **前端（主战场）**：`apps/app/src/` —— `pages/auth/`（C01）、`pages/index/`（启动重定向）、
    `api/{client,auth,geo,user}.ts`、`stores/user.ts`、组件、`pages.json`、
    `styles/`（设计 token）、`vite.config.ts`、`package.json`。
  - **后端（三处）**：`apps/api/src/modules/geo/`（新增，只读字典）+
    `apps/api/src/modules/auth/auth.service.ts`（**修 update 分支静默丢弃**）+
    `apps/api/src/modules/user/`（新增「更新我的偏好」）。
- **受影响端**：C 端（`apps/app`，主）+ 业务后端（`apps/api`，两个端点 + 一个 Bug 修复）。
- **跨端契约变更**（**纯新增，无破坏性** —— 旧客户端忽略未知字段即可）：
  - 新增 `UpdatePreferencesRequestSchema`（偏好标签 + 常住城市/区域编码）；
  - 新增 `AdministrativeDivisionSchema` / `AdministrativeDivisionListSchema`（区划字典）；
  - `ErrorCode` 新增 `PREFERENCE_TAG_INVALID`。
  - 改完必须跑 `pnpm codegen` 重新生成 `packages/api-client`（**禁止手改生成物**）。
- **数据库变更**：**无** —— 偏好标签与常住区域**已经在 `users` 表上**
  （`0004a` 建号时写入的），本次只是让它们**能改**。**无 schema 变更、无迁移。**
- **文档变更**：
  `docs/api/README.md`（两个新端点 + 错误码表）、
  `docs/plan/roadmap.md`（模块总表第 8 行改成两个 change；第 129 行「已知超限」；
  第 279 行「纯前端」的标注）、
  `apps/app/README.md`（目录与页面说明）、
  `.env.example`（前端用的开发码变量）、`docs/notes/pitfalls.md`（当场记坑）。

## Risks

| 风险                                                        | 影响                                                          | 缓解                                                                                                     |
| ----------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 「纯前端」标签名不副实 —— 本模块要动后端                    | roadmap 第 279 行写的是「纯前端」，实现与之不符，面试时说不清 | **在 roadmap 上如实标注**：本模块 = 前端为主 + 两个后端口子 + 一个 Bug 修复；`design.md` D1 有取舍与理由 |
| 回访登录静默丢弃（`upsert` 的 `update` 分支不写偏好与区域） | 演示当天当场翻车：用户选了常住区，匹配还是全城                | **修根因**：登录时提交的偏好与区域**总是**生效；单测钉住「回访登录后偏好与区域确实被更新」               |
| 修 `update` 分支会影响 `0004a` 已归档的设计决策             | 与 `0004a` 的 design.md「update 分支只写资料」相矛盾          | **在 design.md D2 里写清为什么改**（静默丢弃是 Bug 不是设计），并在交接单「别改回去」里留一条            |
| 前端复制一份区划字典                                        | 两份字典会漂移（「临港」归 `310115` 这类约定会丢）            | 区划列表**只从接口取**；前端不写死任何区名                                                               |
| 设计稿的 13 个细分标签 vs 契约的 8 个类目                   | 映射错了会提交非法值 → 422                                    | 映射表**用 shared 已有的 `C01_PREFERENCE_TAG_MAP`**（唯一事实源），前端只读不算                          |
| 本机 `WECHAT_DEV_CODE` 固定 → 演示账号总是「回访」          | 首次授权的建号路径在演示里走不到                              | 演示前用**新的授权码**造一个新账号（后端支持「同前缀不同码 = 不同身份」）；`design.md` D5 有操作步骤     |
| 微信小程序原生 `tabBar` 放不下一个入口                      | 小程序端构建/运行异常                                         | 本期**不用原生 tabBar**，用设计稿里的自定义底部导航（只有一个入口可用，其余置灰）                        |
| 本 change 独立归档时**没有找局页可跳**                      | 登录成功后落到哪里要有交代                                    | 登录成功后落到**偏好设置页的「已登录」态**（能看到已保存的偏好与常住区），找局页由 `0008a-2` 接上        |
