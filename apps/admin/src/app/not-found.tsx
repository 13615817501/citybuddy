import Link from "next/link";

/**
 * B 端自定义 404（`app/not-found.tsx`）。
 *
 * **为什么要自己写一个**：Next 的内置默认页只有孤零零一行 "404 | This page could not be found."，
 * 没有品牌、没有出口，运营点错链接就卡死在空白页上。内置页在 `next build` 的路由表里
 * 是 `○ /_not-found 993 B` —— 换成这个文件后体积会变，可以据此确认真的被替换掉了。
 *
 * ⚠️ **勘误留痕（2026-12-13）**：交接单说缺这个文件会让 `next build` 报
 * `no direct app page entry found for /_not-found`。**实测不成立** —— 没有它构建也退出码 0，
 * `/_not-found` 用内置默认页正常产出。所以这个文件是**产品改进**，不是构建修复。
 * （若切到 `output: "standalone"` 后才复现那条报错，再把它升格为镜像阻塞项。）
 *
 * **放在 `app/` 根而不是 `(console)/` 里**：未知地址可能来自未登录状态，
 * 而 `(console)` 的布局要读会话、带侧边栏与顶栏 —— 404 页不该依赖那些。
 * 因此这里是**独立整页**，出口用两个显式链接（「回到看板」/「重新登录」），
 * 而不是假设有侧边栏可点。
 *
 * **服务端组件**：只有两个静态链接，不需要 `"use client"` —— 少一份客户端 bundle。
 *
 * ⚠️ **不编造任何数据**（项目红线「设计稿与契约冲突一律不显示」）：
 * 这里**不放**错误码、请求 ID、命中率之类的数字。404 页拿不到任何真实统计，
 * 写上去就是编的。同理不给「猜你想去」的链接列表 —— 那需要真实的导航数据源。
 *
 * ⚠️ **布局规范 `harness/conventions/b-end-layout.md`**：外层用 `min-h-screen`，
 * **严禁** `h-screen` + `overflow-hidden` 死锁高度（小屏要能自然滚动）。
 *
 * ⚠️ **图标用字体连字**（`material-symbols-outlined`），与全站一致；
 * 严禁 `div` + 伪元素拼图标（`AGENTS.md` 的前端 UI 规范 ①）。
 */
export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-6 py-16">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl shadow-slate-200">
        {/* 图标：字体连字，不用 SVG 也不用伪元素 */}
        <span
          className="material-symbols-outlined mb-4 inline-block text-5xl text-slate-300"
          aria-hidden="true"
        >
          explore_off
        </span>

        <p className="mb-1 font-mono text-xs tracking-widest text-slate-400">
          404
        </p>
        <h1 className="mb-3 text-xl font-bold tracking-tight text-neutral-900">
          页面不存在
        </h1>
        <p className="mb-8 text-sm leading-relaxed text-slate-500">
          这个地址在管理后台里没有对应的页面。可能是链接已过期，
          或者地址输入有误 —— 可以从下面两个入口继续。
        </p>

        {/* 两个出口：主按钮回看板，次按钮重新登录（会话过期时 404 常是它的连带症状） */}
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link
            href="/"
            className="inline-flex h-9 items-center justify-center rounded-md bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-700"
          >
            回到看板
          </Link>
          <Link
            href="/login"
            className="inline-flex h-9 items-center justify-center rounded-md bg-white px-4 text-sm font-medium text-neutral-900 ring-1 ring-neutral-300 transition-colors hover:bg-neutral-50"
          >
            重新登录
          </Link>
        </div>
      </div>
    </main>
  );
}
