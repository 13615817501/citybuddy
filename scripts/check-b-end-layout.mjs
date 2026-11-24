/**
 * B 端布局与滚动规范的机械守卫（`harness/conventions/b-end-layout.md`）。
 *
 * **为什么要有这个脚本**：规范写进文档不等于生效 —— 下一次还原设计稿时，
 * 「`h-screen overflow-hidden` 一屏锁死」或「主内容区 `overflow-y-auto` 嵌套滚动」
 * 会作为「照稿实现」悄悄回来。CI 的 lint 跑这个脚本，违规直接红。
 *
 * 检查项（与规范条目一一对应）：
 *  §2.1 控制台内页：`(console)` 下禁止 `overflow-y-auto` 与 `h-[calc(100vh…` 固定高度；
 *       顶栏必须 `sticky top-0`；侧边栏必须 `fixed` + `h-screen`；
 *  §2.2 登录页：必须 `min-h-screen`，禁止 `h-screen` 与 `<main>` 上的 `overflow-hidden`。
 *
 * 用法：`node scripts/check-b-end-layout.mjs`（已接入 `pnpm --filter @citybuddy/admin lint`）
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const ADMIN_SRC = join(ROOT, "apps/admin/src");

const violations = [];

/**
 * 扫之前**剥掉注释** —— 否则规范说明里引用字面量（如注释里写「严禁 h-screen」）
 * 会把自己判成违规（实测抓到过）。只剥注释，不动字符串字面量。
 */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

function read(rel) {
  return stripComments(readFileSync(join(ADMIN_SRC, rel), "utf8"));
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, acc);
    else if (name.endsWith(".tsx") || name.endsWith(".ts")) acc.push(full);
  }
  return acc;
}

// ---------- §2.1 控制台内页 ----------
const consoleDir = join(ADMIN_SRC, "app/(console)");
for (const file of walk(consoleDir)) {
  const src = stripComments(readFileSync(file, "utf8"));
  const rel = file.slice(ADMIN_SRC.length + 1).replaceAll("\\", "/");
  if (/overflow-y-auto/.test(src)) {
    violations.push(`${rel}: 控制台内页禁止 overflow-y-auto（规范 §2.1 页面级自然滚动）`);
  }
  if (/h-\[calc\(100vh/.test(src)) {
    violations.push(`${rel}: 主内容区禁止固定高度 h-[calc(100vh…)]（规范 §2.1）`);
  }
}

const header = read("components/admin-header.tsx");
if (!/sticky top-0/.test(header)) {
  violations.push("components/admin-header.tsx: 顶栏必须 sticky top-0（规范 §2.1）");
}
if (/z-40/.test(header) && !/z-50/.test(header)) {
  violations.push("components/admin-header.tsx: 顶栏层级应 z-50（规范 §2.1）");
}

const sidebar = read("components/admin-sidebar.tsx");
if (!/fixed /.test(sidebar) || !/h-screen/.test(sidebar)) {
  violations.push("components/admin-sidebar.tsx: 侧边栏必须 fixed + h-screen（规范 §2.1）");
}

// ---------- §2.2 登录页 ----------
const login = read("app/login/page.tsx");
if (!/min-h-screen/.test(login)) {
  violations.push("app/login/page.tsx: 外层必须 min-h-screen（规范 §2.2）");
}
// ⚠️ 用 lookbehind 排除 min-h-screen —— `\bh-screen\b` 会在 "min-h-screen"
// 内部的连字符处断词，把合法写法误报成违规（自测时抓到过）
if (/(?<!min-)h-screen/.test(login)) {
  violations.push("app/login/page.tsx: 禁止 h-screen 死锁高度（规范 §2.2）");
}
const mainTag = login.match(/<main[^>]*>/)?.[0] ?? "";
if (/overflow-hidden/.test(mainTag)) {
  violations.push("app/login/page.tsx: <main> 禁止 overflow-hidden（小屏要能自然滚动，规范 §2.2）");
}

// ---------- 输出 ----------
if (violations.length > 0) {
  console.error("✖ B 端布局规范违规（harness/conventions/b-end-layout.md）：");
  for (const v of violations) console.error("  - " + v);
  process.exit(1);
}
console.log("✓ B 端布局规范核对通过（harness/conventions/b-end-layout.md）");
