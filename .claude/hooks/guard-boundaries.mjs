#!/usr/bin/env node
/**
 * PreToolUse 钩子：写入前的边界守卫。
 *
 * 阻断规则（exit 2）：
 *  - 写入生成物（packages/api-client/src/generated/**）
 *  - 写入归档目录（openspec/archive/**）
 *  - 写入密钥类文件（.env / *.pem / *.key）
 *
 * 提示规则（exit 0，仅向 Claude 传递提醒）：
 *  - 改动 packages/shared/src/contracts/** 时提醒跑 pnpm codegen
 *  - 改动 apps/api/prisma/schema.prisma 时提醒生成迁移
 *
 * 输入：stdin 上的 JSON，含 tool_name / tool_input。
 */
import { readFileSync } from 'node:fs';
import { relative, isAbsolute } from 'node:path';

const ROOT = process.cwd();

const BLOCK_PATTERNS = [
  { re: /^packages[\\/]api-client[\\/]src[\\/]generated[\\/]/, why: '生成物不可手改，请运行 pnpm codegen' },
  { re: /^openspec[\\/]archive[\\/]/, why: '归档目录只读，历史不可篡改' },
  { re: /(^|[\\/])\.env(\.|$)/, why: '密钥文件禁止写入' },
  { re: /\.(pem|key|p12|pfx)$/, why: '密钥文件禁止写入' },
  { re: /(^|[\\/])secrets?[\\/]/, why: '密钥目录禁止写入' },
];

const HINTS = [
  {
    re: /^packages[\\/]shared[\\/]src[\\/]contracts[\\/]/,
    message: '契约已变更：记得运行 `pnpm codegen` 重新生成 packages/api-client。',
  },
  {
    re: /^apps[\\/]api[\\/]prisma[\\/]schema\.prisma$/,
    message: 'Prisma schema 已变更：记得运行 `pnpm db:migrate` 生成迁移。',
  },
  {
    re: /^apps[\\/]ai-service[\\/]app[\\/]prompts[\\/]/,
    message: 'Prompt 已变更：记得递增文件头部的 version，并跑一次 harness/evals 的 AI 评测。',
  },
];

function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function targetPaths(input) {
  const p = input?.file_path ?? input?.path ?? input?.filePath;
  if (!p) return [];
  const abs = isAbsolute(p) ? p : `${ROOT}/${p}`;
  return [relative(ROOT, abs).replace(/\\/g, '/')];
}

let payload = {};
try {
  payload = JSON.parse(readStdin() || '{}');
} catch {
  process.exit(0);
}

const paths = targetPaths(payload.tool_input ?? {});
let blocked = false;
const hints = [];

for (const p of paths) {
  for (const rule of BLOCK_PATTERNS) {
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
