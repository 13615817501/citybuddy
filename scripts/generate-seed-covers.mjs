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
 * 种子封面走的是**饱和色多层渐变 + 类目几何主体 + 纹理 + 底部压暗** ——
 * 两者一眼能分辨：演示时看到饱和色块 = 真封面，看到浅紫柔光 = 占位图。
 *
 * ## 层次（为什么不是「渐变 + 几个圆」）
 *
 * 单层渐变 + 几何块看着像**占位图升级版** ⇒ 每一张都按**画海报**的方式叠：
 *
 * 1. **底色**：对角双色渐变（类目色）；
 * 2. **光**：左上角一处**径向高光**（给平面加一层「光源」）；
 * 3. **体积**：主体形状**画两遍** —— 先画一层**深色偏移**（影子），再画本体 ⇒ 有厚度；
 * 4. **纹理**：极淡的**网格** + **斜向细纹** + **细噪点**（噪点同时消除渐变色带）；
 * 5. **主体**：每个类目一套几何母题（球 / 杯 / 山 / 画框 / 骰子）；
 * 6. **压暗**：**底部渐变压暗** —— 给标题留出可读的位置（C 端卡片与详情页都压了字）；
 * 7. **水印**：角落一个小号类目标记（很淡，不抢主体）。
 *
 * ⚠️ **主体都在中间安全区**（x ∈ [15%, 85%]、y ∈ [15%, 75%]）——
 * 广场卡片与详情页都按 `aspectFill` **裁切**，主体贴边会被切掉。
 *
 * ## 确定性
 *
 * 噪点用**固定种子的 LCG**，不用 `Math.random` ⇒
 * **同输入逐字节一致**（`scripts/check-seed-assets.mjs` 靠这个比对产物与脚本）。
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
/** ⚠️ **兜底产物单独放一个目录**，不与图库静态图混在一起 ——
 * 守卫的「未登记文件」规则只看 `seed-assets/covers/`，兜底目录不参与。 */
const COVERS_DIR = join(ASSETS_DIR, "fallback", "covers");
const MANIFEST_PATH = join(ASSETS_DIR, "fallback", "manifest.json");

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
    /** 官方局用品牌紫（与 C 端「官方」徽章同源），主体用薄荷绿 */
    from: [0x2f, 0x1b, 0xb8],
    to: [0x7c, 0x22, 0xce],
    accent: [0x10, 0xb9, 0x81],
    motif: "ball",
  },
  {
    file: "food-cocktail.png",
    activityId: "00000000-0000-4000-8000-000000000006",
    title: "新天地小酒馆探店",
    category: "FOOD",
    from: [0xf9, 0x73, 0x16],
    to: [0xdc, 0x26, 0x26],
    accent: [0xfe, 0xe0, 0x8a],
    motif: "cups",
  },
  {
    file: "outdoor-hiking.png",
    activityId: "00000000-0000-4000-8000-000000000010",
    title: "共青森林公园徒步",
    category: "OUTDOOR",
    from: [0x04, 0x78, 0x57],
    to: [0x16, 0xa3, 0x4a],
    accent: [0xfa, 0xcc, 0x15],
    motif: "peaks",
  },
  {
    file: "culture-exhibition.png",
    activityId: "00000000-0000-4000-8000-000000000013",
    title: "西岸美术馆看展",
    category: "CULTURE",
    from: [0x0f, 0x76, 0x6e],
    to: [0x43, 0x38, 0xca],
    accent: [0xa5, 0xf3, 0xfc],
    motif: "frame",
  },
  {
    file: "boardgame-night.png",
    activityId: "00000000-0000-4000-8000-000000000015",
    title: "徐家汇桌游夜",
    category: "BOARDGAME",
    from: [0x9a, 0x34, 0x12],
    to: [0xea, 0x58, 0x0c],
    accent: [0xfd, 0xe0, 0x8a],
    motif: "die",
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
// 画布（合成工具）
// ---------------------------------------------------------------------------

function createCanvas(width, height) {
  return { width, height, data: new Uint8ClampedArray(width * height * 3) };
}

/** 颜色混合（线性 RGB）。 */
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

/** 径向高光（左上角一处「光源」）—— 给平面加一层纵深。 */
function addRadialGlow(canvas, cx, cy, radius, color, strength) {
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(canvas.width - 1, Math.ceil(cx + radius));
  const minY = Math.max(0, Math.floor(cy - radius));
  const maxY = Math.min(canvas.height - 1, Math.ceil(cy + radius));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const d = Math.hypot(x - cx, y - cy) / radius;
      if (d > 1) continue;
      // 平方衰减：中心亮、边缘平滑收
      const falloff = (1 - d) * (1 - d);
      blend(canvas, x, y, color, strength * falloff);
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

/** 圆环（描边圆）。 */
function drawRing(canvas, cx, cy, radius, thickness, color, alpha) {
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

/** 圆弧（一段圆环）—— 用角度区间画「运动轨迹」。 */
function drawArc(canvas, cx, cy, radius, thickness, from, to, color, alpha) {
  const minX = Math.max(0, Math.floor(cx - radius - thickness));
  const maxX = Math.min(canvas.width - 1, Math.ceil(cx + radius + thickness));
  const minY = Math.max(0, Math.floor(cy - radius - thickness));
  const maxY = Math.min(canvas.height - 1, Math.ceil(cy + radius + thickness));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const angle = Math.atan2(y - cy, x - cx);
      if (angle < from || angle > to) continue;
      const distance = Math.abs(Math.hypot(x - cx, y - cy) - radius);
      if (distance > thickness) continue;
      blend(canvas, x, y, color, alpha * (1 - distance / thickness));
    }
  }
}

/** 圆角矩形。 */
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

/** 细网格纹理（几乎看不见，但**能消掉大面积渐变的「塑料感」**）。 */
function addGridTexture(canvas, step, color, alpha) {
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      if (x % step === 0) blend(canvas, x, y, color, alpha);
      if (y % step === 0) blend(canvas, x, y, color, alpha * 0.8);
    }
  }
}

/** 斜向细纹（画面的「动势」）。 */
function addStreaks(canvas, color, alpha) {
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const d = Math.abs((x * 0.6 - y) % 260);
      if (d > 3) continue;
      blend(canvas, x, y, color, alpha * (1 - d / 3));
    }
  }
}

/**
 * **有序抖动**（Bayer 4×4）—— 给渐变加一点颗粒，同时**消除渐变色带**
 * （8bit 渐变在暗部会看出「一格一格」的台阶）。
 *
 * ⚠️ **为什么不用随机噪点**：随机噪点**不可压缩** ⇒ 一张 1200×630 的 PNG
 * 会从 ~150 KB 涨到 **1.7 MB**（实测），仓库里放 5 张就 8 MB。
 * 有序抖动是**周期图案** ⇒ 压缩率高，且同样是确定性的。
 *
 * ⚠️ 确定性：矩阵固定 ⇒ 同输入逐字节一致。
 */
const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

function addDither(canvas, amplitude) {
  for (let y = 0; y < canvas.height; y += 1) {
    const row = BAYER4[y & 3];
    for (let x = 0; x < canvas.width; x += 1) {
      const offset = (row[x & 3] / 16 - 0.5) * amplitude;
      const index = (y * canvas.width + x) * 3;
      canvas.data[index] += offset;
      canvas.data[index + 1] += offset;
      canvas.data[index + 2] += offset;
    }
  }
}

/** 底部压暗 —— 给标题留位置（C 端卡片与详情页都会在封面上压字）。 */
function addBottomScrim(canvas, from, strength) {
  const start = Math.floor(canvas.height * from);
  for (let y = start; y < canvas.height; y += 1) {
    const t = (y - start) / (canvas.height - start);
    const alpha = strength * t * t;
    for (let x = 0; x < canvas.width; x += 1) {
      blend(canvas, x, y, [0, 0, 0], alpha);
    }
  }
}

/** 顶部轻微压暗（让卡片顶部的胶囊有对比度）。 */
function addTopScrim(canvas, from, strength) {
  const end = Math.floor(canvas.height * from);
  for (let y = 0; y < end; y += 1) {
    const t = 1 - y / end;
    const alpha = strength * t * t;
    for (let x = 0; x < canvas.width; x += 1) {
      blend(canvas, x, y, [0, 0, 0], alpha);
    }
  }
}

// ---------------------------------------------------------------------------
// 类目母题（主体都在中间安全区，防裁切）
// ---------------------------------------------------------------------------

/**
 * 母题统一签名。
 *
 * `dx` / `dy` 是**影子偏移**（先画一层深色偏移，再画本体 ⇒ 有厚度）；
 * `alpha` 是整层的强度。
 */
function drawMotif(canvas, motif, colors, dx, dy, alpha) {
  const W = canvas.width;
  const H = canvas.height;
  const accent = colors.accent;
  const white = colors.white;
  const dark = colors.dark;

  switch (motif) {
    // 运动：一颗球 + 运动弧线
    case "ball": {
      const cx = W * 0.62 + dx;
      const cy = H * 0.44 + dy;
      drawDisc(canvas, cx, cy, 168, accent, alpha);
      drawRing(canvas, cx, cy, 168, 7, white, alpha * 0.75);
      drawRing(canvas, cx, cy, 112, 5, dark, alpha * 0.35);
      drawArc(canvas, W * 0.3, H * 0.62, 210, 8, -1.1, 0.5, white, alpha * 0.4);
      drawArc(canvas, W * 0.3, H * 0.62, 262, 5, -1.0, 0.4, white, alpha * 0.22);
      break;
    }
    // 美食：三只高矮不一的杯 + 一圈盘沿
    case "cups": {
      drawRing(canvas, W * 0.52, H * 0.62, 300, 10, white, alpha * 0.35);
      drawRoundedRect(
        canvas,
        W * 0.16 + dx,
        H * 0.2 + dy,
        118,
        H * 0.52,
        38,
        accent,
        alpha * 0.92,
      );
      drawRoundedRect(
        canvas,
        W * 0.34 + dx,
        H * 0.36 + dy,
        118,
        H * 0.36,
        38,
        white,
        alpha * 0.45,
      );
      drawRoundedRect(
        canvas,
        W * 0.52 + dx,
        H * 0.14 + dy,
        118,
        H * 0.58,
        38,
        accent,
        alpha * 0.68,
      );
      drawRoundedRect(
        canvas,
        W * 0.7 + dx,
        H * 0.44 + dy,
        118,
        H * 0.28,
        38,
        white,
        alpha * 0.28,
      );
      break;
    }
    // 户外：两座山 + 一轮太阳
    case "peaks": {
      drawDisc(canvas, W * 0.78, H * 0.24, 76, white, alpha * 0.92);
      drawTriangle(
        canvas,
        W * 0.04 + dx,
        H * 0.94 + dy,
        W * 0.3 + dx,
        H * 0.22 + dy,
        W * 0.58 + dx,
        H * 0.94 + dy,
        accent,
        alpha * 0.95,
      );
      drawTriangle(
        canvas,
        W * 0.44 + dx,
        H * 0.94 + dy,
        W * 0.7 + dx,
        H * 0.4 + dy,
        W * 0.98 + dx,
        H * 0.94 + dy,
        white,
        alpha * 0.55,
      );
      break;
    }
    // 文化：一只画框 + 一块展墙色块
    case "frame": {
      drawRoundedRect(
        canvas,
        W * 0.56 + dx,
        H * 0.16 + dy,
        300,
        300,
        22,
        accent,
        alpha * 0.9,
      );
      drawRectOutline(
        canvas,
        W * 0.1 + dx,
        H * 0.18 + dy,
        360,
        310,
        13,
        white,
        alpha * 0.9,
      );
      drawRectOutline(
        canvas,
        W * 0.16 + dx,
        H * 0.26 + dy,
        240,
        200,
        6,
        dark,
        alpha * 0.3,
      );
      break;
    }
    // 桌游：一颗骰子 + 同心圆
    case "die": {
      drawRing(canvas, W * 0.7, H * 0.46, 250, 7, white, alpha * 0.4);
      drawRing(canvas, W * 0.7, H * 0.46, 186, 5, white, alpha * 0.28);
      const dieX = W * 0.14 + dx;
      const dieY = H * 0.2 + dy;
      const dieSize = 210;
      drawRoundedRect(
        canvas,
        dieX,
        dieY,
        dieSize,
        dieSize,
        46,
        white,
        alpha * 0.92,
      );
      // ⚠️ **点数的位置必须相对骰子本体**（用画布的绝对比例会把点甩到骰子外面去）
      const pip = 34;
      const pips = [
        [0.2, 0.18],
        [0.64, 0.18],
        [0.42, 0.41],
        [0.2, 0.64],
        [0.64, 0.64],
      ];
      for (const [px, py] of pips) {
        drawRoundedRect(
          canvas,
          dieX + dieSize * px,
          dieY + dieSize * py,
          pip,
          pip,
          9,
          dark,
          alpha * 0.55,
        );
      }
      break;
    }
    default:
      throw new Error(`未知的母题类型：${motif}`);
  }
}

/** 角落的小号类目水印（很淡，不抢主体）。 */
function addWatermark(canvas, accent) {
  const cx = WIDTH * 0.08;
  const cy = HEIGHT * 0.14;
  drawRing(canvas, cx, cy, 22, 4, accent, 0.3);
  drawDisc(canvas, cx + 46, cy, 7, accent, 0.26);
  drawDisc(canvas, cx + 66, cy, 7, accent, 0.2);
}

// ---------------------------------------------------------------------------
// 组装
// ---------------------------------------------------------------------------

/** 按类目母题组装画面。 */
function compose(asset) {
  const canvas = createCanvas(WIDTH, HEIGHT);
  const white = [255, 255, 255];
  const shadow = [0, 0, 0];

  // ① 底色：对角双色渐变
  fillGradient(canvas, asset.from, asset.to);
  // ② 光：左上角一处高光 + 右下角一处体量
  addRadialGlow(canvas, WIDTH * 0.16, HEIGHT * 0.1, WIDTH * 0.55, white, 0.16);
  addRadialGlow(
    canvas,
    WIDTH * 0.9,
    HEIGHT * 0.86,
    WIDTH * 0.45,
    asset.accent,
    0.16,
  );
  // ③ 纹理：网格 + 斜纹（几乎看不见，但消掉「塑料感」）
  addGridTexture(canvas, 48, white, 0.022);
  addStreaks(canvas, white, 0.05);
  // ④ 主体：先画**影子**（深色偏移），再画本体 ⇒ 有厚度
  drawMotif(canvas, asset.motif, { accent: asset.accent, white, dark: shadow }, 10, 14, 0.35);
  drawMotif(canvas, asset.motif, { accent: asset.accent, white, dark: shadow }, 0, 0, 1);
  // ⑤ 水印
  addWatermark(canvas, asset.accent);
  // ⑥ 压暗：顶部一点（胶囊对比度）+ 底部一条（标题位）
  addTopScrim(canvas, 0.28, 0.22);
  addBottomScrim(canvas, 0.58, 0.42);
  // ⑦ 有序抖动（消渐变色带；**不用随机噪点** —— 那会把 PNG 撑到 1.7 MB/张）
  addDither(canvas, 1);

  return encodePng(canvas.data, canvas.width, canvas.height);
}

// ---------------------------------------------------------------------------
// 清单
// ---------------------------------------------------------------------------

function buildManifest() {
  return {
    version: 1,
    note: "离线兜底封面清单 —— 由 scripts/generate-seed-covers.mjs 生成，勿手改",
    assets: ASSETS.map((asset) => ({
      file: `covers/${asset.file}`,
      activityId: asset.activityId,
      title: asset.title,
      category: asset.category,
      contentType: "image/png",
      generated: true,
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
      `生成 seed-assets/fallback/covers/${asset.file}  ${WIDTH}×${HEIGHT}  ${(
        png.length / 1024
      ).toFixed(1)} KB  → ${asset.category} ${asset.title}`,
    );
  }
  writeFileSync(MANIFEST_PATH, manifestText);
  console.log(`生成 seed-assets/fallback/manifest.json（${ASSETS.length} 条）`);
}

if (isDirectRun()) main();
