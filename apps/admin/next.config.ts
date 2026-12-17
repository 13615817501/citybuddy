import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@citybuddy/shared", "@citybuddy/ui"],
  eslint: {
    dirs: ["src"],
  },
  // 生产环境把 API 地址透出给客户端
  env: {
    NEXT_PUBLIC_API_URL:
      process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000/api/v1",
  },
  /**
   * **`standalone` 产物** —— 给 Docker 镜像用（`infra/docker/admin.Dockerfile`），
   * 由环境变量 `NEXT_OUTPUT_STANDALONE=1` 开启，**默认不开**。
   *
   * 为什么必须开（镜像里）：旧镜像的 runner 阶段是 `CMD ["npx", "next", "start"]`，
   * 而它**漏拷了 `apps/admin/node_modules`** —— `npx` 在本地找不到 `next` 时会
   * **转去 registry 下载**。运行时联网装依赖既慢，又是个可用性/供应链风险。
   * standalone 会把 trace 出的最小运行时打进 `.next/standalone`，
   * 直接 `node server.js` 就能跑，不需要 npx、不需要完整 node_modules。
   *
   * ⚠️ **为什么默认不开（2026-12-13 实测）**：standalone 要在
   * `.next/standalone/node_modules` 下**创建符号链接**，Windows 上没有开发者模式/
   * 管理员权限就会被拒 —— `EPERM: operation not permitted, symlink …\react@19.3.1\…`，
   * `next build` 直接失败（退出码 1）。这会让宿主的 `pnpm build` / `pnpm -r build`
   * 在 Windows 上全红，而容器里是 Linux、不受影响。
   * 所以把它做成**镜像构建专用**：Dockerfile 里 `ENV NEXT_OUTPUT_STANDALONE=1`，
   * 本地开发照常。CI 的镜像 job 走的也是 Dockerfile，同样能覆盖到。
   */
  output: process.env.NEXT_OUTPUT_STANDALONE === "1" ? "standalone" : undefined,
  /**
   * ⚠️ **monorepo 下必须显式指到仓库根**，否则文件追踪只从 `apps/admin` 起算，
   * trace 不到 `packages/shared` 与 `packages/ui`（admin 依赖这两个），
   * 结果是**镜像构建成功、容器启动时 `Cannot find module`** —— 最难查的那类失败。
   * 实测生效：开启 standalone 后 `.next/standalone/` 下确实出现了 `packages/` 目录。
   *
   * 副作用：standalone 产物会多一层目录（`.next/standalone/apps/admin/server.js`），
   * 而不是单包项目文档里的 `.next/standalone/server.js`。Dockerfile 的 CMD 要照着写。
   */
  outputFileTracingRoot: path.join(__dirname, "../../"),
};

export default nextConfig;
