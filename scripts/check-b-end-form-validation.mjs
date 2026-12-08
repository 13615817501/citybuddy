#!/usr/bin/env node
/**
 * B 端表单校验规范的机械守卫 —— 对应
 * [`harness/conventions/b-end-form-validation.md`](../harness/conventions/b-end-form-validation.md)。
 *
 * ## 为什么要有这个脚本
 *
 * 约定写在文档里会被忘掉。**规则要落成机械守卫**（见记忆里的那条规矩），
 * 所以这里把能静态判的三条做成检查，挂在 `apps/admin` 的 lint 里
 * （`pnpm --filter @citybuddy/admin lint` 会跑它）：
 *
 * 1. **严禁「选填」**：规范 §1 —— 非必填字段不许在 Label 旁用「选填」二字；
 * 2. **手机号正则唯一**：规范 §3 —— 大陆手机号只认 `/^1[3-9]\d{9}$/`，
 *    全站只允许**这一份**（别处再抄一份必然漂移）；
 * 3. **必填星号存在**：规范 §1 —— 星号用红色 `text-rose-500`，
 *    组件里必须真的渲染它（有人把星号删了要红）。
 *
 * ⚠️ 规范里**判不了静态**的部分（onBlur vs onSubmit 的时机、提交聚焦）
 * 由人工 review + e2e 兜着，不要指望这个脚本。
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ADMIN_SRC = path.join(REPO_ROOT, "apps/admin/src");

/** 递归收集 admin 源码里的 .tsx 文件。 */
function collect(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...collect(full));
    else if (full.endsWith(".tsx") || full.endsWith(".ts")) out.push(full);
  }
  return out;
}

const files = collect(ADMIN_SRC);
const problems = [];

// ① 严禁「选填」
for (const file of files) {
  const text = readFileSync(file, "utf8");
  if (text.includes("选填")) {
    problems.push(
      `「选填」出现在 ${path.relative(REPO_ROOT, file)} —— 规范 §1：非必填字段不加星号，也不用「选填」二字占视觉空间。`,
    );
  }
}

// ② 手机号正则只允许一份
const phoneRegexFiles = files.filter((f) =>
  readFileSync(f, "utf8").includes("^1[3-9]\\d{9}$"),
);
if (phoneRegexFiles.length === 0) {
  problems.push(
    "admin 源码里找不到 `/^1[3-9]\\d{9}$/` —— 规范 §3 的手机号校验必须用这一份正则。",
  );
} else if (phoneRegexFiles.length > 1) {
  problems.push(
    `手机号正则出现在 ${phoneRegexFiles.length} 个文件里（${phoneRegexFiles
      .map((f) => path.relative(REPO_ROOT, f))
      .join("、")}）—— 规范 §3 只允许一份，散落多处必然漂移。`,
  );
}

// ③ 必填星号必须真的渲染
const hasAsterisk = files.some((f) =>
  readFileSync(f, "utf8").includes("text-rose-500"),
);
if (!hasAsterisk) {
  problems.push(
    "admin 源码里找不到红色星号（text-rose-500）—— 规范 §1：必填字段 Label 前必须加红色星号。",
  );
}

if (problems.length > 0) {
  console.error("✗ B 端表单校验规范核对失败：");
  for (const p of problems) console.error(`  · ${p}`);
  console.error(
    "\n规范原文：harness/conventions/b-end-form-validation.md",
  );
  process.exit(1);
}

console.log("✓ B 端表单校验规范核对通过（harness/conventions/b-end-form-validation.md）");
