#!/usr/bin/env node
/**
 * `pnpm plan` 的**机械守卫** —— 对应
 * [`docs/plan/roadmap.md`](../docs/plan/roadmap.md)「跨模块的待办（别漏）」表里
 * 「`pnpm plan` 读不到 ③ 表」那条（0009b 修）。
 *
 * ## 为什么需要它
 *
 * ⚠️ **「状态输出漏模块」是一个不会报错的 bug**：
 * 旧实现只解析**第一个** `| # | 模块 |` 表、要求每行 **≥7 个单元格**，
 * 于是 ③「交付与作品集」表（6 列）与后置表**永远解析不到**。
 * 实测：0009a 正在实现时，`pnpm plan` 照样输出
 * 「▶ **全部模块已归档**」—— 状态视图在说谎，而且**退出码 0**。
 *
 * 这类错误**不能靠人眼盯输出**：表格一多就会漏看，
 * 而漏看的后果是「按着说谎的状态排期」。
 * 仓库约定：**规则要落成机械守卫，不只写进文档**。
 *
 * ## 检查项
 *
 * 1. **一个模块都不许少** —— roadmap 模块表里的每一行（按 change id）
 *    都必须出现在状态命令的输出里，且**输出的模块行数 == roadmap 的模块行数**
 *    （不许多，也不许少）；
 * 2. **不许把「未归档」说成「全部已归档」** —— 当 roadmap 里有「tasks 全勾选但
 *    目录未归档」的模块时，输出**不得**出现「全部模块已归档」。
 *    第 2 条直接对应 0009a 那次历史事故。
 *
 * ## ⚠️ 为什么守卫**不 import** `plan-status.mjs` 的解析器
 *
 * 守卫要验的是「解析器有没有漏读」，如果它**用同一份解析器**去算期望值，
 * 那么「解析器看不见的东西，守卫也看不见」——
 * 守卫会跟着解析器一起瞎，**永远绿**。
 *
 * 所以这里**独立**实现了一份最小表格切分：判据是
 * 「表头里有 `change` 列 + 行里有**整格**是 `xxxx-xxx` 形式的 change id」，
 * 与 `plan-status.mjs` 的判据（「首列是 `#` 且次列是 `模块`」）**不同源** ——
 * 一个瞎了，另一个还能看见。
 *
 * 用法：`node scripts/check-plan-status.mjs`（已接入根 `pnpm lint`）
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const ROADMAP = join(REPO_ROOT, "docs", "plan", "roadmap.md");
const CHANGES_DIR = join(REPO_ROOT, "openspec", "changes");
const ARCHIVE_DIR = join(CHANGES_DIR, "archive");

/** 整格就是一个 change id（`0009b-portfolio-docs`）。 */
const CHANGE_ID_CELL = /^\x60(\d{4}[a-z0-9]*-[a-z0-9-]+)\x60$/;

/** 状态输出里带反引号的 change id（渲染时保留 roadmap 里的反引号）。 */
const CHANGE_ID_IN_LINE = /\x60(\d{4}[a-z0-9]*-[a-z0-9-]+)\x60/g;

/**
 * **独立**的最小表格切分：把 markdown 里连续的 `|` 行当成一张表。
 *
 * @returns {{ header: string[], rows: string[][] }[]}
 */
export function splitTables(text) {
  const tables = [];
  let current = null;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) {
      current = null;
      continue;
    }
    const cells = trimmed.split("|").slice(1, -1).map((c) => c.trim());
    if (!current) {
      current = { header: cells, rows: [] };
      tables.push(current);
      continue;
    }
    // 分隔行（|---|---|）不是数据
    if (cells.every((c) => /^-+$/.test(c.replace(/[:\s]/g, "")))) continue;
    current.rows.push(cells);
  }
  return tables;
}

/**
 * 从 roadmap 里**独立**地找出「模块表」与其中的 change id。
 *
 * 判据（与 `plan-status.mjs` 不同源）：
 *   - 表头里有一列叫 `change`（roadmap 的模块表都有这一列）；
 *   - 数据行里有一格**整格**是 `` `xxxx-xxx` ``。
 *
 * ⚠️ 「整格」这个限定很重要：技术债表 / 缺口表的正文里也会提到 change id
 * （`0008c`、`0008c-2`），但那些是**散在文字里的**，不是独立的一列。
 */
export function expectedModules(text) {
  const out = [];
  for (const table of splitTables(text)) {
    const hasChangeCol = table.header.some((h) => h.toLowerCase() === "change");
    if (!hasChangeCol) continue;
    for (const row of table.rows) {
      for (const cell of row) {
        const m = cell.match(CHANGE_ID_CELL);
        if (m) out.push(m[1]);
      }
    }
  }
  return out;
}

/** 读出状态命令的真实输出（而不是自己重算一遍 —— 守卫要验的是**命令本身**）。 */
function runPlanStatus() {
  return execFileSync(
    process.execPath,
    [join(REPO_ROOT, "scripts", "plan-status.mjs")],
    { cwd: REPO_ROOT, encoding: "utf8" },
  );
}

/**
 * 「tasks 全勾选但目录未归档」的模块 —— **且它出现在 roadmap 里**。
 *
 * ⚠️ 只看 change 目录是不够的：一个不在 roadmap 里的 change 根本没进状态视图，
 * 不该让守卫报红。这里取的是 **roadmap 行 ∩ 待归档状态**。
 */
function readyButNotArchived(roadmapIds) {
  if (!existsSync(CHANGES_DIR)) return [];
  const archived = existsSync(ARCHIVE_DIR) ? readdirSync(ARCHIVE_DIR) : [];
  const out = [];
  for (const id of roadmapIds) {
    if (archived.some((a) => a === id || a.endsWith(`-${id}`))) continue;
    const tasksFile = join(CHANGES_DIR, id, "tasks.md");
    if (!existsSync(tasksFile)) continue;
    const text = readFileSync(tasksFile, "utf8");
    const all = text.match(/^- \[[ xX]\]/gm) ?? [];
    const done = all.filter((l) => /^- \[[xX]\]/.test(l)).length;
    if (all.length > 0 && done === all.length) out.push(id);
  }
  return out;
}

const problems = [];

const roadmapText = readFileSync(ROADMAP, "utf8");
const expectedIds = expectedModules(roadmapText);
const output = runPlanStatus();

// --- ① 一个模块都不许少 ---------------------------------------------------
const renderedIds = [];
for (const line of output.split("\n")) {
  for (const m of line.matchAll(CHANGE_ID_IN_LINE)) renderedIds.push(m[1]);
}
const missing = expectedIds.filter((id) => !renderedIds.includes(id));
if (missing.length > 0) {
  problems.push(
    `roadmap 里这些模块没有出现在状态输出中：${[...new Set(missing)].join("、")}\n` +
      `  → 解析器漏读了某些行；**丢行不会有任何报错**，只能靠守卫断言`,
  );
}
const extra = renderedIds.filter((id) => !expectedIds.includes(id));
if (extra.length > 0) {
  problems.push(
    `状态输出里出现了 roadmap 里没有的模块：${[...new Set(extra)].join("、")}\n` +
      `  → 两边对不上（roadmap 改了、脚本没跟上，或脚本自己造了行）`,
  );
}
if (renderedIds.length !== expectedIds.length) {
  problems.push(
    `roadmap 里有 ${expectedIds.length} 个模块行，状态输出渲染了 ${renderedIds.length} 行\n` +
      `  → 数量对不上（多了或少了）；逐行比对见上面两条`,
  );
}

// --- ② 不许把「未归档」说成「全部已归档」 ---------------------------------
const pending = readyButNotArchived(expectedIds);
if (pending.length > 0 && output.includes("全部模块已归档")) {
  problems.push(
    `roadmap 里有「tasks 全勾选但目录未归档」的模块：${pending.join("、")}\n` +
      `  → 状态输出却说「全部模块已归档」—— **这是 0009a 那次事故的原样重演**`,
  );
}

if (problems.length > 0) {
  console.error("✗ `pnpm plan` 核对失败：\n");
  for (const problem of problems) console.error(`  · ${problem}\n`);
  process.exit(1);
}

console.log(
  `✓ \`pnpm plan\` 核对通过（${expectedIds.length} 个模块行` +
    `${pending.length > 0 ? ` / ${pending.length} 个待归档` : ""}）`,
);
