import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = fileURLToPath(new URL(".", import.meta.url));

/**
 * B 端单测配置。
 *
 * - `jsx: "automatic"` —— Next 的 tsconfig 用 `jsx: "preserve"`（交给 Next 编译），
 *   vitest 走 esbuild，必须自己把 JSX 转掉；
 * - 别名与 tsconfig 的 `paths` 对齐（`@/*` → `src/*`，shared 指向源码）。
 *
 * 环境用 `node`：组件测试走 `renderToStaticMarkup` 断言渲染结果，
 * 不需要 jsdom，也就不必为测试多引一组依赖。
 */
export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: {
    alias: {
      "@": `${here}src`,
      "@citybuddy/shared": `${here}../../packages/shared/src`,
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
