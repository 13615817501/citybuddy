#!/usr/bin/env node
/**
 * PostToolUse 钩子：改动后的轻量格式检查。
 *
 * 只做「便宜且高价值」的检查，避免每次编辑都跑全量 prettier：
 *  - 文件是否以换行结尾
 *  - 是否混入了 CRLF 之外的行尾空白
 *  - TS/TSX 文件里是否出现 `any`（仅提示）
 *
 * 不阻断开发；exit 2 表示"有提示"，Claude 会看到提示文本。
 */
import { readFileSync } from "node:fs";
import { dirname, join, relative, isAbsolute, extname } from "node:path";
import { fileURLToPath } from "node:url";

// 仓库根按脚本自身位置推算，不依赖 cwd（理由见 guard-boundaries.mjs 的注释）
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SCRIPT_DIR, "..", "..");
const CHECKED = new Set([".ts", ".tsx", ".js", ".jsx", ".vue", ".json", ".md"]);

function readStdin() {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

let payload = {};
try {
  payload = JSON.parse(readStdin() || "{}");
} catch {
  process.exit(0);
}

const input = payload.tool_input ?? {};
const abs = input.file_path
  ? isAbsolute(input.file_path)
    ? input.file_path
    : `${ROOT}/${input.file_path}`
  : null;

if (!abs) process.exit(0);

const rel = relative(ROOT, abs).replace(/\\/g, "/");
if (!CHECKED.has(extname(rel))) process.exit(0);

let content;
try {
  content = readFileSync(abs, "utf8");
} catch {
  process.exit(0);
}

const problems = [];

if (content.length > 0 && !content.endsWith("\n")) {
  problems.push(`${rel}: 文件末尾缺少换行符。`);
}

if (/[ \t]+\n/.test(content)) {
  problems.push(
    `${rel}: 存在行尾空白，运行 \`pnpm exec prettier --write ${rel}\`。`,
  );
}

if ([".ts", ".tsx"].includes(extname(rel))) {
  const anys = content.match(/:\s*any\b|<any>/g);
  if (anys) {
    problems.push(
      `${rel}: 检测到 ${anys.length} 处 any，改用 unknown + 类型收窄或具体类型。`,
    );
  }
}

if (problems.length > 0) {
  console.error(`格式检查提示：\n- ${problems.join("\n- ")}`);
  process.exit(2);
}

process.exit(0);
