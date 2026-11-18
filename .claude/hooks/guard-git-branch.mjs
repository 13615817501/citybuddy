#!/usr/bin/env node
/**
 * pre-commit 钩子：**分支必须对得上正在做的 change**。
 *
 * 阻断规则（exit 2）：
 *  - 当前有一个**进行中**的 OpenSpec change，而分支是 `feat/<别的 change>`。
 *
 * ⚠️ **为什么要有这条守卫**（真实踩过，2026-11-18）：
 * 在上一个模块的分支上继续做下一个模块 —— 提交历史和 diff 就串到两个 change 里，
 * squash 合并时**分不清哪些改动属于哪个 change**，交接单里写的「N 个 commit」也对不上。
 * 文档里写「每个 change 一个分支」不够 —— **它得被机械拦住**，不然总会有人漏。
 *
 * 允许的情况：
 *  - 分支是 `main` —— 合并**之后**在 main 上补交接单 / 索引是既有流程，不能拦；
 *  - 没有进行中的 change —— 收尾提交（归档后的交接单）不受限；
 *  - 非 `feat/` 分支（`fix/` / `chore/` / `refactor/`）—— 它们不绑定 change id。
 *
 * 输入：不需要 stdin（只看 git 状态与目录）。
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SCRIPT_DIR, "..", "..");
const CHANGES_DIR = join(ROOT, "openspec", "changes");

/**
 * 测试用的注入点（正常运行时**不设**）。
 *
 * 守卫要能被测，就得有办法喂它「当前分支」和「有哪些进行中的 change」——
 * 否则测试只能真的切分支、真的建目录，又脏又不可靠。
 */
const BRANCH_OVERRIDE = process.env.CB_GIT_BRANCH;
const CHANGES_DIR_OVERRIDE = process.env.CB_CHANGES_DIR;

/** 取当前分支名；取不到（detached HEAD 等）就放弃检查。 */
function currentBranch() {
  if (BRANCH_OVERRIDE !== undefined) return BRANCH_OVERRIDE;
  try {
    return execFileSync("git", ["branch", "--show-current"], {
      cwd: ROOT,
      encoding: "utf8",
    }).trim();
  } catch {
    return "";
  }
}

/** 进行中的 change（`openspec/changes/` 下、**没归档**的那些）。 */
function activeChanges() {
  const dir = CHANGES_DIR_OVERRIDE ?? CHANGES_DIR;
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .filter((name) => name !== "archive");
}

/**
 * 分支名与 change id 对不对得上。
 *
 * 分支名是 `feat/<change-id>` 或 `feat/<change-id>-<短描述>` ——
 * 所以两边都可能是对方的前缀（`feat/0008b` 对 `0008b-c-detail-and-plaza`）。
 */
function branchMatchesChange(branchId, changeId) {
  return (
    branchId === changeId ||
    branchId.startsWith(`${changeId}-`) ||
    changeId.startsWith(`${branchId}-`)
  );
}

const branch = currentBranch();
if (!branch) process.exit(0);

// `main` 上提交是既有流程（合并后补交接单 / 索引）—— 不拦
if (branch === "main") process.exit(0);

// 非 `feat/` 分支不绑定 change id —— 不拦
if (!branch.startsWith("feat/")) process.exit(0);

const changes = activeChanges();
if (changes.length === 0) process.exit(0);

const branchId = branch.slice("feat/".length);
const matched = changes.some((change) =>
  branchMatchesChange(branchId, change),
);

if (!matched) {
  process.stderr.write(
    `\n❌ 分支与正在做的 change 对不上\n` +
      `   当前分支：${branch}\n` +
      `   进行中的 change：${changes.join("、")}\n\n` +
      `   规范见 harness/conventions/git.md 的「每个新 change 必须先切分支」——\n` +
      `   每个 change 一个分支，**绝不复用上一个模块的分支**\n` +
      `   （复用会让 diff 与提交历史串到两个 change 里，squash 合并时分不清归属）。\n\n` +
      `   已经在错的分支上写完了？不要 reset 抹掉重来（会丢工作）：\n` +
      `     git checkout -b feat/<正确的 change id>-<短描述>   # 把工作原样带走\n` +
      `     git checkout <原分支> && git reset --hard <合并前的 commit>  # 恢复干净\n\n`,
  );
  process.exit(2);
}

process.exit(0);
