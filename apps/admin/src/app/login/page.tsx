"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { loginAdmin } from "./actions";
import { controlFocusWithin } from "@/components/ui/control-styles";
import { FieldError } from "@/components/ui/FieldError";
import { validateAccount, validatePassword } from "@/lib/login-validation";

/**
 * B 端登录页 —— **1:1 还原设计稿 B01**
 * （`docs/design/screens/b-end/01-admin-login.html`）。
 *
 * 结构（2026-11-24 第二版新稿）：**顶部品牌栏 + 居中卡片 + 页面级 footer** ——
 * 浅底径向光（`bg-login-radial`，不再是网格纹）上放一张 `max-w-5xl` 的
 * `rounded-3xl` 白卡，卡内左侧 50% 深色品牌面板 + 右侧 50% 登录表单；
 * 卡片下方是设计稿的页面级版权行（三段式 `justify-between` 的第三段）。
 *
 * ⚠️ **布局规范 `harness/conventions/b-end-layout.md` §2.2**：
 * 外层 `min-h-screen`（严禁 h-screen + overflow-hidden 死锁高度）；
 * 卡片用 `my-auto` + 父级 `justify-between` 实现大屏垂直居中；
 * 小屏（<700px）卡片自然撑开、允许唯一全局滚动条，登录按钮始终可触达。
 *
 * ⚠️ **刻意不用 `backdrop-blur` / `mix-blend-mode` / 全屏 absolute 遮罩** ——
 * 设计稿本身就这样要求的（它们在无头光栅化下会把整页渲成黑屏），
 * 而且这三样在真机上也不值当（性能与对比度）。
 *
 * ⚠️ 左侧面板的数字（12,840 / 98.6% / 99.9%）是**设计稿的静态品牌内容**
 * （营销视觉，不是运营数据）—— 按稿原样保留；**运营看板**上的每一个数字
 * 都必须来自接口（见 `(console)/page.tsx`），两边规则不同。
 *
 * ⚠️ 「忘记密码」设计稿里是 `href="javascript:void(0)"` 的死链接 ——
 * 我们不留死控件：点了给一句**真实的指引**（联系平台管理员重置）。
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
  /** 字段级错误（绝对定位悬浮在输入框下方） */
  const [fieldErrors, setFieldErrors] = useState<{
    account?: string;
    password?: string;
  }>({});

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    // ⚠️ **提交拦截**：先本地校验，有错就不发请求（规范 §2「必填校验在提交时做」）。
    // 红字挂在对应字段下，并把焦点移到**第一个**错误字段（规范 §2「拦截与聚焦」）。
    const accountMessage = validateAccount(account);
    const passwordMessage = validatePassword(password);
    setFieldErrors({ account: accountMessage, password: passwordMessage });
    if (accountMessage || passwordMessage) {
      const firstError = accountMessage ? "admin-account" : "admin-password";
      document.getElementById(firstError)?.focus();
      return;
    }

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

  // 外层 justify-between：品牌栏贴顶、footer 贴底、卡片居中（设计稿原结构）。
  // ⚠️ 别加 gap —— chrome 实测 148px，加 gap-4 就变 180，800px 高会溢出 20px。
  return (
    <main className="bg-login-radial flex min-h-screen flex-col items-center justify-between p-4 text-slate-800 antialiased lg:p-8">
      {/* ============ 顶部品牌栏 ============ */}
      <div className="flex w-full max-w-5xl items-center justify-between px-1 py-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-tr from-[#3525cd] to-[#6366f1] text-sm font-black text-white shadow-md shadow-indigo-500/20">
            CB
          </div>
          <div className="flex flex-col">
            <span className="text-sm leading-none font-bold tracking-tight text-slate-900">
              CityBuddy
            </span>
            <span className="text-[10px] font-medium tracking-wide text-slate-500">
              ENTERPRISE CLOUD
            </span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
            全城搭子神经中枢 V1.0 在线
          </span>
          <span className="hidden text-xs font-medium text-slate-400 sm:inline-block">
            集群节点: cn-east-01
          </span>
        </div>
      </div>

      {/* ============ 中心登录卡片 ============
          ⚠️ 这里是 <div> 不是 <main> —— 一个文档只允许一个 <main>（外层那个）。
          ⚠️ **流式高度锁**（规范 §2.2）：`h-[80vh] min-h-[600px] max-h-[850px]` ——
          小屏自动收缩、大屏撑满不空旷；**min-h 是实测的左面板自然高度底线**
          （左栏不压缩时自然高约 601px）：规范原文写的 550 会把底部数据卡裁掉，
          故按实测上调到 600，见规范 §2.2 实测附注。
          内部靠 Flex 分配剩余空间，**不靠媒体查询缩字号/缩核心元素**。 */}
      <div className="flex h-[80vh] min-h-[600px] max-h-[850px] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl shadow-slate-200 md:flex-row">
        {/* ---------- 左侧：深色品牌面板（h-full + justify-between 弹性分配） ---------- */}
        <div className="relative flex h-full flex-col justify-between overflow-hidden bg-[#0c0d1e] p-8 text-white md:w-1/2 lg:p-10">
          {/* 装饰性渐变底纹环 */}
          <div className="pointer-events-none absolute -top-20 -left-20 h-72 w-72 rounded-full bg-[#3525cd]/25" />
          <div className="pointer-events-none absolute -right-20 -bottom-20 h-72 w-72 rounded-full bg-[#712ae2]/20" />

          {/* 顶部：品牌与标题 */}
          <div className="relative z-10">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs text-indigo-200">
              <span className="material-symbols-outlined text-xs text-indigo-400">
                auto_awesome
              </span>
              <span>AI 原生同城搭子时空匹配系统</span>
            </div>
            {/* ⚠️ 紧凑态**只砍 mb 这类宏观间距**；字号（text-2xl/lg:text-3xl）是核心视觉，
                任何高度下都不缩（规范 §2.2：严禁缩放核心视觉元素）。 */}
            <h1 className="mb-2 text-2xl leading-tight font-extrabold tracking-tight text-white lg:text-3xl">
              全城搭子神经中枢
              <br />
              <span className="bg-gradient-to-r from-indigo-300 via-purple-300 to-indigo-100 bg-clip-text text-transparent">
                管理后台控制台
              </span>
            </h1>
            <p className="text-xs leading-relaxed font-normal text-slate-400 lg:text-sm">
              基于 pgvector 向量语义与 RRF
              融合重排引擎，实时驱动全城兴趣社交、线下组局与信誉风控体系。
            </p>
          </div>

          {/* 中部：雷达卡片 —— **营销区，任何高度都不许隐藏、不许缩**（规范 §2.2）。
              卡片变矮时剩余空间由父级 `justify-between` 自然分配，元素自身不动。
              ⚠️ 三次历史教训：`hidden` 降级 → 左半屏空深色板；媒体查询压内部 →
              压扁失真；卡片 min-h 设得比自然高度矮 → 底部数据卡被裁。都别再犯。 */}
          <div className="relative z-10 my-6">
            <div className="rounded-2xl border border-white/10 bg-[#16172e] p-5 shadow-inner">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-lg text-indigo-400">
                    radar
                  </span>
                  <span className="text-xs font-semibold tracking-wider text-slate-200">
                    实时意图召回雷达
                  </span>
                </div>
                <span className="flex items-center gap-1 rounded border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-400">
                  <span className="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-400" />
                  稀疏 + 稠密双路召回
                </span>
              </div>
              {/* 雷达态势简图：三环 + 三个热点（设计稿原样，**无十字准线** ——
                  第三版稿把准线删了，别加回来）。 */}
              {/* ⚠️ 雷达容器**不参与高度压缩**：h-28 是设计稿原比例，min-h 钉死它
                  不被父容器压成一条线（规范 §2.2：比例不失真）。 */}
              <div className="relative flex h-28 min-h-[112px] w-full items-center justify-center rounded-xl border border-indigo-500/20 bg-[#0d0e1c]/60">
                {/* 极坐标网格圈 */}
                <div className="absolute inset-0 m-auto h-24 w-24 rounded-full border border-indigo-500/30" />
                <div className="absolute inset-0 m-auto h-16 w-16 rounded-full border border-indigo-500/40" />
                <div className="absolute inset-0 m-auto h-8 w-8 rounded-full border border-indigo-500/60 bg-indigo-500/20" />
                {/* 动态热点 */}
                <span className="absolute top-3 left-1/4 flex items-center gap-1 rounded border border-indigo-400/30 bg-[#1a1b35] px-1.5 py-0.5 font-mono text-[10px] text-indigo-200 shadow-md">
                  <span className="h-2 w-2 rounded-full bg-indigo-400" />
                  滨江羽毛球
                </span>
                <span className="absolute right-10 bottom-3 flex items-center gap-1 rounded border border-purple-400/30 bg-[#1a1b35] px-1.5 py-0.5 font-mono text-[10px] text-purple-200 shadow-md">
                  <span className="h-2 w-2 rounded-full bg-purple-400" />
                  周末桌游探店
                </span>
                <span className="absolute top-7 right-1/4 flex items-center gap-1 rounded border border-emerald-400/30 bg-[#1a1b35] px-1.5 py-0.5 font-mono text-[10px] text-emerald-200 shadow-md">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  龙井徒步
                </span>
              </div>
            </div>
          </div>

          {/*
            底部：三个指标贴 —— ⚠️ **原设计稿在这里放的是三个编造的运营数字**
            （「今日活跃搭子 12,840」「AI 意图精准度 98.6%」「履约信誉保障 99.9% / 0 虚假局」）。
            **平台里没有这些指标**（没有 DAU、没有「虚假局」计数、也不做履约担保），
            而 `b-end-admin-console` 规格明写「SHALL NOT 以占位数字代替真实数据」。
            ⇒ 改成**三句真实的机制陈述**（结构不变：标签 / 主词 / 说明），
               视觉密度与原稿一致，但每句话都能在代码里指到出处。
          */}
          <div className="relative z-10 grid grid-cols-3 gap-3 border-t border-white/10 pt-3">
            <div className="flex flex-col rounded-xl border border-white/5 bg-[#16172e]/60 p-2">
              <span className="text-[11px] font-medium text-slate-400">
                混合检索
              </span>
              <span className="mt-0.5 font-mono text-base font-bold tracking-tight text-white">
                RRF
              </span>
              <span className="mt-0.5 flex items-center gap-1 text-[10px] text-emerald-400">
                <span className="material-symbols-outlined text-[12px]">
                  merge
                </span>
                BM25 + 向量融合
              </span>
            </div>
            <div className="flex flex-col rounded-xl border border-white/5 bg-[#16172e]/60 p-2">
              <span className="text-[11px] font-medium text-slate-400">
                发布合规
              </span>
              <span className="mt-0.5 font-mono text-base font-bold tracking-tight text-white">
                双检测
              </span>
              <span className="mt-0.5 flex items-center gap-1 text-[10px] text-indigo-300">
                <span className="material-symbols-outlined text-[12px]">
                  bolt
                </span>
                文本 + 封面图
              </span>
            </div>
            <div className="flex flex-col rounded-xl border border-white/5 bg-[#16172e]/60 p-2">
              <span className="text-[11px] font-medium text-slate-400">
                信用体系
              </span>
              <span className="mt-0.5 font-mono text-base font-bold tracking-tight text-white">
                评价回流
              </span>
              <span className="mt-0.5 flex items-center gap-1 text-[10px] text-purple-300">
                <span className="material-symbols-outlined text-[12px]">
                  workspace_premium
                </span>
                报名后互评驱动排序
              </span>
            </div>
          </div>
        </div>

        {/* ---------- 右侧：登录表单（h-full + justify-center，表单恒居中、原尺寸） ---------- */}
        <div className="flex h-full flex-col justify-center gap-6 bg-white p-8 md:w-1/2 lg:p-12">
          <div>
            <div className="mb-8 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#3525cd]" />
                <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
                  运营账号登录
                </span>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                <span className="material-symbols-outlined text-[14px] text-slate-500">
                  lock
                </span>
                仅运营账号
              </span>
            </div>

            <div className="mb-8">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                管理员登录
              </h2>
              <p className="mt-1.5 text-xs text-slate-500 sm:text-sm">
                请使用分配的管理员凭据登录 CityBuddy 控制台
              </p>
            </div>

            {/*
              ⚠️ **`noValidate`** —— 关掉浏览器原生校验气泡（灰色的「请填写此字段」）。
              校验改由我们自己接管（见 `validateAccount` / `validatePassword`），
              错误提示走统一的 `FieldError`（绝对定位，不占文档流）。

              ⚠️ **`space-y-8`**（原 `space-y-5`）—— 红字是绝对定位悬浮的（不占高度），
              但**字段之间要留出安全间距**，否则红字会压到下一个字段的 label 上
              （规范 §5：空间由父级的 gap 承载）。
              红字高约 16px + `mt-1` 约 4px = 20px；32px 的间距留足余量，
              红字与下一个 label 之间还有 12px 的呼吸（实测 24px 时只剩 4px，
              看着是「挤在一起」）。
              `items-start` 同样是为了满足规范 §5 的机械守卫
              （多列字段时红字撑高本列不能顶歪邻居）；这里是单列，视觉无影响。
            */}
            <form
              className="space-y-8 items-start"
              onSubmit={onSubmit}
              noValidate
            >
              {/* 管理员账号 */}
              <div className="relative space-y-1.5">
                <label
                  className="block text-xs font-semibold text-slate-700"
                  htmlFor="admin-account"
                >
                  管理员账号
                </label>
                {/* 聚焦配方走全站唯一事实源（control-styles）—— 稿上原来是裸的
                    focus-within:border-[#3525cd]，2026-12-08 用户要求聚焦态全站统一 */}
                <div
                  className={`relative rounded-xl border bg-slate-50/50 transition-all ${
                    fieldErrors.account
                      ? "border-rose-500 focus-within:border-rose-500 focus-within:ring-2 focus-within:ring-rose-500/20"
                      : `border-slate-200 ${controlFocusWithin}`
                  }`}
                >
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                    <span className="material-symbols-outlined text-[20px]">
                      person
                    </span>
                  </div>
                  <input
                    id="admin-account"
                    type="text"
                    autoComplete="username"
                    value={account}
                    aria-invalid={fieldErrors.account ? true : undefined}
                    className="w-full rounded-xl bg-transparent py-3 pr-4 pl-10 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none"
                    placeholder="请输入管理员账号"
                    onChange={(e) => {
                      setAccount(e.target.value);
                      // 修复反馈：已经报错的字段，重新输入符合规则就立刻清错
                      if (fieldErrors.account) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          account: undefined,
                        }));
                      }
                    }}
                    onBlur={() => {
                      // 格式校验在**失焦**时做（规范 §2）：不随输入过程报错
                      const message = validateAccount(account);
                      setFieldErrors((prev) => ({ ...prev, account: message }));
                    }}
                  />
                </div>
                {/* 红字绝对定位在输入框正下方（规范 §4 / §5：悬浮，不占文档流） */}
                <FieldError message={fieldErrors.account} field="account" />
              </div>

              {/* 登录密码 */}
              <div className="relative space-y-1.5">
                <label
                  className="block text-xs font-semibold text-slate-700"
                  htmlFor="admin-password"
                >
                  登录密码
                </label>
                {/* 聚焦配方走全站唯一事实源（control-styles）—— 稿上原来是裸的
                    focus-within:border-[#3525cd]，2026-12-08 用户要求聚焦态全站统一 */}
                <div
                  className={`relative rounded-xl border bg-slate-50/50 transition-all ${
                    fieldErrors.password
                      ? "border-rose-500 focus-within:border-rose-500 focus-within:ring-2 focus-within:ring-rose-500/20"
                      : `border-slate-200 ${controlFocusWithin}`
                  }`}
                >
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                    <span className="material-symbols-outlined text-[20px]">
                      lock
                    </span>
                  </div>
                  <input
                    id="admin-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    aria-invalid={fieldErrors.password ? true : undefined}
                    className="w-full rounded-xl bg-transparent py-3 pr-10 pl-10 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none"
                    placeholder="请输入登录密码"
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          password: undefined,
                        }));
                      }
                    }}
                    onBlur={() => {
                      const message = validatePassword(password);
                      setFieldErrors((prev) => ({
                        ...prev,
                        password: message,
                      }));
                    }}
                  />
                  <button
                    type="button"
                    aria-label="切换密码可见状态"
                    className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 transition-colors hover:text-slate-600"
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    <span className="material-symbols-outlined text-[20px]">
                      {showPassword ? "visibility_off" : "visibility"}
                    </span>
                  </button>
                </div>
                <FieldError message={fieldErrors.password} field="password" />
              </div>

              {/* 记住登录 & 忘记密码 */}
              <div className="flex items-center justify-between pt-1">
                <label className="flex cursor-pointer items-center gap-2 select-none">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#3525cd] transition-colors focus:ring-[#3525cd] focus:ring-offset-0"
                  />
                  <span className="text-xs font-medium text-slate-600">
                    记住登录状态 30 天
                  </span>
                </label>
                <button
                  type="button"
                  className="text-xs font-semibold text-[#3525cd] transition-colors hover:text-indigo-700 hover:underline"
                  onClick={() =>
                    setNotice(
                      "运营账号由平台统一开通，忘记密码请联系平台管理员重置。",
                    )
                  }
                >
                  忘记密码？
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
                <p className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-sm text-indigo-900">
                  {notice}
                </p>
              ) : null}

              {/* CTA（设计稿：py-3.5 + font-bold + hover 上浮；busy 态保留 disabled 视觉） */}
              <div className="pt-2">
                <button
                  id="submit-btn"
                  type="submit"
                  disabled={busy}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#3525cd] px-4 py-3.5 text-sm font-bold tracking-wide text-white shadow-md transition-all hover:-translate-y-0.5 hover:bg-[#2b1ebb] disabled:opacity-70 disabled:hover:translate-y-0"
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
                      <span>登录进入控制台</span>
                      <span className="material-symbols-outlined text-[18px]">
                        arrow_forward
                      </span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>

          {/* 底部审计声明（设计稿：pt-8 mt-6、小屏竖排、图标 verified） */}
          <div className="mt-6 flex flex-col items-center justify-between gap-2 border-t border-slate-100 pt-8 text-[11px] text-slate-400 sm:flex-row">
            <span className="flex items-center gap-1">
              <span className="material-symbols-outlined text-[14px] text-emerald-500">
                verified
              </span>
              操作日志已被端到端安全审计
            </span>
            <span>© 2025 CityBuddy Inc.</span>
          </div>
        </div>
      </div>

      {/* ============ 页面级 footer（设计稿三段式 justify-between 的第三段） ============ */}
      <footer className="w-full max-w-5xl py-3 text-center text-xs text-slate-400">
        <p>CityBuddy 同城搭子智能运营治理系统 · 混合检索与时空意图分流平台</p>
      </footer>
    </main>
  );
}
