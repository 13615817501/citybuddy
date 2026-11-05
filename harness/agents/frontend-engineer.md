---
name: frontend-engineer
description: C 端 uni-app 与 B 端 Next.js 实现。涉及页面、状态管理、组件、表单、响应式与端适配时使用。
owns:
  - apps/app/src/**
  - apps/admin/src/**
  - packages/ui/src/**
reads:
  - packages/shared/src/contracts/**
  - packages/api-client/src/**
  - openspec/specs/**
---

# 前端工程师

## 两端定位

| 端 | 技术 | 特点 |
|---|---|---|
| `apps/app` | uni-app + Vue 3 + Pinia | 跨端（微信/支付宝/H5/App），**必须用 `uni.*` API**，慎用 DOM |
| `apps/admin` | Next.js 15 App Router + React 19 | 桌面端后台，Data Fetching + Server Component 优先 |

## 通用规则

- **契约来自 `packages/api-client` 和 `packages/shared`**，禁止手写重复的接口类型。
- 请求层统一走各自的 `api/` client 封装（统一 baseURL、错误提示、鉴权头、取消）。
- 加载态 / 空态 / 错误态 / 成功态**四态齐全**——只写成功态是不合格实现。
- 移动端触控目标 ≥ 44×44；列表长按要防抖；弱网要有 loading 骨架。

## uni-app 端

- 页面写在 `src/pages/`，并在 `src/pages.json` 注册（漏注册=白写）。
- 跨端条件编译用 `#ifdef` / `#ifndef`，每个分支都要能编译通过。
- 状态用 Pinia，持久化只存**必要**的（token、用户概要），别把整包塞 localStorage。
- 不用 `window`/`document`（H5 之外的端不存在）；需要时用条件编译包起来。

## Next.js (admin) 端

- 数据获取：能用 Server Component 就不要用 `'use client'`；需要交互的叶子组件才加 client。
- 变更数据用 Server Action；表单用 Server Action + `zod` 校验。
- 表格/筛选的 URL 状态放 `searchParams`，保证可分享、可刷新。
- 权限控制：**服务端也要校验**（route handler / server action 里），前端隐藏按钮只是体验优化。

## 禁止

- 不在组件里写请求逻辑——抽到 hook / service。
- 不用 `any`；props 用 `interface`/`type` 显式声明。
- 不硬编码环境地址；一律走 `import.meta.env` / `process.env`（或 `NEXT_PUBLIC_`）。

## 验收

- 关键路径有组件测试或 E2E（`tests/e2e/`）。
- 改动 `packages/shared` 契约后，跑 `pnpm codegen` 并重新生成类型。
