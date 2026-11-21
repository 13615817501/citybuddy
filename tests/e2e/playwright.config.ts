import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:5173";
const API_URL = process.env.E2E_API_URL ?? "http://localhost:3000/api/v1";

/**
 * 仓库根 —— `pnpm --filter` 必须在 workspace 根跑才找得到包。
 *
 * ⚠️ 用 `__dirname` 而不是 `import.meta.url`：Playwright 会把这个配置**编译成 CJS** 再 require，
 * 用 `import.meta` 会当场炸 `SyntaxError: Cannot use 'import.meta' outside a module`，
 * 而且炸的是配置加载 —— 报错里没有一条用例名，看起来像是「整个套件神秘失败」。
 */
const REPO_ROOT = path.resolve(__dirname, "../..");

/**
 * 健康检查地址。
 *
 * ⚠️ **它在 `API_PREFIX` 之外**：是 `/health`，不是 `/api/v1/health`。
 * 写错的话 Playwright 只会等到 `timeout` 然后报一句「timed out」，
 * 完全看不出是 URL 写错（与 `tests/e2e/smoke.spec.ts` 用的是同一个地址）。
 */
const API_HEALTH_URL = `${new URL(API_URL).origin}/health`;

/**
 * 只有"指向本机默认地址"时才自己起服务。
 *
 * 如果通过 `E2E_*_URL` 打到了外部（已部署）环境，就别在本地抢 3000/5173 端口。
 */
const USE_LOCAL_SERVERS =
  BASE_URL === "http://localhost:5173" &&
  API_URL === "http://localhost:3000/api/v1";

/**
 * ⚠️ **为什么必须有这一段**：CI 的 e2e job 只起了 postgres、装了 chromium，
 * 但**没有任何一步启动 API 与 H5** → 所有用例连不上，那个 job 从建骨架起就没跑通过。
 * 现在由 Playwright 自己起（本地已有 `pnpm dev` 在跑时会自动复用，不抢端口）。
 */
const webServer = USE_LOCAL_SERVERS
  ? [
      {
        name: "api",
        command: "pnpm --filter @citybuddy/api dev",
        cwd: REPO_ROOT,
        url: API_HEALTH_URL,
        // nest 冷启动 + Prisma client 生成后的首次编译，给 3 分钟
        timeout: 180_000,
        reuseExistingServer: !process.env.CI,
        // ⚠️ 显式传 API 所需的环境变量 —— CI 的 job env 有这些值，
        // 但显式传确保不会因继承问题丢失。
        env: {
          DATABASE_URL:
            process.env.DATABASE_URL ??
            "postgresql://citybuddy:change-me@localhost:5432/citybuddy?schema=public",
          DIRECT_URL:
            process.env.DIRECT_URL ??
            "postgresql://citybuddy:change-me@localhost:5432/citybuddy?schema=public",
          JWT_SECRET:
            process.env.JWT_SECRET ?? "ci-only-not-a-real-secret-0123456789",
          PHONE_ENCRYPTION_KEY:
            process.env.PHONE_ENCRYPTION_KEY ??
            "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
          WECHAT_DEV_CODE: process.env.WECHAT_DEV_CODE ?? "dev-wechat-code",
        },
        stdout: "pipe" as const,
        stderr: "pipe" as const,
      },
      {
        name: "h5",
        command: "pnpm --filter @citybuddy/app dev:h5",
        cwd: REPO_ROOT,
        url: BASE_URL,
        timeout: 180_000,
        reuseExistingServer: !process.env.CI,
        // ⚠️ **显式传 VITE_ 环境变量** —— CI 的 job env 虽然设了这些值，
        // 但 Vite 的 `import.meta.env` 在冷启动时可能没正确继承
        // （uni-app 插件有自己的 env 处理逻辑，会覆盖 process.env）。
        // 显式传确保 H5 dev server 一定能拿到，登录流程才能走通。
        //
        // ⚠️ **故意不传 `VITE_API_BASE_URL`** —— H5 应用会回退到相对路径 `/api/v1`，
        // 走 Vite dev server 的 proxy（`/api` → `http://localhost:3000`），
        // 同源请求，不触发 CORS。写绝对地址反而会被浏览器拦（刚踩过的坑）。
        env: {
          VITE_WECHAT_DEV_CODE:
            process.env.VITE_WECHAT_DEV_CODE ?? "dev-wechat-code",
          VITE_APP_ENV: process.env.VITE_APP_ENV ?? "development",
        },
        stdout: "pipe" as const,
        stderr: "pipe" as const,
      },
    ]
  : undefined;

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.ts",
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  webServer,
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "h5-chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  metadata: {
    apiUrl: API_URL,
  },
});
