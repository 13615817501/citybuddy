#!/usr/bin/env node
/**
 * SessionStart 钩子：开场提示。
 *
 * ⚠️ **必须用 stdout（console.log），不能用 stderr（console.error）**：
 * Claude Code 的规则是「Claude never sees stderr from a hook that exits 0」——
 * stderr 只显示给用户看，Claude 收不到。
 * SessionStart 是少数几个「stdout 会作为上下文注入给 Claude」的事件
 * （UserPromptSubmit / UserPromptExpansion / SessionStart / PostModelSwitch）。
 *
 * 三件事：
 *   1. 有没有交接单 —— 有就把「三十秒版」摘要也带出来（最高优先级）
 *   2. 有哪些进行中的 OpenSpec change，及其任务完成度
 *   3. 没有 change 时提示怎么开一个
 *
 * 约定：见 harness/conventions/session-handoff.md
 */
import { readdirSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 仓库根目录 —— 按脚本自身位置推算，不依赖 cwd。
 *
 * 为什么不用 process.cwd()：钩子的执行目录不保证是仓库根
 * （VSCode 扩展、其它 IDE 适配层都可能不同）。cwd 一旦对不上，
 * `docs/handoff/` 与 `openspec/changes/` 就都找不到，钩子静默失效 ——
 * 而失效的表现是「一切正常，只是提示不见了」，极难察觉。
 *
 * 与 apps/api/scripts/eval-retrieval.mjs 用的是同一套写法，保持一致。
 */
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(SCRIPT_DIR, "..", "..");

/**
 * 抽取交接单的「三十秒版」小节。
 *
 * 只给路径不够 —— 路径是索引，Claude 未必立刻去读；
 * 把核心信息也放进上下文，才能保证第一轮就在正确的轨道上。
 * 抽取失败就退回「只给路径」，不能因此让整个钩子失败。
 */
function extractSummary(text) {
  const match = text.match(/^##\s*0[.、].*?\n([\s\S]*?)(?=\n##\s|\n---)/m);
  if (!match) return null;
  const lines = match[1]
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^\|[\s|:-]+\|$/.test(l) && !/^---/.test(l))
    .map((l) => {
      // 表格行 -> 「键：值」，去掉 markdown 粗体标记与边框
      const cells = l
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((c) => c.trim().replace(/\*\*/g, ""));
      return cells.length >= 2
        ? `${cells[0]}：${cells[1]}`
        : l.replace(/\*\*/g, "");
    });
  if (lines.length === 0) return null;
  return lines.join("\n");
}

// ---- 1. 交接单（优先级最高）
const handoffDir = join(REPO_ROOT, "docs", "handoff");
let handoffBlock = "";
if (existsSync(handoffDir)) {
  const notes = readdirSync(handoffDir, { withFileTypes: true })
    .filter(
      (d) =>
        d.isFile() &&
        d.name.endsWith(".md") &&
        // 排除 README 与**下划线开头的文件**（_template.md 是模板，不是交接单）。
        // 排序是倒序取第一个，而 "_" 的码位比 "2"（日期开头）大 ——
        // 不排除的话，钩子永远指向模板，新会话读不到真正的交接单。
        d.name !== "README.md" &&
        !d.name.startsWith("_"),
    )
    .map((d) => d.name)
    .sort()
    .reverse();

  if (notes.length > 0) {
    const name = notes[0];
    const relPath = `docs/handoff/${name}`;
    let summary = null;
    try {
      summary = extractSummary(readFileSync(join(handoffDir, name), "utf8"));
    } catch {
      summary = null;
    }

    handoffBlock =
      `[citybuddy] ⭐ 有交接单：${relPath}\n` +
      `         先读它再动手（从「三十秒版」开始）。`;
    if (summary) {
      handoffBlock += `\n         摘要：\n${summary
        .split("\n")
        .map((l) => `           ${l}`)
        .join("\n")}`;
    }
  }
}

// ---- 2. 进行中的 OpenSpec change
const changesDir = join(REPO_ROOT, "openspec", "changes");
if (!existsSync(changesDir)) {
  if (handoffBlock) console.log(handoffBlock);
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
  if (handoffBlock) console.log(handoffBlock);
  console.log(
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

if (handoffBlock) console.log(handoffBlock);
console.log(
  `[citybuddy] 进行中的 change：\n${lines.join("\n")}\n下一步：读 openspec/changes/<id>/proposal.md 与 tasks.md。`,
);
process.exit(0);
