import { defineConfig } from "vite";
import uni from "@dcloudio/vite-plugin-uni";
import path from "node:path";

export default defineConfig({
  plugins: [uni()],
  /**
   * 环境变量目录 —— **指向仓库根**。
   *
   * ⚠️ 不设的话 Vite 只读 `apps/app/.env*`，而 `VITE_API_BASE_URL` 在**根目录**的
   * `.env` 里 → 读不到 → baseURL 退回相对路径 `/api/v1`。
   * H5 开发有代理兜着能跑，但**微信小程序端没有代理**，相对路径必然失败。
   */
  envDir: path.resolve(__dirname, "../.."),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "@citybuddy/shared": path.resolve(__dirname, "../../packages/shared/src"),
      "@citybuddy/api-client": path.resolve(
        __dirname,
        "../../packages/api-client/src",
      ),
    },
  },
  server: {
    port: 5173,
    proxy: {
      // 本地开发把 /api 代理到 NestJS，避免跨域
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: true,
      },
    },
  },
});
