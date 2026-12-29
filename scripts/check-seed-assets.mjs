#!/usr/bin/env node
/**
 * 机械守卫：种子封面资产（`seed-assets/`）必须自洽。
 *
 * 挂在 `pnpm lint` 上 —— 理由见「规则要落成机械守卫，不只写进文档」：
 * 资产与清单一旦对不上，症状是「某条种子活动**莫名其妙**没有封面」，
 * 而那个症状极难倒推回这里。守卫让它在提交前就红。
 *
 * 检查项：
 * 1. 清单存在且能解析，`assets` 非空；
 * 2. 清单里每个条目都有对应文件；
 * 3. 每个文件是**合法 PNG**（魔数 + IHDR 宽高），宽高与体积在上限内；
 * 4. `contentType` 与扩展名一致；
 * 5. 目录里**没有未登记的多余文件**（多一张没人引用的图 = 有人加了图忘了登记）；
 * 6. **清单里的活动 id 与标题真实存在于 `apps/api/prisma/seed.ts`**；
 * 7. 资产**与生成脚本的产物一致**（改了脚本忘了重新生成 ⇒ 这里红）。
 *
 * 用法：node scripts/check-seed-assets.mjs
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ASSETS, buildManifest, compose, COVERS_DIR } from "./generate-seed-covers.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_PATH = join(ROOT, "seed-assets", "manifest.json");
const SEED_PATH = join(ROOT, "apps", "api", "prisma", "seed.ts");

/** 尺寸上限（宽 / 高）—— 卡片与详情页都横向裁切，太大的图没有意义。 */
const MAX_WIDTH = 2400;
const MAX_HEIGHT = 1400;
/** 单张体积上限（字节）—— 仓库里放 5 张图，不该超过几百 KB。 */
const MAX_BYTES = 400 * 1024;

const problems = [];

function fail(message) {
  problems.push(message);
}

/** 读 PNG 头：魔数 + IHDR 宽高。 */
function readPngHeader(bytes) {
  const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < PNG_MAGIC.length; i += 1) {
    if (bytes[i] !== PNG_MAGIC[i]) return null;
  }
  // IHDR 紧跟魔数：4 字节长度 + 4 字节类型 + 宽(4) + 高(4)
  if (bytes.toString("ascii", 12, 16) !== "IHDR") return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

// ---- 1. 清单 -------------------------------------------------------------
let manifest;
try {
  manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
} catch (error) {
  console.error(`❌ 读不到 seed-assets/manifest.json：${error.message}`);
  process.exit(1);
}

if (!Array.isArray(manifest.assets) || manifest.assets.length === 0) {
  fail("seed-assets/manifest.json 的 assets 为空");
}

const listedFiles = new Set();
for (const asset of manifest.assets ?? []) {
  const where = `清单条目 ${asset.file ?? "(无 file)"}`;
  if (!asset.file || !asset.activityId || !asset.title) {
    fail(`${where}：缺少 file / activityId / title`);
    continue;
  }
  listedFiles.add(asset.file.replace(/^covers\//, ""));

  const path = join(ROOT, "seed-assets", asset.file);
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch {
    fail(`${where}：文件不存在（${asset.file}）`);
    continue;
  }

  // ---- 3. 合法 PNG + 尺寸 + 体积 ---------------------------------------
  const header = readPngHeader(bytes);
  if (!header) {
    fail(`${where}：不是合法的 PNG（魔数或 IHDR 不对）`);
    continue;
  }
  if (header.width > MAX_WIDTH || header.height > MAX_HEIGHT) {
    fail(
      `${where}：尺寸 ${header.width}×${header.height} 超过上限 ${MAX_WIDTH}×${MAX_HEIGHT}`,
    );
  }
  if (bytes.length > MAX_BYTES) {
    fail(
      `${where}：体积 ${(bytes.length / 1024).toFixed(1)} KB 超过上限 ${
        MAX_BYTES / 1024
      } KB`,
    );
  }

  // ---- 4. 内容类型与扩展名一致 ------------------------------------------
  const expectedType = asset.file.endsWith(".png") ? "image/png" : null;
  if (!expectedType) {
    fail(`${where}：只允许 .png（封面允许的扩展名是 jpg/jpeg/png/webp）`);
  } else if (asset.contentType !== expectedType) {
    fail(`${where}：contentType 写的是 ${asset.contentType}，应为 ${expectedType}`);
  }
}

// ---- 5. 没有未登记的多余文件 ---------------------------------------------
let actualFiles = [];
try {
  actualFiles = readdirSync(COVERS_DIR).filter((name) => name.endsWith(".png"));
} catch {
  fail(`读不到目录 seed-assets/covers`);
}
for (const name of actualFiles) {
  if (!listedFiles.has(name)) {
    fail(`seed-assets/covers/${name}：不在 manifest.json 里（有人加了图忘了登记）`);
  }
}

// ---- 6. 活动 id 与标题真实存在于 seed.ts --------------------------------
const seedSource = readFileSync(SEED_PATH, "utf8");
for (const asset of manifest.assets ?? []) {
  if (!asset.activityId) continue;
  if (!seedSource.includes(asset.activityId)) {
    fail(
      `活动 ${asset.activityId}（${asset.title}）在 apps/api/prisma/seed.ts 里找不到 —— ` +
        `种子条目被删了或 id 写错了`,
    );
    continue;
  }
  if (asset.title && !seedSource.includes(`"${asset.title}"`)) {
    fail(
      `活动 ${asset.activityId} 的标题「${asset.title}」在 seed.ts 里找不到 —— ` +
        `标题改了要同步改 manifest`,
    );
  }
}

// ---- 7. 资产与生成脚本的产物一致 ----------------------------------------
for (const asset of ASSETS) {
  const path = join(COVERS_DIR, asset.file);
  let existing;
  try {
    existing = readFileSync(path);
  } catch {
    continue; // 已在上面报过「文件不存在」
  }
  if (!existing.equals(compose(asset))) {
    fail(
      `seed-assets/covers/${asset.file} 与生成脚本的产物不一致 —— ` +
        `跑 node scripts/generate-seed-covers.mjs`,
    );
  }
}

// ---- 清单与生成脚本的清单一致 --------------------------------------------
if (JSON.stringify(manifest) !== JSON.stringify(buildManifest())) {
  fail("seed-assets/manifest.json 与生成脚本算出来的清单不一致 —— 跑 node scripts/generate-seed-covers.mjs");
}

// ---- 汇总 ----------------------------------------------------------------
if (problems.length > 0) {
  console.error(`❌ 种子封面资产守卫失败（${problems.length} 项）：`);
  for (const problem of problems) console.error(`  · ${problem}`);
  process.exit(1);
}

const totalBytes = (manifest.assets ?? []).reduce((sum, asset) => {
  try {
    return sum + statSync(join(ROOT, "seed-assets", asset.file)).size;
  } catch {
    return sum;
  }
}, 0);
console.log(
  `种子封面资产守卫通过：${manifest.assets.length} 张，合计 ${(
    totalBytes / 1024
  ).toFixed(1)} KB`,
);
