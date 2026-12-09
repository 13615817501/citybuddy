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
 * 1. **严禁「选填 / 可省略」**：规范 §1 —— 只标必填（红星），不标非必填；
 * 2. **手机号正则唯一**：规范 §3 —— 大陆手机号只认 `/^1[3-9]\d{9}$/`，
 *    全站只允许**这一份**（别处再抄一份必然漂移）；
 * 3. **必填星号存在**：规范 §1 —— 星号用红色 `text-rose-500`，
 *    组件里必须真的渲染它（有人把星号删了要红）；
 * 4. **错误提示走统一组件**：规范 §4 —— 错误红字必须用
 *    `components/ui/FieldError`（统一 `text-rose-500` + `role="alert"` +
 *    绝对定位不占流），不许各处内联手写；
 * 5. **错误节点在控件下方**：规范 §4「错误提示位置」—— 每一处 `<FieldError`
 *    的上方（同一区块内）必须能看到它所属的控件，否则就是「挤在 Label 行里」
 *    ——那会把输入框往下顶，整行 Grid 错位；
 * 6. **报错态边框存在**：规范 §4「输入框报错态」—— 红边 + 红晕
 *    （`border-rose-500` + `focus:ring-rose-500/20`）必须在 admin 源码里存在。
 *
 * ⚠️ 规范里**判不了静态**的部分（onBlur vs onSubmit 的时机、提交聚焦）
 * 由人工 review + e2e 兜着，不要指望这个脚本。
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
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

/** 读源码时**去掉注释** —— 注释里提到 absolute / pb-5 / 选填 这些词不该被判成违规。 */
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const files = collect(ADMIN_SRC);
const problems = [];

// ① 严禁「选填」
for (const file of files) {
  const text = stripComments(readFileSync(file, "utf8"));
  if (text.includes("选填") || text.includes("可省略")) {
    problems.push(
      `「选填 / 可省略」出现在 ${path.relative(REPO_ROOT, file)} —— 规范 §1：只标必填（红星），不标非必填。`,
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

// ④ 错误提示必须走统一组件 FieldError
const fieldErrorPath = path.join(ADMIN_SRC, "components/ui/FieldError.tsx");
if (!existsSync(fieldErrorPath)) {
  problems.push(
    "缺少 components/ui/FieldError.tsx —— 规范 §4：错误红字必须由统一组件渲染（统一颜色 / role=alert / 预留高度）。",
  );
} else {
  const fieldError = stripComments(readFileSync(fieldErrorPath, "utf8"));
  for (const [needle, why] of [
    ['role="alert"', 'role="alert"'],
    ["text-rose-500", "text-rose-500"],
    ["block", "block（流式块级元素）"],
    ["text-xs", "text-xs"],
    ["mt-1", "mt-1（紧贴控件下沿）"],
  ]) {
    if (!fieldError.includes(needle)) {
      problems.push(
        `components/ui/FieldError.tsx 里缺少 ${why} —— 规范 §4。`,
      );
    }
  }
  if (fieldError.includes("absolute")) {
    problems.push(
      "components/ui/FieldError.tsx 里用了 absolute —— 规范 §5：错误提示走流式布局（block mt-1）；绝对定位会让红字浮在预留空白里，下方出现断崖式空档。",
    );
  }
  if (fieldError.includes("min-h-[") || fieldError.includes("pb-")) {
    problems.push(
      "components/ui/FieldError.tsx 里预留了高度（min-h- / pb-）—— 规范 §5：不为错误提示预留固定高度，未报错时那一片空白是纯噪音。",
    );
  }
}

// ⑤ 处理表单错误的组件必须用 FieldError（不许内联手写错误节点）
for (const file of files) {
  const text = stripComments(readFileSync(file, "utf8"));
  if (!/\berrors\./.test(text)) continue;
  if (!text.includes("FieldError")) {
    problems.push(
      `${path.relative(REPO_ROOT, file)} 处理了表单错误（errors.）却没有用 FieldError —— 规范 §4：错误提示必须走统一组件。`,
    );
  }
}

// ⑥ 每一处 <FieldError> 的上方必须能看到它所属的控件
const CONTROL_TAGS = [
  // 复合盒（人数、费用）不是 input，但也是控件
  "controlSurface",
  // 身份选择器是一组 radio，同样是控件
  "official-host",
  "<input",
  "<textarea",
  "<CustomSelect",
  "<CustomDatePicker",
  "<CustomTimePicker",
];
for (const file of files) {
  const lines = stripComments(readFileSync(file, "utf8")).split("\n");
  lines.forEach((line, index) => {
    if (!line.includes("<FieldError")) return;
    const window = lines
      .slice(Math.max(0, index - 45), index)
      .join("\n");
    if (!CONTROL_TAGS.some((tag) => window.includes(tag))) {
      problems.push(
        `${path.relative(REPO_ROOT, file)}:${index + 1} 的 <FieldError> 上方没有控件 —— 规范 §4：错误提示必须紧贴控件正下方（挤在 Label 行里会顶歪整行 Grid）。`,
      );
    }
    // 规范 §5：含错误提示的多列 Grid 必须 items-start（某列被红字撑高时
    // 不许把邻居顶歪）—— 文件里只要渲染了 <FieldError>，就该有这层保护
    if (!lines.join("\n").includes("items-start")) {
      problems.push(
        `${path.relative(REPO_ROOT, file)} 渲染了 <FieldError> 但没有 items-start —— 规范 §5：多列 Grid 必须 items-start，红字撑高本列时不能顶歪邻居。`,
      );
    }
  });
}

// ⑦ 报错态边框（红边 + 红晕）必须存在
const adminSource = files.map((f) => readFileSync(f, "utf8")).join("\n");
if (!adminSource.includes("border-rose-500")) {
  problems.push(
    "admin 源码里找不到 border-rose-500 —— 规范 §4：字段报错时边框必须变红。",
  );
}
if (!adminSource.includes("ring-rose-500/20")) {
  problems.push(
    "admin 源码里找不到 focus:ring-rose-500/20 —— 规范 §4：字段报错聚焦时必须带红色外发光。",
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
