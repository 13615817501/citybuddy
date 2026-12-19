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
 *
 * ## 为什么按表头列名解析，而不是按下标
 *
 * ⚠️ **旧实现把「表格布局」当成了契约**：它只解析**第一个** `| # | 模块 |` 表，
 * 并要求每行 **≥7 个单元格**。而 roadmap 里：
 *   - ①「演示链路」与 ②「完整度」两张表是 **7 列**（`# / 模块 / change /
 *     覆盖的规格需求 / 涉及设计稿 / 人日 / 可归档最低条件`）；
 *   - ③「交付与作品集」表是 **6 列**（`# / 模块 / change / 覆盖 / 人日 /
 *     可归档最低条件`）—— **没有「涉及设计稿」**；
 *   - 后置表是**另一套列名**（`# / 模块 / change / 人日 / 触发条件 / 可归档最低条件`）。
 *
 * 于是 ③ 表与后置表**永远解析不到**，输出会漏掉正在做的模块 ——
 * 0009a 正在实现时，`pnpm plan` 曾输出「▶ 全部模块已归档」。
 *
 * **正解不是给 ③ 表硬塞一列凑数**（那要么是假数据，要么要改每一行的内容），
 * 而是**让解析器按每张表自己的表头取值** —— 表头列名就是契约。
 * 以后 roadmap 加表 / 加列，这个脚本不用跟着改。
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const ROADMAP = join(ROOT, "docs", "plan", "roadmap.md");
const CHANGES_DIR = join(ROOT, "openspec", "changes");
const ARCHIVE_DIR = join(CHANGES_DIR, "archive");

/**
 * 模块表的列名约定 —— **按名字取列，不按下标**。
 *
 * `id`     行标识（第一列，通常是模块序号）
 * `module` 模块名
 * `change` change id
 * `signal` 「可归档最低条件」那一列（验收信号）
 *
 * 其余列（覆盖的规格需求 / 涉及设计稿 / 人日 / 覆盖 / 触发条件）
 * **按各自表头原样展示**，不强制映射到统一的名字 ——
 * ③ 表没有「涉及设计稿」，就不该凭空多一列。
 */
const COL = {
  id: ["#", "编号"],
  module: ["模块"],
  change: ["change", "change id"],
  signal: ["可归档最低条件", "验收信号"],
};

/** 一行是不是「分隔行」（|---|---|） */
function isSeparator(cells) {
  return cells.every((c) => /^-+$/.test(c.replace(/[:\s]/g, "")));
}

/**
 * 解析 roadmap.md 里的**所有**模块表 -> 表数组。
 *
 * 每张表：{ header: string[], rows: {cells: string[], get(name): string}[] }
 *
 * ⚠️ 找表的判据是「**表头行的第一列叫 `#` 且第二列叫 `模块`**」，
 * 不是硬编码「第几张表」—— 后者会在 roadmap 加表时静默漏读。
 */
export function parseRoadmap(text) {
  const lines = text.split("\n");
  const tables = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed.startsWith("|")) continue;

    const header = trimmed
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    // 表头判据：前两列是「#」与「模块」。不能硬编码字符串（prettier 会重排列宽，
    // '| # | 模块 |' 会被改成 '| #   | 模块   |'），按单元格内容判断。
    if (header[0] !== COL.id[0] || header[1] !== COL.module[0]) continue;

    // 收集数据行：紧跟表头的所有 `|` 行，直到遇到非表格行
    const rows = [];
    let lastRow = i;
    for (let j = i + 1; j < lines.length; j++) {
      const row = lines[j].trim();
      if (!row.startsWith("|")) break;
      let cells = row
        .split("|")
        .slice(1, -1)
        .map((c) => c.trim());
      if (isSeparator(cells)) continue;

      // ⚠️ **单元格数与表头不一致时，绝不能把这行丢掉** ——
      // 丢掉 = 该模块**从状态输出里消失**，而输出漏模块不会有任何报错
      // （0009a 正在实现时，脚本就因为读不到 ③ 表而宣布「全部模块已归档」）。
      //
      // 实测 roadmap 里有两行（`0010a-ai-debug-console`、`0007c-official-activity`）
      // 末尾多了一个空单元格 —— Markdown 表格不允许单元格内出现裸 `|`，
      // 所以多出来的 `|` 只能是**源文件的排版残留**。
      // 处理：① 丢掉末尾的**空**单元格；② 仍多的话，把多出来的部分**并回最后一列**
      //    （用 `|` 连回原样 —— 那多半是单元格内容里的真 `|` 被切开了）。
      while (cells.length > header.length && cells[cells.length - 1] === "") {
        cells.pop();
      }
      if (cells.length > header.length) {
        const surplus = cells.splice(header.length - 1);
        cells[header.length - 1] = [cells[header.length - 1], ...surplus].join(
          "|",
        );
      }
      // 少的话补空串（**保留这一行**，宁可列空也不能整行消失）
      while (cells.length < header.length) cells.push("");

      rows.push(cells);
      lastRow = j;
    }

    tables.push({
      header,
      rows: rows.map((cells) => ({
        cells,
        /** 按列名取值；列不存在时返回空串（而不是 undefined）。 */
        get(name) {
          const idx = header.indexOf(name);
          if (idx < 0) return "";
          return cells[idx] ?? "";
        },
        getOne(names) {
          for (const n of names) {
            const idx = header.indexOf(n);
            if (idx >= 0) return cells[idx] ?? "";
          }
          return "";
        },
      })),
    });

    // 跳过已消费的数据行（继续找下一张表）
    i = lastRow;
  }

  return tables;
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

function statusOf(changeId) {
  if (isArchived(changeId)) return { label: "已归档", tone: "ok" };
  const progress = taskProgress(changeId);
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

/**
 * 把一张表渲染成「表头 + 数据行」两行文本。
 *
 * ⚠️ **保留表自己的列** —— ③ 表没有「涉及设计稿」就不显示那一列，
 * 不用统一列名去硬套（那正是本脚本修掉的旧毛病）。
 */
function renderTable(table) {
  // 展示列：表头去掉「可归档最低条件」（验收信号很长，放到下面的建议里说）
  const displayCols = table.header.filter((h) => !COL.signal.includes(h));
  const widths = displayCols.map((h) => {
    const cells = table.rows.map((r) => {
      const idx = table.header.indexOf(h);
      return r.cells[idx] ?? "";
    });
    return Math.max(displayWidth(h), ...cells.map((c) => displayWidth(c)), 4);
  });

  const headerLine = displayCols.map((h, i) => pad(h, widths[i])).join("  ");
  const separator = widths.map((w) => "─".repeat(w)).join("  ");

  const body = table.rows.map((r) => {
    const parts = displayCols.map((h, i) => {
      const idx = table.header.indexOf(h);
      return pad(r.cells[idx] ?? "", widths[i]);
    });
    // 状态列单独接在后面
    const changeId = r.getOne(COL.change).replace(/`/g, "");
    parts.push(TONE[statusOf(changeId).tone]);
    return parts.join("  ");
  });

  return [headerLine, separator, ...body].join("\n");
}

/**
 * 终端显示宽度 —— **中文算 2 列**。
 *
 * ⚠️ 用 `String.length` 会让含中文的表格**错位**（中文是双宽字符）。
 * 这是「表格看起来歪了」的根因，不是排版风格问题。
 */
function displayWidth(str) {
  let w = 0;
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    // CJK 统一表意文字、全角标点、假名等按双宽计
    if (
      (cp >= 0x1100 && cp <= 0x115f) ||
      (cp >= 0x2e80 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe30 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x20000 && cp <= 0x3fffd)
    ) {
      w += 2;
    } else {
      w += 1;
    }
  }
  return w;
}

function pad(str, width) {
  const diff = width - displayWidth(str);
  return diff > 0 ? str + " ".repeat(diff) : str;
}

/** 主流程 */
export function run() {
  if (!existsSync(ROADMAP)) {
    console.error("找不到 docs/plan/roadmap.md");
    process.exit(1);
  }

  const tables = parseRoadmap(readFileSync(ROADMAP, "utf8"));
  const allRows = tables.flatMap((t) => t.rows);

  console.log("\nCityBuddy 开发路线图\n");

  for (const table of tables) {
    console.log(renderTable(table));
    console.log("");
  }

  // 当前推进的模块：优先「进行中」，其次「可归档」，最后指出下一个可开始的
  const withStatus = allRows.map((r) => ({
    row: r,
    changeId: r.getOne(COL.change).replace(/`/g, ""),
    status: statusOf(r.getOne(COL.change).replace(/`/g, "")),
  }));

  const doing = withStatus.find((x) => x.status.tone === "doing");
  const ready = withStatus.find((x) => x.status.tone === "ready");
  const todo = withStatus.find((x) => x.status.tone === "todo");

  console.log("");
  if (doing) {
    const progress = taskProgress(doing.changeId);
    console.log(
      `  ▶ 当前模块：${doing.row.getOne(COL.module)}（${doing.changeId}）`,
    );
    if (progress) {
      const tasksFile = join(CHANGES_DIR, doing.changeId, "tasks.md");
      const pending = readFileSync(tasksFile, "utf8")
        .split("\n")
        .filter((l) => /^- \[ \]/.test(l))
        .slice(0, 5);
      for (const t of pending) console.log(`      ${t.trim()}`);
    }
    console.log(`    验收信号：${doing.row.getOne(COL.signal)}`);
  } else if (ready) {
    console.log(
      `  ▶ 待归档：${ready.row.getOne(COL.module)}（${ready.changeId}）—— 任务已全部勾选，可执行 /opsx:archive`,
    );
  } else if (todo) {
    console.log(
      `  ▶ 下一步可开始：${todo.row.getOne(COL.module)}（${todo.changeId}）`,
    );
    console.log(`    验收信号：${todo.row.getOne(COL.signal)}`);
  } else {
    console.log("  ▶ 全部模块已归档。");
  }
  console.log("");
}

// 直接运行时才执行（被 import 时不跑）。
// ⚠️ 用 pathToFileURL 比对，**不要**用 `import.meta.url.endsWith(...)` ——
// 那会在文件名是另一个脚本的后缀时误判。
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  run();
}
