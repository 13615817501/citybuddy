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
 *  §2.2 登录页：必须 `min-h-screen`，禁止 `h-screen` 与 `<main>` 上的 `overflow-hidden`；
 *       一个文档只允许一个 `<main>`（嵌套会让下面的检查只验到外层）；
 *       主卡片必须带流式高度锁 `h-[80vh] min-h-[…] max-h-[850px]`；
 *       禁止高度媒体查询缩字号/缩核心元素；营销区严禁 `hidden`。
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
  if (/h-\[80vh\]/.test(src)) {
    violations.push(`${rel}: 控制台内页禁止固定高度 h-[80vh]（规范 §2.1 自然流）`);
  }
}

const header = read("components/admin-header.tsx");
if (!/sticky top-0/.test(header)) {
  violations.push("components/admin-header.tsx: 顶栏必须 sticky top-0（规范 §2.1）");
}
// ⚠️ 层级要**正面断言具体值**，不能只拦某一个错值 ——
// 旧写法 `/z-40/.test(header) && !/z-50/` 在顶栏写成 z-30 时静默放行并报「✓ 通过」，
// 于是文档写 z-50、代码是 z-30、守卫说没问题，三方不一致还没人发现（实测漏过）。
if (!/\bz-30\b/.test(header)) {
  violations.push(
    "components/admin-header.tsx: 顶栏层级必须 z-30（规范 §2.1 层级表；占 z-50 会压住弹窗/抽屉）",
  );
}

const sidebar = read("components/admin-sidebar.tsx");
if (!/fixed /.test(sidebar) || !/h-screen/.test(sidebar)) {
  violations.push("components/admin-sidebar.tsx: 侧边栏必须 fixed + h-screen（规范 §2.1）");
}
if (!/\bz-40\b/.test(sidebar)) {
  violations.push(
    "components/admin-sidebar.tsx: 侧边栏层级必须 z-40（规范 §2.1 层级表；须高于顶栏、低于浮层）",
  );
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
// ⚠️ 检查**所有** <main>，不能只看第一个 —— 旧写法 `match(/<main[^>]*>/)?.[0]`
// 在「外层 main 包一张卡片 main」的嵌套结构下只验外层，卡片上的 overflow-hidden
// 直接漏网（实测漏过）。HTML 规范本身也要求一个文档最多一个 <main>。
const mainTags = [...login.matchAll(/<main\b[^>]*>/g)].map((m) => m[0]);
if (mainTags.length !== 1) {
  violations.push(
    `app/login/page.tsx: 一个文档只允许一个 <main>（当前 ${mainTags.length} 个）—— 嵌套会让无障碍层级与本守卫同时失效（规范 §2.2）`,
  );
}
for (const tag of mainTags) {
  if (/overflow-hidden/.test(tag)) {
    violations.push("app/login/page.tsx: <main> 禁止 overflow-hidden（小屏要能自然滚动，规范 §2.2）");
  }
}

// ---------- §2.2 流式高度锁 + 防挤压 ----------
// ① 全屏独立页**禁止**用高度媒体查询缩字号 / 缩核心元素 —— Compact Mode 已废弃，
//    三轮返工的结论是「只靠高度锁 + Flex 分配」，媒体查询压出来就是压扁失真；
// ② 主卡片必须带流式高度锁三件套 `h-[80vh]` + `min-h-[…]` + `max-h-[850px]`；
// ③ 营销区严禁 hidden（历史教训：左半屏剩一块空深色板）。
if (/\[@media\(max-height:/.test(login)) {
  violations.push(
    "app/login/page.tsx: 全屏独立页禁止用高度媒体查询缩字号/缩核心元素 —— 矮视口靠高度锁 + Flex 分配（规范 §2.2 防挤压）",
  );
}
if (
  !/h-\[80vh\]/.test(login) ||
  !/min-h-\[\d+px\]/.test(login) ||
  !/max-h-\[850px\]/.test(login)
) {
  violations.push(
    "app/login/page.tsx: 主卡片必须带流式高度锁 h-[80vh] + min-h-[…] + max-h-[850px]（规范 §2.2）",
  );
}
if (/relative z-10[^>]*\bhidden\b/.test(login)) {
  violations.push(
    "app/login/page.tsx: 营销区（雷达卡 / 底部数据卡）严禁 hidden（规范 §2.2）",
  );
}

// ---------- 输出 ----------
if (violations.length > 0) {
  console.error("✖ B 端布局规范违规（harness/conventions/b-end-layout.md）：");
  for (const v of violations) console.error("  - " + v);
  process.exit(1);
}
console.log("✓ B 端布局规范核对通过（harness/conventions/b-end-layout.md）");
