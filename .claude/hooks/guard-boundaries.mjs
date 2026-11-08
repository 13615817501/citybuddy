#!/usr/bin/env node
/**
 * PreToolUse 钩子：写入前的边界守卫。
 *
 * 阻断规则（exit 2）：
 *  - 写入生成物（packages/api-client/src/generated/**）
 *  - 写入归档目录（openspec/changes/archive/**）
 *  - 写入密钥类文件（.env / *.pem / *.key）
 *
 * 提示规则（exit 0，仅向 Claude 传递提醒）：
 *  - 改动 packages/shared/src/contracts/** 时提醒跑 pnpm codegen
 *  - 改动 apps/api/prisma/schema.prisma 时提醒生成迁移
 *
 * 输入：stdin 上的 JSON，含 tool_name / tool_input。
 */
import { readFileSync } from "node:fs";
import { dirname, join, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 仓库根目录 —— 按脚本自身位置推算，**不依赖 cwd**。
 *
 * 为什么必须这样：钩子的执行目录不保证是仓库根。ROOT 一旦错位，
 * `relative(ROOT, abs)` 就会算出 `../../packages/...` 这种路径，
 * 所有正则都匹配不上 —— **守卫会静默放行它本该拦住的一切**。
 *
 * 这比「守卫失效」更危险：边界守卫是最后一道防线，
 * 它一旦形同虚设，被拦的写操作会直接落到文件上。
 *
 * 与 apps/api/scripts/eval-retrieval.mjs 同一套写法。
 */
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SCRIPT_DIR, "..", "..");

const BLOCK_PATTERNS = [
  {
    re: /^packages[\\/]api-client[\\/]src[\\/]generated[\\/]/,
    why: "生成物不可手改，请运行 pnpm codegen",
  },
  {
    re: /^openspec[\\/]changes[\\/]archive[\\/]/,
    why: "归档目录只读，历史不可篡改",
    // archive/README.md 是目录说明文档，允许维护
    allow: /^openspec[\\/]changes[\\/]archive[\\/]README\.md$/,
  },
  {
    re: /(^|[\\/])\.env(\.[^\\/]*)?$/,
    why: "密钥文件禁止写入",
    // .env.example / .env.template 是模板，允许编辑
    allow: /(^|[\\/])\.env.*\.(example|template|sample)$/,
  },
  { re: /\.(pem|key|p12|pfx)$/, why: "密钥文件禁止写入" },
  { re: /(^|[\\/])secrets?[\\/]/, why: "密钥目录禁止写入" },
];

const HINTS = [
  {
    re: /^packages[\\/]shared[\\/]src[\\/]contracts[\\/]/,
    message:
      "契约已变更：记得运行 `pnpm codegen` 重新生成 packages/api-client。",
  },
  {
    re: /^apps[\\/]api[\\/]prisma[\\/]schema\.prisma$/,
    message: "Prisma schema 已变更：记得运行 `pnpm db:migrate` 生成迁移。",
  },
  {
    re: /^apps[\\/]ai-service[\\/]app[\\/]prompts[\\/]/,
    message:
      "Prompt 已变更：记得递增文件头部的 version，并跑一次 harness/evals 的 AI 评测。",
  },
];

function readStdin() {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function targetPaths(input) {
  const p = input?.file_path ?? input?.path ?? input?.filePath;
  if (!p) return [];
  const abs = isAbsolute(p) ? p : `${ROOT}/${p}`;
  return [relative(ROOT, abs).replace(/\\/g, "/")];
}

let payload = {};
try {
  payload = JSON.parse(readStdin() || "{}");
} catch {
  // 解析不了就等于没做校验 —— 对边界守卫来说必须 fail-closed
  console.error(
    "边界守卫无法解析工具输入，已阻断本次写入。请检查钩子输入格式。",
  );
  process.exit(2);
}

const paths = targetPaths(payload.tool_input ?? {});
let blocked = false;
const hints = [];

for (const p of paths) {
  for (const rule of BLOCK_PATTERNS) {
    if (rule.allow?.test(p)) continue;
    if (rule.re.test(p)) {
      console.error(`边界拦截：禁止写入 ${p} —— ${rule.why}`);
      blocked = true;
    }
  }
  for (const hint of HINTS) {
    if (hint.re.test(p)) hints.push(hint.message);
  }
}

if (blocked) process.exit(2);
for (const h of hints) console.error(`提示：${h}`);
process.exit(0);
