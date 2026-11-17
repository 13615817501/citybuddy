import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * apps/app 的单测配置。
 *
 * ⚠️ **别名要跟 `vite.config.ts` 对齐** —— 测的是同一批源码，
 * 别名不一致的话测试可能在测「另一份」模块。
 */
export default defineConfig({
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
  test: {
    environment: "node",
    include: ["test/**/*.spec.ts"],
  },
});
