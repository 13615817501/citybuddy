#!/usr/bin/env node
/**
 * 表格吸顶的**机械守卫** —— 对应
 * [`harness/conventions/frontend-ui-conventions.md`](../../harness/conventions/frontend-ui-conventions.md)
 * 的「表格表头强制吸顶」。
 *
 * ## 为什么需要它
 *
 * ⚠️ **`overflow-x-auto` 会静默弄坏表头吸顶**（2026-12-12 实测）：
 *
 * | 表格外层 overflow      | 表头吸住？ | 原因                |
 * | ---------------------- | ---------- | ------------------- |
 * | `overflow-x-auto`      | ❌         | 算成 `(auto, auto)` |
 * | `overflow-hidden`      | ❌         | hidden 也是滚动容器 |
 * | `overflow-x-clip`      | ✅         | `(visible, visible)`|
 *
 * 机制：`position: sticky` 相对的是**最近的滚动容器**，不是视口。
 * 外层一旦成了滚动容器，表头就相对**外层**定位 —— 而外层不垂直滚动 →
 * 表头直接飞出屏幕。**界面上看不出任何异常**，只是「表头没吸住」。
 *
 * 所以：**表格外层一律 `overflow-x-clip`**。这条脚本守住它 ——
 * 否则下次有人「顺手改成 `overflow-x-auto`」（横向滚动更常见）就又坏了，
 * 而且要滚到表格底部才看得出来。
 *
 * 检查项：
 * 1. 表格外层（包着 `<table>` 的那个 div）不许出现 `overflow-x-auto` /
 *    `overflow-hidden`；
 * 2. 表格外层**必须**有 `overflow-x-clip`；
 * 3. 表头必须走 `TableHead` 组件（不许手写 `<thead>` —— 手写就漏吸顶）。
 *
 * 用法：`node scripts/check-b-end-table-sticky.mjs`
 * （已接入 `packages/ui` 的 `lint`）
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const ADMIN_SRC = join(REPO_ROOT, "apps/admin/src");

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

/** 去掉注释与字符串字面量里的干扰。 */
function strip(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .replace(/`[^`]*`/g, "``")
    .replace(/"[^"\n]*"/g, '""');
}

for (const file of collect(ADMIN_SRC)) {
  const rel = relative(REPO_ROOT, file);
  const raw = readFileSync(file, "utf8");
  const src = strip(raw);

  // ① 手写 <thead> → 必须走 TableHead
  if (/<thead[\s>]/.test(src)) {
    problems.push(
      `${rel}: 手写了 <thead> —— 表头必须用 @citybuddy/ui 的 <TableHead>（否则漏吸顶）。`,
    );
  }

  // ② 包着 <table> 的外层 div 的 overflow
  const wrapperRe = /<div className="([^"]*)"[^>]*>\s*(?:\{[^{}]*\})?\s*<Table\b/g;
  for (const m of raw.matchAll(wrapperRe)) {
    const cls = m[1] ?? "";
    if (/overflow-x-auto|overflow-hidden|overflow-auto/.test(cls)) {
      problems.push(
        `${rel}: 表格外层不能用 ${/overflow-hidden/.test(cls) ? "overflow-hidden" : "overflow-x-auto"} —— 它会让外层变成滚动容器，表头吸顶会**静默失效**（规范见 packages/ui/src/components/table.tsx 的实测表）。`,
      );
    }
    if (!/overflow-x-clip/.test(cls)) {
      problems.push(
        `${rel}: 表格外层必须有 overflow-x-clip（既不破坏吸顶，也不产生页面横向滚动条）。`,
      );
    }
  }
}

if (problems.length > 0) {
  console.error("✗ B 端表格吸顶规范核对失败：");
  for (const p of problems) console.error(`  · ${p}`);
  process.exit(1);
}
console.log("✓ B 端表格吸顶规范核对通过");
