#!/usr/bin/env node
/**
 * 边界守卫的行为测试。
 *
 * 守卫的价值全在「该拦的拦住」。一个从不触发的守卫等于没有守卫 ——
 * 所以这里逐条验证阻断规则，并额外验证 cwd 不在仓库根时是否仍然有效。
 *
 * 用法：node .claude/hooks/guard-boundaries.test.mjs
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const HOOK = join(SCRIPT_DIR, "guard-boundaries.mjs");
const REPO_ROOT = join(SCRIPT_DIR, "..", "..");

/** 跑一次守卫，返回 { exitCode, stderr } */
function runGuard(filePath, cwd = REPO_ROOT) {
  const payload = JSON.stringify({
    tool_name: "Write",
    tool_input: { file_path: filePath, content: "x" },
  });
  const res = spawnSync(process.execPath, [HOOK], {
    input: payload,
    cwd,
    encoding: "utf8",
  });
  return { exitCode: res.status, stderr: res.stderr };
}

let passed = 0;
let failed = 0;

function check(name, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? "  → " + detail : ""}`);
  }
}

// ---------------------------------------------------------------- 阻断规则
console.log("\n应被拦截（exit 2）:");

const blocked = [
  ["生成物 packages/api-client", "packages/api-client/src/generated/foo.ts"],
  [
    "归档目录 openspec/changes/archive",
    "openspec/changes/archive/0001-x/proposal.md",
  ],
  ["密钥文件 .env", ".env"],
  ["密钥文件 .env.local", ".env.local"],
  ["证书 .pem", "certs/server.pem"],
  ["私钥 .key", "certs/server.key"],
  ["密钥目录 secrets/", "secrets/db.json"],
  ["密钥目录 config/secrets/", "config/secrets/db.json"],
  ["绝对路径指向生成物", `${REPO_ROOT}/packages/api-client/src/generated/x.ts`],
];

for (const [name, p] of blocked) {
  const r = runGuard(p);
  check(
    name,
    r.exitCode === 2,
    `exit=${r.exitCode} stderr=${r.stderr.trim().slice(0, 90)}`,
  );
}

// ---------------------------------------------------------------- 允许规则
console.log("\n应被允许（exit 0）:");

const allowed = [
  ["归档目录的 README（目录说明文档）", "openspec/changes/archive/README.md"],
  [".env.example 模板", ".env.example"],
  ["普通源码", "apps/api/src/modules/discovery/discovery.service.ts"],
  ["契约文件（只提示不阻断）", "packages/shared/src/contracts/activity.ts"],
  ["schema.prisma（只提示不阻断）", "apps/api/prisma/schema.prisma"],
  [
    "prompt 文件（只提示不阻断）",
    "apps/ai-service/app/prompts/extract-intent.md",
  ],
];

for (const [name, p] of allowed) {
  const r = runGuard(p);
  check(
    name,
    r.exitCode === 0,
    `exit=${r.exitCode} stderr=${r.stderr.trim().slice(0, 90)}`,
  );
}

// ---------------------------------------------------------------- 提示规则
console.log("\n提示规则（exit 0 但有 stderr 提示）:");
for (const [name, p] of [
  ["契约变更 -> codegen", "packages/shared/src/contracts/activity.ts"],
  ["schema 变更 -> migrate", "apps/api/prisma/schema.prisma"],
  ["prompt 变更 -> 评测", "apps/ai-service/app/prompts/extract-intent.md"],
]) {
  const r = runGuard(p);
  check(
    name,
    r.exitCode === 0 && r.stderr.includes("提示："),
    `stderr=${r.stderr.trim().slice(0, 80)}`,
  );
}

// ---------------------------------------------------------------- 解析失败
console.log("\n异常输入（必须 fail-closed）:");
{
  const res = spawnSync(process.execPath, [HOOK], {
    input: "这不是 JSON",
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  check("非法 JSON -> 阻断", res.status === 2, `exit=${res.status}`);
}

// ---------------------------------------------------------------- cwd 无关性
console.log("\ncwd 不在仓库根时是否仍然有效:");

// 相对路径形式
{
  const r = runGuard(
    "packages/api-client/src/generated/foo.ts",
    join(REPO_ROOT, "apps"),
  );
  check(
    "从子目录执行仍能拦截生成物（相对路径）",
    r.exitCode === 2,
    `exit=${r.exitCode} stderr=${r.stderr.trim().slice(0, 90)}`,
  );
}

// 绝对路径形式 —— 这一条曾经漏判：
// ROOT 取 process.cwd() 时，相对仓库根的绝对路径会算出 ../../packages/...，
// 所有正则都匹配不上，守卫对本该拦的写操作静默放行。
{
  const r = runGuard(
    join(REPO_ROOT, "packages", "api-client", "src", "generated", "types.ts"),
    join(REPO_ROOT, "apps"),
  );
  check(
    "从子目录执行仍能拦截生成物（绝对路径）",
    r.exitCode === 2,
    `exit=${r.exitCode} stderr=${r.stderr.trim().slice(0, 90)}`,
  );
}

// 密钥文件同样要覆盖
{
  const r = runGuard(join(REPO_ROOT, ".env"), join(REPO_ROOT, "apps"));
  check(
    "从子目录执行仍能拦截 .env（绝对路径）",
    r.exitCode === 2,
    `exit=${r.exitCode} stderr=${r.stderr.trim().slice(0, 90)}`,
  );
}

console.log(`\n通过 ${passed}，失败 ${failed}`);
process.exit(failed === 0 ? 0 : 1);
