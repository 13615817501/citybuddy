# @citybuddy/admin — B 端后台（Next.js 15）

运营、风控、数据看板。桌面端。UI 按 `docs/design/screens/b-end/` 设计稿还原
（登录 B01 · 看板/骨架 B02 · 活动审核 B03 · 信用纠偏 B05；举报处理与敏感词库
无独立稿，套用同一套设计语言）。

## 启动与登录

```bash
pnpm dev:admin        # http://localhost:3001（依赖 API 在 3000 端口）
```

**登录凭证**（来自 `pnpm db:seed` 的演示运营账号，与设计稿 B01 示例一致）：

- 账号：`haolin.lin@citybuddy.internal`
- 密码：`CityBuddy#Enterprise`

> ⚠️ 这是**开发演示凭证**（seed 里明文写着、设计稿里也印着）——生产环境必须先改掉。
> 运营账号 = `users.roles` 含 `operator`/`admin` 且 `users.account`/`password_hash`
> 非空的账号；本轮**不做**运营账号管理界面，新增运营靠 seed 或直接改库。

## 页面

| 路由               | 功能                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| `/login`           | 账号 + 密码登录；非运营账号在**登录时**就被拒（403）                                            |
| `/`                | 运营看板：今日活跃用户 / 今日发布量 / AI 成功率与降级率 / 待处理举报                            |
| `/activities`      | 活动审核：按状态筛选、**强制下架**（原因必填）                                                  |
| `/users`           | 用户管理：昵称/手机号搜索（手机号是**掩码**）、**封禁**、**信用纠偏**（绝对值 + 原因 + 有效期） |
| `/reports`         | 举报处理：默认「待处理」，处理结果必填                                                          |
| `/sensitive-words` | 敏感词库：新增（立刻参与发局检测）、**停用**（立刻不再拦，软禁用可恢复）                        |

## 目录

```
src/
├─ app/
│  ├─ layout.tsx          根布局（Google Fonts：Plus Jakarta Sans + Material Symbols）
│  ├─ login/              登录页（Client 表单）+ Server Action
│  └─ (console)/          后台路由组（共享侧边栏 + 顶栏布局）
│     ├─ layout.tsx       会话守卫 + 侧边栏/顶栏（badge 是真实待处理举报数）
│     ├─ page.tsx         看板
│     ├─ activities/  users/  reports/  sensitive-words/
│     └─ actions.ts       登出
├─ components/            admin-sidebar / admin-header / dashboard-cards /
│                         confirm-dialog（不可逆操作统一确认）/ error-banner
├─ middleware.ts          无会话 cookie → 重定向 /login（第一道门，非鉴权裁决）
└─ lib/
   ├─ api.ts             服务端 fetch 封装（自动带 cookie 里的令牌）
   ├─ session.ts         httpOnly cookie 会话（令牌 + 运营资料两个 cookie）
   ├─ paths.ts           后端路径常量（唯一事实源，业务代码不写裸路径）
   ├─ labels.ts          枚举 → 中文标签（五个页面共用，防口径漂移）
   └─ action-result.ts   错误码 → 中文提示 + 401 统一回登录页
```

## 命令

```bash
pnpm --filter @citybuddy/admin dev        # http://localhost:3001
pnpm --filter @citybuddy/admin build
pnpm --filter @citybuddy/admin typecheck
```

## 布局与滚动规范（硬规则）

见 [`harness/conventions/b-end-layout.md`](../../harness/conventions/b-end-layout.md)：

- **控制台内页**：页面级自然滚动（body 唯一滚动条）；侧边栏 `fixed h-screen`；
  顶栏 `sticky top-0 z-50`；主内容区**禁止**固定高度与 `overflow-y-auto`。
- **登录页**：外层 `min-h-screen`（**严禁** `h-screen overflow-hidden` 死锁）；
  1080p 一屏无滚动条；小屏自然撑开、允许唯一全局滚动条，登录按钮始终可触达。
- **布局与滚动：规范 > 设计稿**；视觉样式（颜色/间距/字体）仍按设计稿 1:1。

机械守卫：`scripts/check-b-end-layout.mjs`（已接入 `pnpm --filter @citybuddy/admin lint`，
违规即红）+ e2e 行为断言（`b01` 一屏/小屏兜底、`b02` 页面级滚动与吸顶）。

## 约定

1. **数据获取优先 Server Component**；只有交互叶子组件才加 `'use client'`。
2. 变更数据用 **Server Action**；令牌只走 httpOnly cookie，不进客户端 JS。
3. 表格/筛选状态放 `searchParams` —— 可分享、可刷新。
4. **权限必须在服务端校验**；前端隐藏按钮只是体验优化。middleware 只挡
   「没有 cookie」，真裁决在后端 `@Roles` 与登录端点。
5. 不硬编码 API 地址：服务端走 `API_URL ?? NEXT_PUBLIC_API_URL`。
6. **只显示契约里有的数据** —— 设计稿画了但接口没有的数字（趋势图、环比、
   成局率等）一律不画，画了就是前端编数字（与 C 端同一条红线）。
7. 取数失败**不白屏**：渲染占位 + 明确的错误提示条。

## e2e

`tests/e2e/b01-admin-login.spec.ts`、`b02-admin-console.spec.ts`。
Playwright 的 webServer 会自动起 admin（3001）；只跑 C 端用例时
`E2E_WITH_ADMIN=0` 可跳过。
