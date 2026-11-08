#!/usr/bin/env node
/**
 * 格式检查钩子的行为测试。
 *
 * 它用 exit 2 表示「有提示」，stderr 会回传给 Claude —— 所以要验两件事：
 *   1. 有问题时确实提示了（exit 2 + stderr 非空）
 *   2. 没问题时确实不提示（exit 0）
 *
 * 用法：node .claude/hooks/format-check.test.mjs
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const HOOK = join(SCRIPT_DIR, "format-check.mjs");
const REPO_ROOT = join(SCRIPT_DIR, "..", "..");

/** 跑一次格式检查钩子 */
function runCheck(filePath, cwd = REPO_ROOT) {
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

// 在临时目录造几个文件（临时目录必须在仓库外，避免被守卫/检查误判）
const tmp = mkdtempSync(join(tmpdir(), "fmt-check-"));

try {
  const good = join(tmp, "good.ts");
  writeFileSync(good, "export const a = 1;\n");

  const noNewline = join(tmp, "no-newline.ts");
  writeFileSync(noNewline, "export const a = 1;");

  const trailing = join(tmp, "trailing.ts");
  writeFileSync(trailing, "export const a = 1;   \n");

  const anyType = join(tmp, "any.ts");
  writeFileSync(anyType, "export const a: any = 1;\n");

  const notChecked = join(tmp, "skip.bin");
  writeFileSync(notChecked, "whatever");

  console.log("\n该提示的（exit 2 + stderr 非空）:");
  for (const [name, p] of [
    ["文件末尾缺少换行", noNewline],
    ["行尾空白", trailing],
    ["出现 any", anyType],
  ]) {
    const r = runCheck(p);
    check(
      name,
      r.exitCode === 2 && r.stderr.includes("格式检查提示"),
      `exit=${r.exitCode} stderr=${r.stderr.trim().slice(0, 70)}`,
    );
  }

  console.log("\n不该提示的（exit 0）:");
  for (const [name, p] of [
    ["规范文件", good],
    ["未检查的扩展名", notChecked],
  ]) {
    const r = runCheck(p);
    check(
      name,
      r.exitCode === 0,
      `exit=${r.exitCode} stderr=${r.stderr.trim().slice(0, 70)}`,
    );
  }

  console.log("\ncwd 不在仓库根时是否仍然有效:");
  {
    // 绝对路径 + 别的 cwd：rel 路径算错会导致扩展名判断失败、悄悄跳过检查
    const r = runCheck(anyType, join(REPO_ROOT, "apps"));
    check(
      "从子目录执行仍能检测 any（绝对路径）",
      r.exitCode === 2,
      `exit=${r.exitCode} stderr=${r.stderr.trim().slice(0, 70)}`,
    );
  }

  console.log("\n异常输入（不应误报）:");
  {
    const res = spawnSync(process.execPath, [HOOK], {
      input: "不是 JSON",
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    check("非法 JSON -> 静默跳过", res.status === 0, `exit=${res.status}`);
  }
  {
    const res = spawnSync(process.execPath, [HOOK], {
      input: JSON.stringify({
        tool_name: "Bash",
        tool_input: { command: "ls" },
      }),
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    check("无 file_path -> 静默跳过", res.status === 0, `exit=${res.status}`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n通过 ${passed}，失败 ${failed}`);
process.exit(failed === 0 ? 0 : 1);
