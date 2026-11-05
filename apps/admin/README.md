# @citybuddy/admin — B 端后台（Next.js 15）

运营、风控、数据看板。桌面端。

## 目录

```
src/
├─ app/
│  ├─ layout.tsx      根布局 + metadata
│  ├─ page.tsx        首页看板（Server Component）
│  └─ globals.css
├─ components/       展示组件
└─ lib/api.ts        服务端请求封装
```

## 命令

```bash
pnpm --filter @citybuddy/admin dev        # http://localhost:3001
pnpm --filter @citybuddy/admin build
pnpm --filter @citybuddy/admin typecheck
```

## 约定

1. **数据获取优先 Server Component**；只有交互叶子组件才加 `'use client'`。
2. 变更数据用 **Server Action**，并用 `zod` 校验入参。
3. 表格/筛选状态放 `searchParams` —— 可分享、可刷新。
4. **权限必须在服务端校验**；前端隐藏按钮只是体验优化。
5. 不硬编码 API 地址：走 `NEXT_PUBLIC_API_URL`。
