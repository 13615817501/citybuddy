#!/usr/bin/env node
/**
 * 分支守卫的行为测试。
 *
 * 守卫的价值全在「该拦的拦住」——
 * **放行得太宽**会让复用上一个模块的分支溜过去，
 * **拦得太死**会挡住合并后在 main 上补交接单这种既有流程。
 *
 * 用法：node .claude/hooks/guard-git-branch.test.mjs
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const HOOK = join(SCRIPT_DIR, "guard-git-branch.mjs");

let passed = 0;
let failed = 0;

function check(name, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

/** 造一个「有若干进行中 change」的临时目录。 */
function makeChangesDir(names) {
  const dir = mkdtempSync(join(tmpdir(), "cb-branch-guard-"));
  for (const name of names) {
    mkdirSync(join(dir, name), { recursive: true });
  }
  return dir;
}

/** 跑一次守卫。 */
function runGuard(branch, changesDir) {
  const res = spawnSync(process.execPath, [HOOK], {
    encoding: "utf8",
    env: {
      ...process.env,
      CB_GIT_BRANCH: branch,
      CB_CHANGES_DIR: changesDir,
    },
  });
  return { exitCode: res.status, stderr: res.stderr };
}

const dir = makeChangesDir(["0008b-c-detail-and-plaza"]);

console.log("该拦的拦住：");

check(
  "在别的 change 的分支上提交 → 阻断",
  runGuard("feat/0008a-1-c-base-and-auth", dir).exitCode === 2,
);
check(
  "阻断信息说清了当前分支与进行中的 change",
  runGuard("feat/0008a-1-c-base-and-auth", dir).stderr.includes(
    "0008b-c-detail-and-plaza",
  ),
);
check(
  "分支与 change 完全对不上 → 也阻断",
  runGuard("feat/whatever", dir).exitCode === 2,
);

console.log("不该拦的不拦：");

check(
  "分支就是正在做的 change → 放行",
  runGuard("feat/0008b-c-detail-and-plaza", dir).exitCode === 0,
);
check(
  "分支带短描述后缀（feat/<id>-<短描述>）→ 放行",
  runGuard("feat/0008b-c-detail-and-plaza-plaza", dir).exitCode === 0,
);
check(
  "main 上提交（合并后补交接单）→ 放行",
  runGuard("main", dir).exitCode === 0,
);
check(
  "fix/ 分支不绑定 change → 放行",
  runGuard("fix/some-bug", dir).exitCode === 0,
);
check(
  "chore/ 分支 → 放行",
  runGuard("chore/deps", dir).exitCode === 0,
);

console.log("没有进行中的 change 时：");

const emptyDir = makeChangesDir([]);
check(
  "没有进行中的 change → 放行（归档后的收尾提交）",
  runGuard("feat/0008b-c-detail-and-plaza", emptyDir).exitCode === 0,
);

rmSync(dir, { recursive: true, force: true });
rmSync(emptyDir, { recursive: true, force: true });

console.log(`\n${passed} 通过，${failed} 失败`);
process.exit(failed === 0 ? 0 : 1);
