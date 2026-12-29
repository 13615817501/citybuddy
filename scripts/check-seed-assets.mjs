#!/usr/bin/env node
/**
 * 机械守卫：种子封面资产（`seed-assets/`）必须自洽。
 *
 * 挂在 `pnpm lint` 上 —— 理由见「规则要落成机械守卫，不只写进文档」：
 * 资产与清单一旦对不上，症状是「某条种子活动**莫名其妙**没有封面」，
 * 而那个症状极难倒推回这里。守卫让它在提交前就红。
 *
 * ## 检查项
 *
 * 1. 清单存在且能解析，`assets` 非空；
 * 2. 清单里每个条目都有对应文件，且**目录里没有未登记的多余文件**；
 * 3. 每个文件是**合法的图片**（真文件头：JPEG / PNG / WEBP），
 *    尺寸在 **1200×630 附近**（宽 1000–1400、高 560–760、宽高比 1.8–2.0）；
 * 4. 单张 **≤ 300 KB**、**5 张合计 ≤ 1.5 MB**；
 * 5. `contentType` 与扩展名一致；
 * 6. **来源可核查**：每条都有 `sourceUrl` / `license` / `note` / `photographer`；
 * 7. **活动 id 与标题真实存在于 `apps/api/prisma/seed.ts`**；
 * 8. 标了 `generated: true` 的条目（离线兜底脚本产出的），
 *    额外校验**与生成脚本的产物逐字节一致**；
 *    图库静态图**不做**这个断言（它们不是脚本产物，比对必然失败）。
 *
 * 用法：node scripts/check-seed-assets.mjs
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS_DIR = join(ROOT, "seed-assets");
const COVERS_DIR = join(ASSETS_DIR, "covers");
const FALLBACK_DIR = join(ASSETS_DIR, "fallback");
const MANIFEST_PATH = join(ASSETS_DIR, "manifest.json");
const SEED_PATH = join(ROOT, "apps", "api", "prisma", "seed.ts");

/** 单张体积上限（字节） */
const MAX_BYTES = 300 * 1024;
/** 全部资产体积上限（字节） */
const MAX_TOTAL_BYTES = 1.5 * 1024 * 1024;
/** 尺寸区间（1200×630 附近） */
const MIN_WIDTH = 1000;
const MAX_WIDTH = 1400;
const MIN_HEIGHT = 560;
const MAX_HEIGHT = 760;
const MIN_RATIO = 1.8;
const MAX_RATIO = 2.0;

const problems = [];

function fail(message) {
  problems.push(message);
}

/**
 * 读图片头：返回 `{ format, width, height }` 或 null（不是合法图片）。
 *
 * - **JPEG**：魔数 `FF D8 FF`；尺寸藏在 SOFn 段里 ⇒ 扫一遍标记；
 * - **PNG**：魔数 `89 50 4E 47`，宽高在 IHDR；
 * - **WEBP**：`RIFF....WEBP`，宽高在 VP8 / VP8L / VP8X 段。
 */
function readImageHeader(bytes) {
  // ---- JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1];
      // SOF0..SOF3（不含 DHT/JPG/DAC）
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      ) {
        return {
          format: "jpeg",
          height: bytes.readUInt16BE(offset + 5),
          width: bytes.readUInt16BE(offset + 7),
        };
      }
      const length = bytes.readUInt16BE(offset + 2);
      offset += 2 + length;
    }
    return null;
  }
  // ---- PNG
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    if (bytes.toString("ascii", 12, 16) !== "IHDR") return null;
    return {
      format: "png",
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
    };
  }
  // ---- WEBP
  if (
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    const chunk = bytes.toString("ascii", 12, 16);
    if (chunk === "VP8X") {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return { format: "webp", width, height };
    }
    if (chunk === "VP8 ") {
      return {
        format: "webp",
        width: bytes.readUInt16LE(26) & 0x3fff,
        height: bytes.readUInt16LE(28) & 0x3fff,
      };
    }
    return null;
  }
  return null;
}

/** 扩展名 → 期望的 contentType */
const CONTENT_TYPE_BY_EXTENSION = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

// ---- 1. 清单 -------------------------------------------------------------
let manifest;
try {
  manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
} catch (error) {
  console.error(`❌ 读不到 seed-assets/manifest.json：${error.message}`);
  process.exit(1);
}

if (!Array.isArray(manifest.assets) || manifest.assets.length === 0) {
  console.error("❌ seed-assets/manifest.json 的 assets 为空");
  process.exit(1);
}

// ---- 2–6. 逐条校验 ------------------------------------------------------
const listedFiles = new Set();
let totalBytes = 0;

for (const asset of manifest.assets) {
  const where = `清单条目 ${asset.file ?? "(无 file)"}`;
  if (!asset.file || !asset.activityId) {
    fail(`${where}：缺少 file / activityId`);
    continue;
  }
  listedFiles.add(asset.file.replace(/^covers\//, ""));

  // 来源可核查 —— **免费商用图库必须有出处**
  for (const field of ["sourceUrl", "license", "note", "photographer"]) {
    if (!asset[field] || String(asset[field]).trim() === "") {
      fail(`${where}：缺少 ${field}（图片来源必须可核查）`);
    }
  }
  if (asset.sourceUrl && !/^https:\/\//.test(asset.sourceUrl)) {
    fail(`${where}：sourceUrl 不是 https 链接`);
  }

  const path = join(ASSETS_DIR, asset.file);
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch {
    fail(`${where}：文件不存在（${asset.file}）`);
    continue;
  }
  totalBytes += bytes.length;

  // ---- 3. 合法图片 + 尺寸 ----------------------------------------------
  const header = readImageHeader(bytes);
  if (!header) {
    fail(`${where}：不是合法的图片文件（JPEG / PNG / WEBP 的文件头不对）`);
    continue;
  }
  if (
    header.width < MIN_WIDTH ||
    header.width > MAX_WIDTH ||
    header.height < MIN_HEIGHT ||
    header.height > MAX_HEIGHT
  ) {
    fail(
      `${where}：尺寸 ${header.width}×${header.height} 不在 1200×630 附近` +
        `（允许宽 ${MIN_WIDTH}–${MAX_WIDTH}、高 ${MIN_HEIGHT}–${MAX_HEIGHT}）`,
    );
  }
  const ratio = header.width / header.height;
  if (ratio < MIN_RATIO || ratio > MAX_RATIO) {
    fail(`${where}：宽高比 ${ratio.toFixed(2)} 不在 ${MIN_RATIO}–${MAX_RATIO}`);
  }

  // ---- 4. 体积 ----------------------------------------------------------
  if (bytes.length > MAX_BYTES) {
    fail(
      `${where}：体积 ${(bytes.length / 1024).toFixed(1)} KB 超过上限 ${
        MAX_BYTES / 1024
      } KB`,
    );
  }

  // ---- 5. contentType 与扩展名一致 ---------------------------------------
  const extension = asset.file.split(".").pop()?.toLowerCase() ?? "";
  const expectedType = CONTENT_TYPE_BY_EXTENSION[extension];
  if (!expectedType) {
    fail(`${where}：扩展名 .${extension} 不在允许列表（jpg / jpeg / png / webp）`);
  } else if (asset.contentType !== expectedType) {
    fail(`${where}：contentType 写的是 ${asset.contentType}，应为 ${expectedType}`);
  }
}

// ---- 2b. 没有未登记的多余文件 --------------------------------------------
let actualFiles = [];
try {
  actualFiles = readdirSync(COVERS_DIR).filter((name) =>
    /\.(jpe?g|png|webp)$/i.test(name),
  );
} catch {
  fail("读不到目录 seed-assets/covers");
}
for (const name of actualFiles) {
  if (!listedFiles.has(name)) {
    fail(`seed-assets/covers/${name}：不在 manifest.json 里（有人加了图忘了登记）`);
  }
}

// ---- 4b. 总体积 -----------------------------------------------------------
if (totalBytes > MAX_TOTAL_BYTES) {
  fail(
    `封面资产合计 ${(totalBytes / 1024).toFixed(1)} KB 超过上限 ${
      MAX_TOTAL_BYTES / 1024
    } KB`,
  );
}

// ---- 7. 活动 id 与标题真实存在于 seed.ts ---------------------------------
const seedSource = readFileSync(SEED_PATH, "utf8");
for (const asset of manifest.assets) {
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

// ---- 8. 生成脚本产物（仅 `generated: true` 的条目）-----------------------
const generatedAssets = manifest.assets.filter((asset) => asset.generated === true);
if (generatedAssets.length > 0) {
  const { ASSETS, compose } = await import("./generate-seed-covers.mjs");
  for (const asset of generatedAssets) {
    const source = ASSETS.find(
      (item) => `covers/${item.file}` === asset.file,
    );
    if (!source) {
      fail(`${asset.file}：标了 generated，但生成脚本里没有对应条目`);
      continue;
    }
    const expected = compose(source);
    const actual = readFileSync(join(ASSETS_DIR, asset.file));
    if (!expected.equals(actual)) {
      fail(
        `${asset.file}：与生成脚本的产物不一致 —— 跑 node scripts/generate-seed-covers.mjs`,
      );
    }
  }
}

// ---- 离线兜底目录（存在才校验，且不参与「未登记文件」判定）----------------
try {
  const fallbackManifestPath = join(FALLBACK_DIR, "manifest.json");
  const fallbackManifest = JSON.parse(readFileSync(fallbackManifestPath, "utf8"));
  const { ASSETS, compose } = await import("./generate-seed-covers.mjs");
  for (const asset of fallbackManifest.assets ?? []) {
    const source = ASSETS.find((item) => `covers/${item.file}` === asset.file);
    if (!source) {
      fail(`兜底清单 ${asset.file}：生成脚本里没有对应条目`);
      continue;
    }
    const path = join(FALLBACK_DIR, asset.file);
    let bytes;
    try {
      bytes = readFileSync(path);
    } catch {
      fail(`兜底清单 ${asset.file}：文件不存在（跑 node scripts/generate-seed-covers.mjs）`);
      continue;
    }
    if (!compose(source).equals(bytes)) {
      fail(`兜底清单 ${asset.file}：与生成脚本的产物不一致`);
    }
  }
} catch (error) {
  if (error && error.code === "ENOENT") {
    // 没有兜底目录 = 正常（它是**可选**的离线产物）
  } else if (error instanceof SyntaxError) {
    fail(`seed-assets/fallback/manifest.json 不是合法 JSON：${error.message}`);
  }
}

// ---- 汇总 ----------------------------------------------------------------
if (problems.length > 0) {
  console.error(`❌ 种子封面资产守卫失败（${problems.length} 项）：`);
  for (const problem of problems) console.error(`  · ${problem}`);
  process.exit(1);
}

console.log(
  `种子封面资产守卫通过：${manifest.assets.length} 张，合计 ${(
    totalBytes / 1024
  ).toFixed(1)} KB`,
);
