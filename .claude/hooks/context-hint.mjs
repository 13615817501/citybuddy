#!/usr/bin/env node
/**
 * SessionStart 钩子：开场提示。
 *
 * 三件事：
 *   1. 有没有交接单 —— 有就提示先读它（最高优先级，见 harness/conventions/session-handoff.md）
 *   2. 有哪些进行中的 OpenSpec change，及其任务完成度
 *   3. 没有 change 时提示怎么开一个
 *
 * 约定：见 harness/conventions/session-handoff.md
 */
import { readdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const cwd = process.cwd();

// ---- 1. 交接单（优先级最高）
const handoffDir = join(cwd, "docs", "handoff");
let handoffLine = "";
if (existsSync(handoffDir)) {
  const notes = readdirSync(handoffDir, { withFileTypes: true })
    .filter(
      (d) => d.isFile() && d.name.endsWith(".md") && d.name !== "README.md",
    )
    .map((d) => d.name)
    .sort()
    .reverse();
  if (notes.length > 0) {
    handoffLine =
      `[citybuddy] ⭐ 有交接单：docs/handoff/${notes[0]}\n` +
      `         先读它再动手（从「三十秒版」开始）。\n`;
  }
}

// ---- 2. 进行中的 OpenSpec change
const changesDir = join(cwd, "openspec", "changes");
if (!existsSync(changesDir)) {
  if (handoffLine) console.error(handoffLine);
  process.exit(0);
}

const dirs = readdirSync(changesDir, { withFileTypes: true })
  .filter(
    (d) =>
      d.isDirectory() &&
      d.name !== "_template" &&
      // archive/ 是已归档 change 的存放处，不是进行中的
      d.name !== "archive",
  )
  .map((d) => d.name);

if (dirs.length === 0) {
  if (handoffLine) console.error(handoffLine);
  console.error(
    "[citybuddy] 当前没有进行中的 OpenSpec change。新需求请用 /spec 开一个。",
  );
  process.exit(0);
}

const lines = [];
for (const d of dirs) {
  const tasksPath = join(changesDir, d, "tasks.md");
  let done = 0;
  let total = 0;
  if (existsSync(tasksPath)) {
    const txt = readFileSync(tasksPath, "utf8");
    const all = txt.match(/^- \[[ xX]\]/gm) ?? [];
    total = all.length;
    done = all.filter((l) => /^- \[[xX]\]/.test(l)).length;
  }
  lines.push(`  - ${d}（任务 ${done}/${total}）`);
}

if (handoffLine) console.error(handoffLine);
console.error(
  `[citybuddy] 进行中的 change：\n${lines.join("\n")}\n下一步：读 openspec/changes/<id>/proposal.md 与 tasks.md。`,
);
process.exit(0);
