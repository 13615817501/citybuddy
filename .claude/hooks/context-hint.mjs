#!/usr/bin/env node
/**
 * SessionStart 钩子：开场提示。
 * 列出进行中的 OpenSpec change，并给出建议的下一步。
 */
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const changesDir = join(process.cwd(), 'openspec', 'changes');
if (!existsSync(changesDir)) process.exit(0);

const dirs = readdirSync(changesDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name !== '_template')
  .map((d) => d.name);

if (dirs.length === 0) {
  console.error(
    '[citybuddy] 当前没有进行中的 OpenSpec change。新需求请用 /spec 开一个。'
  );
  process.exit(0);
}

const lines = [];
for (const d of dirs) {
  const tasksPath = join(changesDir, d, 'tasks.md');
  let done = 0;
  let total = 0;
  if (existsSync(tasksPath)) {
    const txt = readFileSync(tasksPath, 'utf8');
    const all = txt.match(/^- \[[ xX]\]/gm) ?? [];
    total = all.length;
    done = all.filter((l) => /^- \[[xX]\]/.test(l)).length;
  }
  lines.push(`  - ${d}（任务 ${done}/${total}）`);
}

console.error(
  `[citybuddy] 进行中的 change：\n${lines.join('\n')}\n下一步：读 openspec/changes/<id>/proposal.md 与 tasks.md。`
);
process.exit(0);
