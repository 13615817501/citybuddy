import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import path from "node:path";

/**
 * apps/app 的单测配置。
 *
 * ⚠️ **别名要跟 `vite.config.ts` 对齐** —— 测的是同一批源码，
 * 别名不一致的话测试可能在测「另一份」模块。
 *
 * ⚠️ **为什么加 `@vitejs/plugin-vue`**（0014）：
 * 没有它就**编译不了 `.vue` 单文件组件** ⇒ 组件级单测写不了。
 * 它本来就在 devDependencies 里（为了构建 H5），这里只是让 vitest 也用它。
 *
 * ⚠️ **组件测试用 SSR 渲染**（`vue/server-renderer`，vue 自带）：
 * 这样**不需要 jsdom / happy-dom** ⇒ 不新增测试环境依赖。
 * 代价：SSR 渲染不出「图片加载失败」的事件分支 ——
 * 那条由**真浏览器**的 e2e 覆盖（`tests/e2e/c02-discovery.spec.ts`）。
 */
export default defineConfig({
  plugins: [vue()],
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
