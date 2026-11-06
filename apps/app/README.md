# @citybuddy/app — C 端（uni-app + Vue 3）

跨端：微信小程序 / 支付宝小程序 / H5 / App。

> **当前状态：空骨架。** 只有构建配置、通用请求封装与一个占位页，
> 业务功能按 PRD（[`docs/product/prd.md`](../../docs/product/prd.md)）逐步实现。

## 目录

```
src/
├─ main.ts         应用入口
├─ App.vue         全局样式 + 启动逻辑
├─ pages.json      ★ 页面注册表（新增页面必须在这里注册）
├─ manifest.json   平台配置
├─ api/client.ts   请求封装（统一 baseURL / 错误 / 鉴权）—— 目前只有通用能力
├─ stores/         Pinia 状态（user：token 与用户概要）
├─ components/     组件（空）
└─ pages/          页面（目前只有占位页 pages/index/index）
```

## 命令

```bash
pnpm --filter @citybuddy/app dev:h5            # H5
pnpm --filter @citybuddy/app dev:mp-weixin     # 微信小程序
pnpm --filter @citybuddy/app build:h5
pnpm --filter @citybuddy/app typecheck
```

## 实现时的约定

1. **页面必须在 `pages.json` 注册**，否则不生效。
2. **不用 `window` / `document`**（非 H5 端不存在）；需要时用条件编译 `#ifdef`。
3. 组件不写请求逻辑——走 `@/api/client`，按领域加 `xxxApi`。
4. **四态齐全**：加载 / 空 / 错误 / 成功。
5. 触控目标 ≥ 44×44（88rpx）。
6. 外部数据先用 `packages/shared` 的 Zod schema 校验再用。
7. localStorage 只存 token 与用户概要。
8. 交互先定规格：走 `/opsx:propose` → `/opsx:apply`，别直接开写页面。
