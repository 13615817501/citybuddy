#!/usr/bin/env node
/**
 * `packages/ui` 的**客户端标记守卫** —— 对应
 * [`harness/conventions/b-end-layout.md`](../../harness/conventions/b-end-layout.md)
 * 的同族规矩（规则要落成机械守卫，不只写进文档）。
 *
 * ## 为什么需要它
 *
 * `packages/ui` 里的组件被 **Server Component** 引入时，如果组件内部用了
 * `useState` / `useEffect` / `useRef` 却没有 `"use client"`，Next 的构建会报：
 *
 * ```
 * You're importing a component that needs `useState`. This React Hook only works
 * in a Client Component.
 * ```
 *
 * ⚠️ **症状极难定位**：报错指向 `packages/ui/src/components/pagination.tsx`，
 * 而真正的问题在**调用方**（谁把它引进了 Server Component）；
 * 而且它在 `next build` 才炸，`tsc` 与 jest 全绿（实测踩过：整个页面 500，
 * 连输入框都不渲染）。
 *
 * ## 检查项
 *
 * 1. **用了 hook 就必须有 `"use client"`**（第一行）；
 * 2. **有 `"use client"` 却没用 hook** → 提示（多半是多余的标记，
 *    会强制整个子树进客户端 bundle）；
 * 3. **组件文件必须存在且导出正常** —— 顺带确认 `src/index.ts` 导出的
 *    组件名都在文件里有对应实现（防「导出改了名、文件没改」）。
 *
 * 用法：`node scripts/check-ui-client-boundary.mjs`
 * （已接入 `packages/ui` 的 `lint` 脚本）
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const UI_SRC = join(REPO_ROOT, "packages/ui/src");

/** 会让组件变成「必须客户端」的 React hooks。 */
const HOOK_PATTERN =
  /\b(useState|useEffect|useRef|useMemo|useCallback|useReducer|useLayoutEffect|useId)\b/;

/** 递归收集 .tsx 文件。 */
function collect(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...collect(full));
    else if (full.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const problems = [];

for (const file of collect(UI_SRC)) {
  const rel = relative(REPO_ROOT, file);
  const src = readFileSync(file, "utf8");
  const hasClient = src.startsWith('"use client"');
  const usesHook = HOOK_PATTERN.test(src);

  if (usesHook && !hasClient) {
    problems.push(
      `${rel}: 用了 React hook 但没有 "use client" —— 被 Server Component 引入时构建会报「This React Hook only works in a Client Component」（实测：整个页面 500，tsc 与 jest 却全绿）。`,
    );
  }
  if (!usesHook && hasClient) {
    problems.push(
      `${rel}: 有 "use client" 但没用到任何 hook —— 多余的标记会强制整个子树进客户端 bundle，确认是不是漏删。`,
    );
  }
}

// 出口导出的组件名必须能在源文件里找到实现
const indexPath = join(UI_SRC, "index.ts");
const indexSrc = readFileSync(indexPath, "utf8");
const exported = [...indexSrc.matchAll(/export\s*\{([^}]+)\}/g)]
  .flatMap((m) => m[1].split(","))
  .map((s) => s.trim())
  // ⚠️ **`type X` 是类型导出** —— 类型没有「实现」，只在编译期存在，
  // 拿组件实现的规则去查它会永远报漂移（实测误报 4 条）。
  .filter((s) => s && !s.startsWith("type "))
  .map((s) => s.split(/\s+as\s+/)[0].trim())
  .filter(Boolean);
const allSrc = collect(UI_SRC)
  .map((f) => readFileSync(f, "utf8"))
  .join("\n");
for (const name of exported) {
  if (!new RegExp(`\\b${name}\\b`).test(allSrc)) {
    problems.push(
      `src/index.ts 导出了 ${name}，但源文件里找不到实现 —— 出口与实现漂移了。`,
    );
  }
}

if (problems.length > 0) {
  console.error("✗ packages/ui 客户端边界核对失败：");
  for (const p of problems) console.error(`  · ${p}`);
  process.exit(1);
}
console.log("✓ packages/ui 客户端边界核对通过");
