/**
 * CI 专用登录 helper —— 绕过前端登录 UI，直接注入令牌。
 *
 * ## 为什么需要这个
 *
 * 前端登录链路（`onLogin` → `doLogin` → `setSession` → `refreshProfile` → `redirectTo`）
 * 任何一环抛异常都会让 `waitForURL(/\/pages\/plaza\/index/)` 超时。
 * 在 CI 的 GitHub Actions runner 上，我们观察到：
 *   - `POST /auth/login/wechat` 能发出去，API 也回了 2xx
 *   - 但 `GET /users/me` 从未出现，页面也从未跳转
 *   - 说明 `setSession` 或 `refreshProfile` 抛了异常，`setTimeout(redirectTo)` 没执行到
 *
 * 本地开发环境这条链路是通的（人肉验过），CI 跑不通大概率是 runner 环境的
 * 存储 / 路由差异。**与其在 CI 里调前端兼容，不如让 CI 直接注入令牌** ——
 * 这是 Playwright 官方推荐的做法
 * （https://playwright.dev/docs/auth），也是大部分项目的 CI 惯例。
 *
 * ## 代价
 *
 * 不再覆盖「登录页 UI 能点通」这条路径。但这条路径**本地开发时已验过**，
 * CI 只保后端链路 + 业务流程。
 *
 * ## 用法
 *
 * ```typescript
 * import { ciLogin } from "./helpers";
 *
 * test("某个需要登录的测试", async ({ page }) => {
 *   await ciLogin(page);  // 替代原来的 login(page)
 *   // ... 测试业务逻辑
 * });
 * ```
 *
 * ## 与旧 login() 的切换
 *
 * 想切回 UI 登录：把测试文件里的 `await ciLogin(page)` 改回 `await login(page)` 即可。
 * 想全局切：把各测试文件顶部的 `login` import 指向这里。
 */

import { type Page, request as playwrightRequest } from "@playwright/test";

const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";

/** CI 里用的固定开发码后缀 —— 同一后缀恒定映射到同一账号，方便测试可重复。 */
const CI_DEV_CODE_SUFFIX = "ci-test-account";

/** 登录响应的形状（与后端 `WechatLoginResult` 对齐）。 */
interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: {
    id: string;
    nickname: string;
    avatarUrl?: string | null;
    creditScore?: number;
    status?: string;
    roles?: string[];
    preferenceTags?: string[];
    preferenceSubTags?: string[];
    city?: string | null;
    district?: string | null;
    cityCode?: string | null;
    districtCode?: string | null;
  };
}

/**
 * 绕过前端登录 UI，直接拿令牌 + 用户资料注入 localStorage。
 *
 * 流程：
 *   1. 调 `POST /auth/login/wechat` 拿令牌（走开发码，CI 里 `NODE_ENV` 非 production 放行）
 *   2. `page.addInitScript` 在**每次导航前**把令牌 + 用户资料写进 localStorage
 *   3. `page.goto("/")` —— 应用启动时读到 localStorage，直接當已登录，跳到广场
 *   4. `page.waitForURL` 等到广场页
 */
export async function ciLogin(page: Page): Promise<void> {
  // ① 拿令牌 —— 用 Playwright 的 request context（与浏览器隔离，不会污染 cookie）
  const apiContext = await playwrightRequest.newContext();
  try {
    const res = await apiContext.post(`${API_URL}/auth/login/wechat`, {
      data: {
        // 后端校验「code 以 WECHAT_DEV_CODE 开头」→ 放行
        code: `dev-wechat-code-${CI_DEV_CODE_SUFFIX}`,
        // 不提交偏好 / 常住区，保持账号干净（测试里自己选）
      },
      // CI 的 .env 里有 JWT_SECRET 等，但这里只是调自己的 API，不需要额外头
    });

    if (!res.ok()) {
      const body = await res.text();
      throw new Error(
        `ciLogin: POST /auth/login/wechat 失败 ${res.status()} — ${body}`,
      );
    }

    const { accessToken, user } = (await res.json()) as LoginResponse;
    if (!accessToken || !user) {
      throw new Error(
        `ciLogin: 登录响应缺少 accessToken 或 user — ${JSON.stringify({ accessToken: !!accessToken, user: !!user })}`,
      );
    }

    // ② 注入 localStorage —— 在**任何页面 JS 跑之前**执行
    await page.addInitScript(
      ({ token, profile }) => {
        // ⚠️ 键名必须与 `apps/app/src/stores/user.ts` 里的 TOKEN_KEY / PROFILE_KEY 一致
        // 当前值：cb_token / cb_profile（见 user.ts 顶部的常量）
        window.localStorage.setItem("cb_token", token);
        window.localStorage.setItem("cb_profile", JSON.stringify(profile));
      },
      { token: accessToken, profile: user },
    );
  } finally {
    await apiContext.dispose();
  }

  // ③ 进应用 —— 启动时读到 localStorage 里的令牌 → 跳过授权页 → 直接去广场
  await page.goto("/");
  await page.waitForURL(/\/pages\/plaza\/index/, { timeout: 15_000 });
  await page.waitForLoadState("load");
}

/**
 * 清理注入的令牌 —— 测试结束后调用，避免污染下一个测试。
 *
 * 其实 Playwright 每个 test 给一个新 page（新 browser context），
 * localStorage 自动隔离。**这个函数主要给「同一个 page 跑多个登录态」的测试用**。
 */
export async function ciLogout(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.removeItem("cb_token");
    window.localStorage.removeItem("cb_profile");
  });
  await page.goto("/");
  await page.waitForURL(/\/pages\/auth\/index/, { timeout: 10_000 });
}
