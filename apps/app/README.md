# @citybuddy/app — C 端（uni-app + Vue 3）

跨端：微信小程序 / 支付宝小程序 / H5 / App。

> **当前状态**：C 端入口已实现（`0008a-1-c-base-and-auth`）——
> 授权登录与偏好设置页（设计稿 C01）、区划选择、偏好与常住区域保存。
> 找局页（设计稿 C03）归 `0008a-2-c-discovery`。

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
│  └─ user.ts          我的资料 / 更新偏好与常住区域
├─ stores/user.ts      Pinia：令牌、用户资料、退出登录
├─ constants/
│  ├─ preference-groups.ts  偏好分组与映射（**映射表来自 @citybuddy/shared**）
│  └─ icons.ts               图标清单（名字 → `static/icons/` 下的路径）
├─ components/
│  ├─ district-picker.vue   常住区字段（卡片内）
│  └─ district-sheet.vue    常住区底部弹层（**必须挂在页面根级**）
├─ static/icons/       图标资源（**从设计稿提取 / 生成的 SVG**，见下）
├─ styles/
│  ├─ tokens.scss      设计 token（色板 / 圆角 / 字号 / 间距）
│  └─ common.scss      原子样式（玻璃面 / 渐变 / 胶囊标签）
└─ pages/
   ├─ index/index.vue  入口（只做重定向）
   └─ auth/index.vue   授权登录与偏好设置（设计稿 C01）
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
5. 触控目标 ≥ 44×44（88rpx）。
6. 外部数据先用 `packages/shared` 的 Zod schema 校验再用。
7. localStorage 只存 token 与用户概要。
8. **接口类型一律从 `@citybuddy/api-client` 取**（codegen 生成），前端不手写。
9. **偏好标签的映射表只在 `@citybuddy/shared` 里**（`C01_PREFERENCE_TAG_MAP`），
   前端只读不算 —— 写一份就会漂。
10. **玻璃容器（`backdrop-filter`）里不能放 `position: fixed` 的弹层** ——
    毛玻璃会创建包含块，把 fixed 关在容器里（见 `district-sheet.vue` 的注释）。
11. 交互先定规格：走 `/opsx:propose` → `/opsx:apply`，别直接开写页面。

## 端到端

```bash
pnpm --filter @citybuddy/app dev:h5   # 另开一个终端
pnpm --filter @citybuddy/api dev      # 或 node dist/apps/api/src/main.js
pnpm test:e2e                         # tests/e2e/c01-auth.spec.ts
```

`c01-auth.spec.ts` 验证的是**真链路**：区划列表来自接口、偏好提交的是类目、
令牌带在请求头上、**回访登录真的更新了偏好与常住区**（那个静默丢弃的 Bug 的护栏）。
