#!/usr/bin/env node
/**
 * OpenSpec 校验器（与 openspec CLI 的 spec-driven schema 对齐）。
 *
 * 用法：
 *   node scripts/spec-validate.mjs              # 校验全部
 *   node scripts/spec-validate.mjs --changed    # 只校验相对 HEAD 有改动的 change
 *
 * 校验内容：
 *   1. change id 格式：<四位序号>-<kebab-case>
 *   2. 必备文件：proposal.md / tasks.md
 *   3. proposal.md 必备段落：## Why / ## What Changes / ## Capabilities / ## Impact
 *   4. tasks.md 至少有一条任务
 *   5. 增量 spec 必须含 ADDED/MODIFIED/REMOVED 段落
 *   6. 每条 Requirement 的**正文首行**必须含 SHALL / MUST（标题只写短名）
 *   7. 每条 Requirement 至少一个 Scenario，Scenario 含 GIVEN / WHEN / THEN
 *   8. spec 文件必须含 ## Purpose 与 ## Requirements 两个章节
 *
 * 与 `openspec validate --all` 互补：CLI 管格式，本脚本管项目自己的附加约定。
 * 退出码：0 = 通过，1 = 有错误。
 */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const OPENSPEC = join(ROOT, 'openspec');
const CHANGES = join(OPENSPEC, 'changes');
const SPECS = join(OPENSPEC, 'specs');
const ARCHIVE = join(CHANGES, 'archive');

const errors = [];
const warnings = [];

function fail(file, message) {
  errors.push(`${relative(ROOT, file)}: ${message}`);
}

function warn(file, message) {
  warnings.push(`${relative(ROOT, file)}: ${message}`);
}

function listDirs(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => {
      const full = join(dir, name);
      return statSync(full).isDirectory() && !name.startsWith('.');
    })
    .map((name) => join(dir, name));
}

function walkFiles(dir, exts) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, exts));
    else if (exts.some((e) => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

/** 取某个 Requirement 标题之后、Scenario 之前的正文首行 */
function requirementBody(block) {
  const beforeFirstScenario = block.split(/^####\s+Scenario:/m)[0];
  const lines = beforeFirstScenario
    .split('\n')
    .slice(1) // 跳过标题行
    .map((l) => l.trim())
    .filter(Boolean);
  return lines[0] ?? '';
}

// --------------------------------------------------------------- Requirement 校验

function checkRequirements(file, content, { requireDeltaHeader }) {
  const text = content;

  if (requireDeltaHeader) {
    const deltaSections = text.match(/^##\s+(ADDED|MODIFIED|REMOVED)\s+Requirements\s*$/gm);
    if (!deltaSections || deltaSections.length === 0) {
      fail(
        file,
        '增量 spec 必须包含 "## ADDED/MODIFIED/REMOVED Requirements" 段落（至少一个）',
      );
    }
  }

  const blocks = text.split(/^###\s+Requirement:/m).slice(1);
  if (blocks.length === 0) {
    fail(file, '没有任何 "### Requirement:" 段落');
    return;
  }

  for (const block of blocks) {
    const heading = block.split('\n')[0].trim();
    const body = requirementBody(block);

    // 1) SHALL/MUST 必须在正文首行，不能只写在标题里
    if (!/\b(SHALL|MUST)\b/i.test(body)) {
      fail(
        file,
        `Requirement "${heading}" 的正文首行缺少 SHALL/MUST（标题只写短名，陈述放正文）`,
      );
    }

    // 2) Scenario
    const scenarios = block.split(/^####\s+Scenario:/m).slice(1);
    if (scenarios.length === 0) {
      fail(file, `Requirement "${heading}" 没有任何 "#### Scenario:"`);
      continue;
    }

    for (const sc of scenarios) {
      const name = sc.split('\n')[0].trim();
      for (const kw of ['GIVEN', 'WHEN', 'THEN']) {
        if (!new RegExp(`\\*\\*${kw}\\*\\*`).test(sc)) {
          fail(file, `Scenario "${name}" 缺少 ${kw}`);
        }
      }
    }
  }
}

// --------------------------------------------------------------- change 校验

function validateChange(dir) {
  const id = dir.split(/[\\/]/).pop();

  // 序号允许**一位字母后缀**：四位数字（0003-）+ 可选子模块字母（0004a- / 0005a- / 0010a-）。
  // 项目的模块 id 本来就带子模块后缀（见 docs/plan/roadmap.md 的模块总表），
  // 只认四位数字会把它们全判成非法。
  if (!/^\d{4}[a-z]?-[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) {
    fail(dir, `change id "${id}" 不符合 <四位序号>-<kebab-case> 格式`);
  }

  // proposal.md
  const proposalPath = join(dir, 'proposal.md');
  if (!existsSync(proposalPath)) {
    fail(dir, '缺少 proposal.md');
  } else {
    const text = readFileSync(proposalPath, 'utf8');
    for (const section of ['## Why', '## What Changes', '## Capabilities', '## Impact']) {
      if (!text.includes(section)) {
        fail(proposalPath, `缺少必备段落 "${section}"`);
      }
    }
    if (!/##\s+What\s+Changes/i.test(text) && /Out of Scope/i.test(text)) {
      warn(proposalPath, '建议在 What Changes 之后明确写出 Out of Scope');
    }
    if (!/New Capabilities/i.test(text) || !/Modified Capabilities/i.test(text)) {
      fail(proposalPath, '## Capabilities 下需同时包含 New Capabilities 与 Modified Capabilities');
    }
  }

  // tasks.md
  const tasksPath = join(dir, 'tasks.md');
  if (!existsSync(tasksPath)) {
    fail(dir, '缺少 tasks.md');
  } else {
    const text = readFileSync(tasksPath, 'utf8');
    const tasks = text.match(/^- \[[ xX]\]/gm) ?? [];
    if (tasks.length === 0) {
      fail(tasksPath, '没有任何任务项（- [ ] ...）');
    }
  }

  // 增量 spec
  const specFiles = walkFiles(join(dir, 'specs'), ['.md']);
  if (specFiles.length === 0) {
    fail(dir, '缺少增量 spec（specs/<capability>/spec.md）');
  }
  for (const f of specFiles) {
    checkRequirements(f, readFileSync(f, 'utf8'), { requireDeltaHeader: true });
  }
}

// --------------------------------------------------------------- 当前规格校验

function validateCurrentSpec(file) {
  const text = readFileSync(file, 'utf8');

  for (const section of ['## Purpose', '## Requirements']) {
    if (!text.includes(section)) {
      fail(file, `缺少必备章节 "${section}"`);
    }
  }

  checkRequirements(file, text, { requireDeltaHeader: false });
}

// --------------------------------------------------------------- main

function main() {
  if (!existsSync(OPENSPEC)) {
    console.error('找不到 openspec/ 目录');
    process.exit(1);
  }

  const changeDirs = listDirs(CHANGES).filter(
    (d) => !d.startsWith(ARCHIVE) && !d.split(/[\\/]/).pop().startsWith('_'),
  );
  for (const dir of changeDirs) validateChange(dir);

  const specFiles = walkFiles(SPECS, ['.md']).filter((f) => !f.endsWith('README.md'));
  for (const f of specFiles) validateCurrentSpec(f);

  // ---------------------------------------------------------- 报告

  console.log(`OpenSpec 校验：${changeDirs.length} 个 change，${specFiles.length} 份规格`);
  console.log('');

  if (warnings.length > 0) {
    console.log(`⚠️ 警告 ${warnings.length} 条：`);
    for (const w of warnings) console.log(`  - ${w}`);
    console.log('');
  }

  if (errors.length > 0) {
    console.error(`❌ 错误 ${errors.length} 条：`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  console.log('✅ 全部通过');
}

main();
