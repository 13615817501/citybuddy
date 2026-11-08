#!/usr/bin/env node
/**
 * 路线图状态查看器。
 *
 * 读取 docs/plan/roadmap.md 的模块总表，逐行查询 OpenSpec 的实时状态，
 * 输出「现在该做哪个模块、还剩什么」。
 *
 * 只读，不修改任何文件。
 *
 * 用法：node scripts/plan-status.mjs
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const ROADMAP = join(ROOT, "docs", "plan", "roadmap.md");
const CHANGES_DIR = join(ROOT, "openspec", "changes");
const ARCHIVE_DIR = join(CHANGES_DIR, "archive");

/** 解析 roadmap.md 里的模块总表 -> 行对象数组 */
function parseRoadmap() {
  if (!existsSync(ROADMAP)) {
    console.error("找不到 docs/plan/roadmap.md");
    process.exit(1);
  }
  const lines = readFileSync(ROADMAP, "utf8").split("\n");
  const rows = [];
  let inTable = false;

  for (const line of lines) {
    const trimmed = line.trim();
    // 表头识别：不能硬编码字符串（prettier 会重排列宽，'| # | 模块 |' 会被改成
    // '| #   | 模块   |'），按单元格内容判断。
    if (trimmed.startsWith("|")) {
      const cells = trimmed
        .split("|")
        .slice(1, -1)
        .map((c) => c.trim());
      if (cells[0] === "#" && cells[1] === "模块") {
        inTable = true;
        continue;
      }
    }
    if (!inTable) continue;
    if (!trimmed.startsWith("|")) {
      if (rows.length > 0) break;
      continue;
    }
    const cells = trimmed
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length < 7) continue;
    if (/^-+$/.test(cells[0])) continue;
    rows.push({
      index: cells[0],
      module: cells[1],
      changeId: cells[2].replace(/`/g, ""),
      capability: cells[3],
      depends: cells[4],
      week: cells[5],
      signal: cells[6],
    });
  }
  return rows;
}

/** 变更目录里的任务完成度 */
function taskProgress(changeId) {
  const dir = join(CHANGES_DIR, changeId);
  const tasksFile = join(dir, "tasks.md");
  if (!existsSync(tasksFile)) return null;
  const text = readFileSync(tasksFile, "utf8");
  const all = text.match(/^- \[[ xX]\]/gm) ?? [];
  const done = all.filter((l) => /^- \[[xX]\]/.test(l)).length;
  return { done, total: all.length };
}

/** 变更是否已归档（归档目录会带 YYYY-MM-DD- 前缀） */
function isArchived(changeId) {
  if (!existsSync(ARCHIVE_DIR)) return false;
  return readdirSync(ARCHIVE_DIR).some(
    (name) => name === changeId || name.endsWith(`-${changeId}`),
  );
}

function statusOf(row) {
  if (isArchived(row.changeId)) return { label: "已归档", tone: "ok" };
  const progress = taskProgress(row.changeId);
  if (!progress) return { label: "未开始", tone: "todo" };
  if (progress.total === 0) return { label: "待细化", tone: "todo" };
  if (progress.done === 0) return { label: "未开始", tone: "todo" };
  if (progress.done >= progress.total)
    return { label: "待归档", tone: "ready" };
  return { label: `${progress.done}/${progress.total}`, tone: "doing" };
}

const TONE = {
  ok: "✅ 已归档",
  ready: "🟡 待归档",
  doing: "🔵 进行中",
  todo: "⚪ 未开始",
};

const rows = parseRoadmap();

console.log("\nCityBuddy 开发路线图\n");
console.log(
  "  #  模块                change                            依赖        排期      状态",
);
console.log(
  "  ── ─────────────────── ───────────────────────────────── ────────── ───────── ──────────",
);
for (const row of rows) {
  const status = statusOf(row);
  console.log(
    `  ${row.index.padEnd(2)} ${row.module.padEnd(18)} ${row.changeId.padEnd(31)} ${row.depends.padEnd(10)} ${row.week.padEnd(8)} ${TONE[status.tone]}`,
  );
}

// 当前推进的模块：优先「进行中」，其次「可归档」，最后指出下一个可开始的
const doing = rows.find((row) => statusOf(row).tone === "doing");
const ready = rows.find((row) => statusOf(row).tone === "ready");
const todo = rows.find((row) => statusOf(row).tone === "todo");

console.log("");
if (doing) {
  const progress = taskProgress(doing.changeId);
  console.log(`  ▶ 当前模块：${doing.module}（${doing.changeId}）`);
  if (progress) {
    const tasksFile = join(CHANGES_DIR, doing.changeId, "tasks.md");
    const pending = readFileSync(tasksFile, "utf8")
      .split("\n")
      .filter((l) => /^- \[ \]/.test(l))
      .slice(0, 5);
    for (const t of pending) console.log(`      ${t.trim()}`);
  }
  console.log(`    验收信号：${doing.signal}`);
} else if (ready) {
  console.log(
    `  ▶ 待归档：${ready.module}（${ready.changeId}）—— 任务已全部勾选，可执行 /opsx:archive`,
  );
} else if (todo) {
  console.log(`  ▶ 下一步可开始：${todo.module}（${todo.changeId}）`);
  console.log(`    依赖：${todo.depends}    排期：${todo.week}`);
  console.log(`    验收信号：${todo.signal}`);
  console.log(
    "    开工时再拆 proposal / specs / design / tasks —— 现在写大概率是错的。",
  );
} else {
  console.log("  ▶ 全部模块已归档。");
}
console.log("");
