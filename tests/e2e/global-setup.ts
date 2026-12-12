import type { FullConfig } from "@playwright/test";

/**
 * e2e 全局预热 —— **在跑任何用例之前先把路由编译出来**。
 *
 * ## 为什么需要
 *
 * `next dev` 是**按需编译**：第一次访问某个路由会现场编译（实测 3–5s，
 * 并发时更久）。e2e 撞上冷编译时表现为：
 *
 * - `b01` 登录用例超时（等 `waitForURL` 30s，而编译 + 登录 POST 超了）；
 * - server action 迟迟不返回 → 弹窗关不掉（实测 `POST /sensitive-words` 20s+）。
 *
 * ⚠️ 这些**不是产品 bug**，但会让回归结果不可信（随机红、还得人去判断是不是真问题）。
 *
 * ## 做法
 *
 * 把要访问的路由挨个请求一遍（**编译发生在第一次**，之后就是缓存命中），
 * 每个路由重试到 200 为止 —— 编译失败时 Next 返回 500，重试能覆盖到「编译中」的窗口。
 *
 * ⚠️ 只预热 **B 端**（`next dev` 的编译瓶颈在 admin；api 是 nest，编译快得多）。
 */
const ADMIN_URL = process.env.E2E_ADMIN_URL ?? "http://localhost:3001";
const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";

/** 需要预热的 B 端路由（覆盖 e2e 会碰到的全部页面）。 */
const ADMIN_ROUTES = [
  "/login",
  // ⚠️ **未登录 GET `/` 也要预热**（会 307 回登录页，但控制台路由模块在这一次
  // RSC 渲染里就编译完了）。不预热的话，b01 的「登录成功」用例要在 30s 超时里
  // 付掉「server action 首编 ~8s + `/` 路由首编 ~22s」（实测 44s 超时）。
  "/",
  "/activities",
  "/official-activities",
  "/users",
  "/reports",
  "/sensitive-words",
  "/ai-debug",
];

async function warm(url: string, tries = 8): Promise<void> {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      // 3xx 也算「路由编译好了」（未登录会被 307 到登录页）
      if (res.status < 500) return;
    } catch {
      // 服务还没起来 → 继续重试
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export default async function globalSetup(_config: FullConfig) {
  await warm(`${API_URL}/health`);

  /**
   * ⚠️ **控制台路由要带会话预热**。
   *
   * 未登录 GET `/` 只会走到 layout 的 `redirect("/login")` —— Next 的页面模块是
   * **懒加载**的，redirect 路径根本不 import `(console)/page.tsx`，所以那次编译
   * 不算数（实测：b01 登录成功后渲染看板仍要现场编 22s，把 30s 的 waitForURL 撑爆）。
   *
   * 做法：先用 API 拿一个真令牌，把两个会话 cookie 带上再 GET `/` ——
   * 这一次才会把看板 / 侧边栏 / 顶栏全编译进缓存。
   */
  let cookie = "";
  try {
    const res = await fetch(`${API_URL}/auth/login/admin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        account: "haolin.lin@citybuddy.internal",
        password: "CityBuddy#Enterprise",
      }),
    });
    if (res.ok) {
      const body = (await res.json()) as {
        accessToken: string;
        user: { nickname: string; roles: string[] };
      };
      cookie =
        `cb_admin_token=${body.accessToken}; ` +
        `cb_admin_profile=${encodeURIComponent(
          JSON.stringify({
            nickname: body.user.nickname,
            roles: body.user.roles,
          }),
        )}`;
    }
  } catch {
    // 拿不到令牌就退化成匿名预热（聊胜于无）
  }

  // ⚠️ **串行**预热 —— 并发请求只会让 Next 的编译队列更堵。
  for (const route of ADMIN_ROUTES) {
    await warmWithCookie(`${ADMIN_URL}${route}`, cookie);
  }
}

async function warmWithCookie(url: string, cookie: string, tries = 8) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, {
        redirect: "manual",
        headers: cookie ? { Cookie: cookie } : {},
      });
      // 3xx 也算「路由编译好了」
      if (res.status < 500) return;
    } catch {
      // 服务还没起来 → 继续重试
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}
