#!/usr/bin/env node
/**
 * 生成种子封面资产（**零依赖**：只用 `node:zlib` + 手写 PNG 编码）。
 *
 * ## 为什么自己生成，而不是下载 / 采购照片
 *
 * - **版权**：仓库是 Public 的。第三方照片的授权无法自证 ⇒ 不敢进版本库。
 * - **合规**：PRD 明确禁止引流内容（微信号、二维码）。抽象构图里**没有**这些。
 * - **可复现**：脚本是事实源，图片是产物 —— 换配色不用重新找素材。
 *
 * ## 为什么不是 SVG
 *
 * 封面图允许的扩展名只有 `jpg / jpeg / png / webp`
 * （`apps/api/src/common/constants/cover-keys.ts` 的 `COVER_KEY_EXTENSIONS`），
 * **SVG 不在其列** ⇒ 必须是位图。位图自己写 ⇒ PNG 编码器也得自己写。
 *
 * ## 画面语言（刻意与前端占位图不一样）
 *
 * 前端占位图是**浅紫渐变 + 一个品牌方块 + 柔光**（`apps/app/src/static/placeholders/activity-cover.svg`）。
 * 种子封面走的是**饱和色对角渐变 + 类目色块 + 几何构图** ——
 * 两者一眼能分辨：演示时看到饱和色块 = 真封面，看到浅紫柔光 = 占位图。
 *
 * 用法：
 *   node scripts/generate-seed-covers.mjs            # 生成 PNG + manifest.json
 *   node scripts/generate-seed-covers.mjs --check    # 只校验产物是否是最新（不写文件）
 */

import { deflateSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS_DIR = join(ROOT, "seed-assets");
const COVERS_DIR = join(ASSETS_DIR, "covers");
const MANIFEST_PATH = join(ASSETS_DIR, "manifest.json");

/** 封面尺寸：16:9 的 1200×630（列表卡片与详情页都是横向裁切）。 */
const WIDTH = 1200;
const HEIGHT = 630;

/**
 * 资产表 —— **封面资产与清单的唯一事实源**。
 *
 * ⚠️ `activityId` 必须真实存在于 `apps/api/prisma/seed.ts` 的 `ACTIVITIES` 里
 * （`scripts/check-seed-assets.mjs` 会机械校验这一点）。
 *
 * ⚠️ 选的是**类目分散**的几条：官方（运动）+ 美食 + 户外 + 文化 + 桌游
 * —— 广场上滚动时颜色不重样，也避免「五张图看起来像同一张」。
 */
const ASSETS = [
  {
    file: "official-badminton.png",
    activityId: "00000000-0000-4000-8000-000000000001",
    title: "周六滨江羽毛球新手局",
    category: "SPORTS",
    /** 官方局用品牌紫（与 C 端「官方」徽章同源），色块用薄荷绿 */
    from: [0x2f, 0x1b, 0xb8],
    to: [0x7c, 0x22, 0xce],
    accent: [0x10, 0xb9, 0x81],
    composition: "arc",
  },
  {
    file: "food-cocktail.png",
    activityId: "00000000-0000-4000-8000-000000000006",
    title: "新天地小酒馆探店",
    category: "FOOD",
    from: [0xf9, 0x73, 0x16],
    to: [0xdc, 0x26, 0x26],
    accent: [0xfe, 0xe0, 0x8a],
    composition: "bars",
  },
  {
    file: "outdoor-hiking.png",
    activityId: "00000000-0000-4000-8000-000000000010",
    title: "共青森林公园徒步",
    category: "OUTDOOR",
    from: [0x04, 0x78, 0x57],
    to: [0x16, 0xa3, 0x4a],
    accent: [0xfa, 0xcc, 0x15],
    composition: "peaks",
  },
  {
    file: "culture-exhibition.png",
    activityId: "00000000-0000-4000-8000-000000000013",
    title: "西岸美术馆看展",
    category: "CULTURE",
    from: [0x0f, 0x76, 0x6e],
    to: [0x43, 0x38, 0xca],
    accent: [0xa5, 0xf3, 0xfc],
    composition: "grid",
  },
  {
    file: "boardgame-night.png",
    activityId: "00000000-0000-4000-8000-000000000015",
    title: "徐家汇桌游夜",
    category: "BOARDGAME",
    from: [0x9a, 0x34, 0x12],
    to: [0xea, 0x58, 0x0c],
    accent: [0xfd, 0xe0, 0x8a],
    composition: "rings",
  },
];

// ---------------------------------------------------------------------------
// PNG 编码（零依赖）
// ---------------------------------------------------------------------------

/** CRC32 查表（PNG 的 chunk 校验用）。 */
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBytes = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

/**
 * 把 RGB 像素缓冲编码成 PNG。
 *
 * - 颜色类型 2（truecolor RGB）、位深 8 —— 够用且体积小；
 * - 每行前置一个 filter 字节 0（None）—— 简单且压缩率对渐变足够。
 */
function encodePng(pixels, width, height) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(pixels.buffer, pixels.byteOffset + y * stride, stride).copy(
      raw,
      y * (stride + 1) + 1,
    );
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// 画布（一点简单的合成工具）
// ---------------------------------------------------------------------------

function createCanvas(width, height) {
  return { width, height, data: new Uint8ClampedArray(width * height * 3) };
}

/** 颜色混合（线性 RGB，够用）。 */
function mix(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

/** 叠一个带透明度的颜色（source-over）。 */
function blend(canvas, x, y, color, alpha) {
  if (alpha <= 0) return;
  const index = (y * canvas.width + x) * 3;
  const dst = canvas.data;
  const a = Math.min(1, alpha);
  dst[index] = dst[index] * (1 - a) + color[0] * a;
  dst[index + 1] = dst[index + 1] * (1 - a) + color[1] * a;
  dst[index + 2] = dst[index + 2] * (1 - a) + color[2] * a;
}

/** 对角渐变铺底。 */
function fillGradient(canvas, from, to) {
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const t = (x / canvas.width + y / canvas.height) / 2;
      const color = mix(from, to, t);
      const index = (y * canvas.width + x) * 3;
      canvas.data[index] = color[0];
      canvas.data[index + 1] = color[1];
      canvas.data[index + 2] = color[2];
    }
  }
}

/** 实心圆（硬边，不要柔光 —— 柔光会糊成「一团光斑」，不像实体物件）。 */
function drawDisc(canvas, cx, cy, radius, color, alpha = 1) {
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(canvas.width - 1, Math.ceil(cx + radius));
  const minY = Math.max(0, Math.floor(cy - radius));
  const maxY = Math.min(canvas.height - 1, Math.ceil(cy + radius));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (Math.hypot(x - cx, y - cy) > radius) continue;
      blend(canvas, x, y, color, alpha);
    }
  }
}

/** 圆形色块（边缘用 smoothstep 做柔化，避免硬边显得廉价）。 */
function drawCircle(canvas, cx, cy, radius, color, alpha) {
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(canvas.width - 1, Math.ceil(cx + radius));
  const minY = Math.max(0, Math.floor(cy - radius));
  const maxY = Math.min(canvas.height - 1, Math.ceil(cy + radius));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const distance = Math.hypot(x - cx, y - cy);
      if (distance > radius) continue;
      const edge = (radius - distance) / (radius * 0.25);
      blend(canvas, x, y, color, alpha * Math.min(1, edge));
    }
  }
}

/** 圆角矩形色块。 */
function drawRoundedRect(canvas, x0, y0, w, h, radius, color, alpha) {
  const maxX = Math.min(canvas.width - 1, Math.floor(x0 + w));
  const maxY = Math.min(canvas.height - 1, Math.floor(y0 + h));
  for (let y = Math.max(0, Math.floor(y0)); y <= maxY; y += 1) {
    for (let x = Math.max(0, Math.floor(x0)); x <= maxX; x += 1) {
      const dx = Math.max(x0 + radius - x, 0, x - (x0 + w - radius));
      const dy = Math.max(y0 + radius - y, 0, y - (y0 + h - radius));
      if (dx > 0 && dy > 0) {
        if (Math.hypot(dx, dy) > radius) continue;
      }
      blend(canvas, x, y, color, alpha);
    }
  }
}

/** 斜向色带（贯穿画面的那条「斜线」）。 */
function drawBand(canvas, offset, thickness, color, alpha) {
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const d = Math.abs(x - y * 1.6 - offset);
      if (d > thickness) continue;
      const edge = (thickness - d) / (thickness * 0.35);
      blend(canvas, x, y, color, alpha * Math.min(1, edge));
    }
  }
}

/** 矩形描边（画「画框」用）。 */
function drawRectOutline(canvas, x0, y0, w, h, thickness, color, alpha) {
  drawRoundedRect(canvas, x0, y0, w, thickness, thickness / 2, color, alpha);
  drawRoundedRect(
    canvas,
    x0,
    y0 + h - thickness,
    w,
    thickness,
    thickness / 2,
    color,
    alpha,
  );
  drawRoundedRect(
    canvas,
    x0,
    y0,
    thickness,
    h,
    thickness / 2,
    color,
    alpha,
  );
  drawRoundedRect(
    canvas,
    x0 + w - thickness,
    y0,
    thickness,
    h,
    thickness / 2,
    color,
    alpha,
  );
}

/** 三角形（画山峰用）。 */
function drawTriangle(canvas, ax, ay, bx, by, cx, cy, color, alpha) {
  const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
  const maxX = Math.min(canvas.width - 1, Math.ceil(Math.max(ax, bx, cx)));
  const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)));
  const maxY = Math.min(canvas.height - 1, Math.ceil(Math.max(ay, by, cy)));
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (area === 0) return;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const w0 = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / area;
      const w1 = ((cx - bx) * (y - by) - (cy - by) * (x - bx)) / area;
      const w2 = ((ax - cx) * (y - cy) - (ay - cy) * (x - cx)) / area;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      blend(canvas, x, y, color, alpha);
    }
  }
}

/** 网格（文化那张用 —— 美术馆的展墙感）。 */
function drawGrid(canvas, step, color, alpha) {
  for (let x = 0; x < canvas.width; x += step) {
    for (let y = 0; y < canvas.height; y += 1) {
      blend(canvas, x, y, color, alpha);
      blend(canvas, x + 1, y, color, alpha * 0.6);
    }
  }
  for (let y = 0; y < canvas.height; y += step) {
    for (let x = 0; x < canvas.width; x += 1) {
      blend(canvas, x, y, color, alpha);
      blend(canvas, x, y + 1, color, alpha * 0.6);
    }
  }
}

/** 圆环（描边圆）。 */
function drawCircleOutline(canvas, cx, cy, radius, thickness, color, alpha) {
  const minX = Math.max(0, Math.floor(cx - radius - thickness));
  const maxX = Math.min(canvas.width - 1, Math.ceil(cx + radius + thickness));
  const minY = Math.max(0, Math.floor(cy - radius - thickness));
  const maxY = Math.min(canvas.height - 1, Math.ceil(cy + radius + thickness));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const distance = Math.abs(Math.hypot(x - cx, y - cy) - radius);
      if (distance > thickness) continue;
      blend(canvas, x, y, color, alpha * (1 - distance / thickness));
    }
  }
}

/** 按构图类型组装画面。 */
function compose(asset) {
  const canvas = createCanvas(WIDTH, HEIGHT);
  fillGradient(canvas, asset.from, asset.to);

  const white = [255, 255, 255];
  switch (asset.composition) {
    // 运动（官方）：实心球 + 球场斜线 —— 「一颗球」是最好认的运动符号
    case "arc":
      drawDisc(canvas, WIDTH * 0.72, HEIGHT * 0.38, 165, asset.accent);
      drawCircleOutline(canvas, WIDTH * 0.72, HEIGHT * 0.38, 165, 6, white, 0.55);
      drawBand(canvas, 150, 46, white, 0.16);
      drawBand(canvas, 330, 20, white, 0.12);
      drawRoundedRect(canvas, WIDTH * 0.06, HEIGHT * 0.22, 200, 200, 30, white, 0.22);
      break;
    // 美食：三根高低不一的「杯子」 + 一圈暖光
    case "bars":
      drawRoundedRect(canvas, WIDTH * 0.11, HEIGHT * 0.24, 132, 400, 40, asset.accent, 0.9);
      drawRoundedRect(canvas, WIDTH * 0.3, HEIGHT * 0.44, 132, 280, 40, white, 0.42);
      drawRoundedRect(canvas, WIDTH * 0.49, HEIGHT * 0.16, 132, 460, 40, asset.accent, 0.62);
      drawCircle(canvas, WIDTH * 0.85, HEIGHT * 0.3, 150, asset.accent, 0.3);
      drawCircleOutline(canvas, WIDTH * 0.85, HEIGHT * 0.3, 150, 11, white, 0.5);
      break;
    // 户外：两座山峰 + 一轮太阳
    case "peaks":
      drawTriangle(
        canvas,
        WIDTH * 0.02,
        HEIGHT * 0.98,
        WIDTH * 0.3,
        HEIGHT * 0.24,
        WIDTH * 0.58,
        HEIGHT * 0.98,
        asset.accent,
        0.92,
      );
      drawTriangle(
        canvas,
        WIDTH * 0.42,
        HEIGHT * 0.98,
        WIDTH * 0.68,
        HEIGHT * 0.4,
        WIDTH * 0.96,
        HEIGHT * 0.98,
        white,
        0.5,
      );
      drawDisc(canvas, WIDTH * 0.83, HEIGHT * 0.2, 78, white, 0.92);
      break;
    // 文化：画框 + 一块展墙色块
    case "grid":
      drawGrid(canvas, 96, white, 0.1);
      drawRoundedRect(
        canvas,
        WIDTH * 0.58,
        HEIGHT * 0.18,
        330,
        330,
        26,
        asset.accent,
        0.85,
      );
      drawRectOutline(
        canvas,
        WIDTH * 0.09,
        HEIGHT * 0.16,
        400,
        340,
        14,
        white,
        0.85,
      );
      break;
    // 桌游：同心圆 + 一颗五点骰子
    case "rings": {
      drawCircle(canvas, WIDTH * 0.74, HEIGHT * 0.5, 250, asset.accent, 0.34);
      for (const radius of [110, 180, 250]) {
        drawCircleOutline(canvas, WIDTH * 0.74, HEIGHT * 0.5, radius, 6, white, 0.42);
      }
      const pip = 46;
      const pips = [
        [0.11, 0.18],
        [0.11, 0.46],
        [0.11, 0.74],
        [0.26, 0.32],
        [0.26, 0.6],
      ];
      for (const [px, py] of pips) {
        drawRoundedRect(
          canvas,
          WIDTH * px,
          HEIGHT * py,
          pip,
          pip,
          10,
          white,
          0.92,
        );
      }
      break;
    }
    default:
      throw new Error(`未知的构图类型：${asset.composition}`);
  }

  // 统一压一层顶部暗角 —— C 端卡片顶部会压「契合度」胶囊，需要对比度。
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const v = 1 - 0.18 * (1 - y / canvas.height);
      const index = (y * canvas.width + x) * 3;
      canvas.data[index] *= v;
      canvas.data[index + 1] *= v;
      canvas.data[index + 2] *= v;
    }
  }

  return encodePng(canvas.data, canvas.width, canvas.height);
}

// ---------------------------------------------------------------------------
// 清单
// ---------------------------------------------------------------------------

function buildManifest() {
  return {
    version: 1,
    note: "种子封面资产清单 —— 由 scripts/generate-seed-covers.mjs 生成，勿手改",
    assets: ASSETS.map((asset) => ({
      file: `covers/${asset.file}`,
      activityId: asset.activityId,
      title: asset.title,
      category: asset.category,
      contentType: "image/png",
    })),
  };
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

export { ASSETS, buildManifest, compose, COVERS_DIR, MANIFEST_PATH, WIDTH, HEIGHT };

/** 这个文件被**直接执行**（而不是被 import）时才跑生成/校验。 */
function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return pathToFileURL(resolve(entry)).href === import.meta.url;
  } catch {
    return false;
  }
}

function main() {
  const checkOnly = process.argv.includes("--check");
  const manifest = buildManifest();
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;

  if (checkOnly) {
    let current = "";
    try {
      current = readFileSync(MANIFEST_PATH, "utf8");
    } catch {
      current = "";
    }
    if (current !== manifestText) {
      console.error(
        "seed-assets/manifest.json 与生成脚本不一致 —— 跑 `node scripts/generate-seed-covers.mjs`",
      );
      process.exit(1);
    }
    for (const asset of ASSETS) {
      const png = compose(asset);
      const existing = readFileSync(join(COVERS_DIR, asset.file));
      if (!existing.equals(png)) {
        console.error(`seed-assets/covers/${asset.file} 与生成脚本不一致`);
        process.exit(1);
      }
    }
    console.log(`seed 封面资产是最新的：${ASSETS.length} 张`);
    return;
  }

  mkdirSync(COVERS_DIR, { recursive: true });
  for (const asset of ASSETS) {
    const png = compose(asset);
    writeFileSync(join(COVERS_DIR, asset.file), png);
    console.log(
      `生成 seed-assets/covers/${asset.file}  ${WIDTH}×${HEIGHT}  ${(
        png.length / 1024
      ).toFixed(1)} KB  → ${asset.category} ${asset.title}`,
    );
  }
  writeFileSync(MANIFEST_PATH, manifestText);
  console.log(`生成 seed-assets/manifest.json（${ASSETS.length} 条）`);
}

if (isDirectRun()) main();
