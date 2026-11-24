"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { loginAdmin } from "./actions";

/**
 * B 端登录页 —— **1:1 还原设计稿 B01**
 * （`docs/design/screens/b-end/01-admin-login.html`）。
 *
 * 结构：左侧 52% 深色品牌面板（渐变光斑 + 网格 + 雷达卡片 + 指标贴），
 * 右侧 48% 登录表单（账号 + 密码 + 记住登录 + CTA）。
 *
 * ⚠️ 左侧面板的数字（28ms / 8,940 / 99.8% / 2,680+）是**设计稿的静态品牌内容**
 * （营销视觉，不是运营数据）—— 按稿原样保留；**运营看板**上的每一个数字
 * 都必须来自接口（见 `(console)/page.tsx`），两边规则不同。
 *
 * ⚠️ 「忘记密码」设计稿里是 `href="#"` 的死链接 —— 我们不留死控件：
 * 点了给一句**真实的指引**（联系平台管理员重置）。
 */
export default function LoginPage() {
  const router = useRouter();
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    setBusy(true);
    setError("");
    setNotice("");
    const result = await loginAdmin(account, password, remember);

    if (!result.ok) {
      setError(result.message ?? "登录失败，请稍后重试");
      setBusy(false);
      return;
    }

    // 会话 cookie 已写好 —— 换掉地址栏并重新拉一次数据
    router.replace("/");
    router.refresh();
  }

  return (
    /* ⚠️ **布局规范 `harness/conventions/b-end-layout.md` §2.2**：
       外层 `min-h-screen`（严禁 h-screen + overflow-hidden 死锁高度）；
       1080p 大屏靠内容本身 + 雷达区 clamp 高度一屏放下、不出滚动条；
       小屏（<700px）自然撑开、允许唯一的全局滚动条，登录按钮始终可触达。 */
    <main className="relative z-10 flex min-h-screen w-full flex-col lg:flex-row">
      {/* ============ 左侧：深色品牌面板（52%） ============
          overflow-hidden 只用于**裁装饰光斑**（绝对定位的背景元素），
          不用于裁内容 —— 面板高度由内容自然撑开。 */}
      <div className="relative flex w-full flex-col justify-between overflow-hidden border-r border-indigo-500/20 bg-[#0b0f19] p-8 text-white select-none shadow-2xl lg:w-[52%] lg:p-14 xl:w-[52%]">
        {/* 背景：渐变 + 网格 + 光斑 */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-[#12102e] via-[#1a144b] to-[#0d1536]" />
          <div
            className="absolute inset-0 opacity-25"
            style={{
              backgroundImage:
                "linear-gradient(to right, rgba(129, 140, 248, 0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(129, 140, 248, 0.18) 1px, transparent 1px)",
              backgroundSize: "36px 36px",
            }}
          />
          <div className="absolute -top-24 -left-20 h-[550px] w-[550px] rounded-full bg-indigo-600/30 blur-[130px]" />
          <div className="absolute top-1/3 -right-24 h-[480px] w-[480px] rounded-full bg-violet-600/25 blur-[120px]" />
          <div className="absolute -bottom-24 left-1/4 h-[450px] w-[450px] rounded-full bg-emerald-500/20 blur-[110px]" />
          <div className="absolute top-1/2 left-1/3 h-[300px] w-[300px] rounded-full bg-cyan-500/15 blur-[90px]" />
        </div>

        {/* 顶部品牌行 */}
        <div className="relative z-10">
          {/* ⚠️ **不换行** —— 状态胶囊必须与 logo 同一行、靠右（验收意见）。
              设计稿原文带 flex-wrap，窄视口下胶囊会掉到第二行。 */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3.5">
              {/* ⚠️ `shrink-0` —— 窄容器里 flex 会把 w-11 压窄，正方形 tile 变竖椭圆
                  （验收图里 logo 变形就是这个原因） */}
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-tr from-cyan-400 via-indigo-500 to-violet-500 p-0.5 shadow-lg shadow-indigo-500/40">
                <div className="flex h-full w-full items-center justify-center rounded-[14px] bg-[#0d1224]">
                  {/* ⚠️ 渐变字用**专用类**而不是 bg-clip-text 工具类 ——
                      部分浏览器对字体连字字形裁剪失败时会退化成实心色，
                      专用类把 -webkit-text-fill-color 一并钉死 */}
                  <span className="material-symbols-outlined icon-gradient-text text-[24px]">
                    hub
                  </span>
                </div>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-headline-sm text-2xl font-extrabold tracking-tight text-white">
                    CityBuddy
                  </span>
                  {/* ⚠️ 胶囊内容**不许换行堆叠**（验收图里「Admin / OS」挤成两行） */}
                  <span className="shrink-0 rounded-full border border-indigo-400/30 bg-indigo-500/20 px-2.5 py-0.5 font-mono text-[11px] font-bold tracking-wide whitespace-nowrap text-indigo-300 backdrop-blur-md">
                    Admin OS
                  </span>
                </div>
                <p className="mt-0.5 truncate font-mono text-[11px] tracking-wide text-indigo-200/70">
                  AI-Native Urban Social Grid Engine
                </p>
              </div>
            </div>
            <div className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5 font-mono text-xs text-white shadow-lg backdrop-blur-xl">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400" />
              </span>
              <span className="text-[11px] font-semibold tracking-wide text-emerald-300">
                全城搭子神经中枢 V1.0 在线
              </span>
            </div>
          </div>
        </div>

        {/* 中部：主标语 + 雷达卡片 */}
        <div className="relative z-10 my-6 space-y-6 lg:my-auto">
          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-indigo-400/30 bg-indigo-500/20 px-3 py-1 font-mono text-xs font-semibold tracking-wider text-indigo-300 shadow-sm backdrop-blur-md">
              <span className="material-symbols-outlined text-[15px] text-cyan-400">
                electric_bolt
              </span>
              <span>VECTOR SIMILARITY MATCH ENGINE</span>
            </div>
            <h2 className="text-2xl font-extrabold leading-snug tracking-tight text-white lg:text-3xl">
              城市青年社交神经中枢
              <br />
              <span className="bg-gradient-to-r from-cyan-300 via-indigo-300 to-violet-300 bg-clip-text text-transparent">
                毫秒级同频组局调度与安全治理
              </span>
            </h2>
            <p className="max-w-xl text-xs leading-relaxed text-slate-300/90">
              基于 pgvector
              向量混合检索与大模型意图嗅探，毫秒级召回兴趣、时空与信用三维同频搭子，驱动全城健康、阳光、高履约的青年组局生态。
            </p>
          </div>

          {/* 雷达卡片 */}
          <div className="relative overflow-hidden rounded-2xl border border-indigo-400/30 bg-slate-900/75 p-5 shadow-2xl backdrop-blur-2xl">
            <div className="pointer-events-none absolute -top-12 -right-12 h-40 w-40 rounded-full bg-indigo-500/20 blur-2xl" />
            <div className="flex items-center justify-between border-b border-indigo-500/20 pb-3.5 whitespace-nowrap">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[20px] text-cyan-400">
                  radar
                </span>
                <span className="text-xs font-bold tracking-wide text-white">
                  同城搭子时空热力与向量多维空间
                </span>
              </div>
              <span className="flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 shadow-sm">
                <span className="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-400" />
                LIVE STREAMING
              </span>
            </div>
            {/* 高度随视口伸缩（一屏放下的弹性吸收点）：7rem–13rem 之间跟 18vh 走 */}
            <div className="relative my-3 flex h-[clamp(7rem,18vh,13rem)] items-center justify-center overflow-hidden rounded-xl border border-indigo-500/20 bg-[#090d1a]/90">
              <div
                className="absolute inset-0"
                style={{
                  backgroundImage:
                    "radial-gradient(circle at 1px 1px, rgba(129, 140, 248, 0.2) 1px, transparent 0)",
                  backgroundSize: "20px 20px",
                }}
              />
              <div className="absolute h-44 w-44 rounded-full border border-indigo-500/25" />
              <div className="absolute h-32 w-32 animate-pulse rounded-full border border-cyan-400/30" />
              <div className="absolute flex h-20 w-20 items-center justify-center rounded-full border border-violet-400/40 bg-indigo-950/60">
                <div className="h-3.5 w-3.5 animate-ping rounded-full bg-cyan-400 shadow-lg shadow-cyan-400/60" />
              </div>
              <div className="absolute top-3 left-3 flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-slate-900/90 p-2 text-[11px] shadow-xl backdrop-blur-md transition-all hover:scale-105">
                <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400" />
                <div>
                  <span className="font-medium text-slate-100">
                    🏸 滨江夜羽毛球 · 双打
                  </span>
                  <span className="ml-1.5 rounded border border-emerald-400/40 bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                    98% 意图匹配
                  </span>
                </div>
              </div>
              <div className="absolute top-8 right-3 flex items-center gap-2 rounded-xl border border-cyan-400/40 bg-slate-900/90 p-2 text-[11px] shadow-xl backdrop-blur-md transition-all hover:scale-105">
                <span className="h-2 w-2 rounded-full bg-cyan-400 shadow-sm shadow-cyan-400" />
                <div>
                  <span className="font-medium text-slate-100">
                    ☕️ 静安早咖搭子 · 交流
                  </span>
                  <span className="ml-1.5 rounded border border-cyan-400/40 bg-cyan-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-cyan-300">
                    3/4 成局中
                  </span>
                </div>
              </div>
              <div className="absolute bottom-3 left-6 flex items-center gap-2 rounded-xl border border-violet-400/40 bg-slate-900/90 p-2 text-[11px] shadow-xl backdrop-blur-md transition-all hover:scale-105">
                <span className="h-2 w-2 rounded-full bg-violet-400 shadow-sm shadow-violet-400" />
                <div>
                  <span className="font-medium text-slate-100">
                    🥏 奥体周末飞盘 · 进阶
                  </span>
                  <span className="ml-1.5 rounded border border-violet-400/40 bg-violet-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-violet-300">
                    已成局 · 满员
                  </span>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2.5 pt-1">
              <div className="rounded-xl border border-white/10 bg-white/5 p-3 shadow-sm backdrop-blur-sm transition-colors hover:border-cyan-400/40">
                <div className="font-mono text-[10px] text-slate-400">
                  多维 RRF 召回 P99
                </div>
                <div className="mt-1 flex items-baseline gap-1 font-mono text-base font-bold text-cyan-300">
                  28
                  <span className="text-[11px] font-normal text-slate-400">
                    ms
                  </span>
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/5 p-3 shadow-sm backdrop-blur-sm transition-colors hover:border-indigo-400/40">
                <div className="font-mono text-[10px] text-slate-400">
                  实时搭子流动指数
                </div>
                <div className="mt-1 flex items-baseline gap-1 font-mono text-base font-bold text-indigo-300">
                  8,940
                  <span className="text-[11px] font-normal text-slate-400">
                    组/时
                  </span>
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/5 p-3 shadow-sm backdrop-blur-sm transition-colors hover:border-emerald-400/40">
                <div className="font-mono text-[10px] text-slate-400">
                  信用履约安全护盾
                </div>
                <div className="mt-1 flex items-baseline gap-1 font-mono text-base font-bold text-emerald-300">
                  99.8
                  <span className="text-[11px] font-normal text-slate-400">
                    %
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 底部合规 chips */}
        <div className="relative z-10 flex items-center justify-between gap-2 border-t border-indigo-500/20 pt-4 text-[11px] text-slate-400 whitespace-nowrap">
          <div className="flex shrink-0 items-center gap-3">
            <div className="flex items-center gap-1.5 font-mono font-medium whitespace-nowrap text-cyan-300">
              <span className="material-symbols-outlined text-[15px] text-cyan-400">
                database
              </span>
              <span>pgvector RAG</span>
            </div>
            <span className="text-slate-600">•</span>
            <div className="flex items-center gap-1.5 font-medium whitespace-nowrap text-slate-300">
              <span className="material-symbols-outlined text-[15px] text-emerald-400">
                verified_user
              </span>
              <span>微信内容安全 2.0 联防</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 font-mono text-[10px] text-slate-300">
            <span className="rounded border border-white/15 bg-white/10 px-2 py-0.5 shadow-sm whitespace-nowrap">
              ISO27001 认证
            </span>
            <span className="rounded border border-white/15 bg-white/10 px-2 py-0.5 shadow-sm whitespace-nowrap">
              TLS 1.3
            </span>
          </div>
        </div>
      </div>

      {/* ============ 右侧：登录表单（48%） ============ */}
      <div className="relative flex w-full flex-col justify-between bg-surface p-6 sm:p-10 lg:w-[48%] lg:p-16 xl:w-[48%]">
        {/* 顶部状态指示 */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-2 text-xs text-slate-500 sm:flex-nowrap">
          <div className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-indigo-200/60 bg-indigo-50 px-2.5 py-1 text-[11px] font-medium whitespace-nowrap text-indigo-900 shadow-sm">
            <span className="material-symbols-outlined text-[14px] text-indigo-600">
              auto_awesome
            </span>
            <span>
              pgvector 混合召回引擎 ·{" "}
              <span className="font-semibold text-emerald-500">运行中</span>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2 rounded-full border border-slate-200/70 bg-slate-50/80 px-2.5 py-1 shadow-sm whitespace-nowrap">
            <span className="inline-block h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-500 shadow-sm shadow-emerald-400" />
            {/* ⚠️ 用**行内** span 而不是 flex —— flex 会把「· 2,680+ 局」拆成
                多个匿名 item，窄面板下「局」字被挤到第二行 */}
            <span className="font-mono text-[11px] font-medium whitespace-nowrap text-slate-600">
              今日同城组局活跃中 ·{" "}
              <span className="font-bold text-slate-800">2,680+</span> 局
            </span>
          </div>
        </div>

        {/* 表单主体 */}
        <div className="mx-auto my-auto w-full max-w-[420px] py-8">
          <div className="mb-8 space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              CityBuddy 管理后台
            </h1>
            <p className="text-sm leading-relaxed text-slate-500">
              青年同城组局运营治理系统 · 统一认证入口
            </p>
          </div>

          <form className="space-y-5" onSubmit={onSubmit}>
            {/* 管理员账号 */}
            <div className="space-y-1.5">
              <label
                className="block text-xs font-semibold tracking-wide text-slate-700"
                htmlFor="account"
              >
                管理员账号
              </label>
              <div className="relative flex items-center">
                <span className="material-symbols-outlined pointer-events-none absolute left-3.5 text-[18px] text-slate-400 transition-colors">
                  alternate_email
                </span>
                <input
                  id="account"
                  type="text"
                  autoComplete="username"
                  required
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 text-sm text-slate-900 shadow-sm transition-all placeholder:text-slate-400 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 focus:outline-none"
                  placeholder="请输入管理员账号"
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                />
              </div>
            </div>

            {/* 登录密码 */}
            <div className="space-y-1.5">
              <label
                className="block text-xs font-semibold tracking-wide text-slate-700"
                htmlFor="password"
              >
                登录密码
              </label>
              <div className="relative flex items-center">
                <span className="material-symbols-outlined pointer-events-none absolute left-3.5 text-[18px] text-slate-400 transition-colors">
                  lock
                </span>
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-10 font-mono tracking-wider text-sm text-slate-900 shadow-sm transition-all placeholder:text-slate-400 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 focus:outline-none"
                  placeholder="请输入管理员安全密码"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-label="切换密码可见状态"
                  className="absolute right-2.5 flex cursor-pointer items-center justify-center p-1 text-slate-400 transition-colors hover:text-slate-600"
                  onClick={() => setShowPassword((v) => !v)}
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {showPassword ? "visibility" : "visibility_off"}
                  </span>
                </button>
              </div>
            </div>

            {/* 记住登录 & 忘记密码 */}
            <div className="flex items-center justify-between pt-1 text-xs">
              <label className="group flex cursor-pointer items-center gap-2 select-none">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="h-4 w-4 cursor-pointer rounded border-slate-300 text-indigo-600 transition focus:ring-indigo-500"
                />
                <span className="text-slate-600 transition-colors group-hover:text-slate-900">
                  记住登录状态（30天）
                </span>
              </label>
              <button
                type="button"
                className="flex items-center gap-0.5 font-medium text-indigo-600 transition-colors hover:text-indigo-800 hover:underline"
                onClick={() =>
                  setNotice(
                    "运营账号由平台统一开通，忘记密码请联系平台管理员重置。",
                  )
                }
              >
                <span>忘记密码？</span>
              </button>
            </div>

            {/* 错误 / 提示 */}
            {error ? (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
              >
                {error}
              </p>
            ) : null}
            {notice ? (
              <p className="rounded-xl border border-indigo-200/60 bg-indigo-50 px-3.5 py-2.5 text-sm text-indigo-900">
                {notice}
              </p>
            ) : null}

            {/* CTA */}
            <button
              id="submit-btn"
              type="submit"
              disabled={busy}
              className="mt-3 flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-primary text-sm font-semibold text-white shadow-md shadow-indigo-500/20 transition-all active:scale-[0.99] hover:from-indigo-700 hover:to-indigo-800 disabled:opacity-70"
            >
              {busy ? (
                <>
                  <span className="material-symbols-outlined animate-spin text-[18px]">
                    progress_activity
                  </span>
                  <span>正在登录...</span>
                </>
              ) : (
                <>
                  <span>登 录 进入控制台</span>
                  <span className="material-symbols-outlined text-[18px]">
                    arrow_forward
                  </span>
                </>
              )}
            </button>
          </form>
        </div>

        {/* 底部合规声明 —— **上下两行**（设计稿是左右两栏，窄屏下版权行被挤成四行；
            按验收意见改为垂直堆叠，行距固定 8px） */}
        <div className="flex flex-col items-center gap-2 border-t border-slate-200/70 pt-6 text-center text-xs text-slate-500">
          <p className="leading-5 whitespace-nowrap text-slate-400">
            Copyright © 2024 CityBuddy Inc. All Rights Reserved.
          </p>
          <div className="flex items-center justify-center gap-2 whitespace-nowrap text-[11px] font-medium text-slate-500">
            <span className="material-symbols-outlined text-[15px] text-indigo-600">
              verified_user
            </span>
            <span>TLS 1.3 链路加密 · 微信内容安全 2.0 · 零信任审计</span>
          </div>
        </div>
      </div>
    </main>
  );
}
