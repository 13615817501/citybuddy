/**
 * **生成**设计稿里没有现成切图的图标 → `apps/app/src/static/icons/`。
 *
 * 依据 `harness/conventions/frontend-ui-assets.md` 的优先级 ②：
 * 「若无现成切图，生成干净的内联 `<svg>`」。
 *
 * ## 为什么图标是「文件」而不是页面里的内联 `<svg>`
 *
 * 微信小程序**不支持 `<svg>` 标签**（只在 `<image>` 里支持 svg 文件），
 * 而 H5 与小程序要**同一套代码** → 图标统一落盘成 `.svg`，
 * 页面用 `<image src="/static/icons/xxx.svg">` 引用，两端都跑得起来。
 * （这是对「内联」的平台适配；「禁止用 div + 伪元素拼图标」的红线不受影响。）
 *
 * ## 为什么颜色要烤进文件
 *
 * 每个图标在设计稿里只有**一种**用法、一种颜色 →
 * 烤进文件最省事，也不会出现「同一图标两种颜色要两份文件」。
 *
 * 用法：`node scripts/generate-design-icons.mjs`
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(
  resolve(here, ".."),
  "apps/app/src/static/icons",
);

/** 线性图标（描边，Material Symbols 的线性风格）。 */
const stroke = (body, color) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" ` +
  `stroke="${color}" stroke-width="2" stroke-linecap="round" ` +
  `stroke-linejoin="round" width="24" height="24">\n  ${body}\n</svg>\n`;

/** 填充图标。 */
const fill = (body, color) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${color}" ` +
  `width="24" height="24">\n  ${body}\n</svg>\n`;

/**
 * 四角星（**内凹弧边**）—— Material Symbols 的 auto_awesome 就是这个形态。
 *
 * 四条边各用一段「控制点在中心」的二次曲线 → 边是凹的（不是直边菱形）。
 */
function sparkle(cx, cy, w, h) {
  return (
    `M${cx} ${cy - h}` +
    `Q${cx} ${cy} ${cx + w} ${cy}` +
    `Q${cx} ${cy} ${cx} ${cy + h}` +
    `Q${cx} ${cy} ${cx - w} ${cy}` +
    `Q${cx} ${cy} ${cx} ${cy - h}Z`
  );
}

/**
 * 图标清单。
 *
 * `source` 写清楚**这个图标是从哪来的** ——
 * 「设计稿字形」（Material Symbols 的字体字形，小程序端拿不到 CDN 字体，
 * 所以按其官方路径重绘成 SVG）还是「设计稿 inline svg」（直接提取）。
 */
const ICONS = {
  /**
   * explore —— 设计稿品牌方块中心的指南针。
   *
   * 设计稿用的是 Material Symbols 的**字体字形**（explore, FILL），
   * 字形在 CDN 上、小程序端拿不到 → 按官方路径重绘成 SVG（优先级 ②）。
   *
   * ⚠️ `fill-rule="evenodd"` 与**三个子路径**缺一不可：
   *   ① 外圆（白盘）；
   *   ② 平行四边形（**镂空** → 底下的渐变透上来）；
   *   ③ 中心小圆（白）—— 少了它就没有「指南针的轴心」。
   * 奇偶规则下：盘内/针内 = 2（镂空）、盘内/针内/轴心内 = 3（实心）✓。
   */
  "explore.svg": {
    source: "设计稿字形 explore（FILL）",
    content: fill(
      '<path fill-rule="evenodd" d="M12 10.9c-.61 0-1.1.49-1.1 1.1s.49 1.1 1.1 1.1c.61 0 1.1-.49 1.1-1.1s-.49-1.1-1.1-1.1ZM12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2Zm2.19 12.19L6 18l3.81-8.19L18 6l-3.81 8.19Z"/>',
      "#ffffff",
    ),
  },

  /**
   * auto_awesome —— 品牌角标。
   *
   * 设计稿的形态是**一大两小三个内凹四角星**（不是单个星），
   * 大星在中间偏左，两颗小星在右上与右下。
   */
  "auto-awesome.svg": {
    source: "设计稿字形 auto_awesome（FILL）",
    content: fill(
      `<path d="${[
        // 大星在中间偏左，两颗小星在右上 / 右下
        sparkle(8.2, 10.4, 6.4, 6.8),
        sparkle(17.2, 5.0, 3.2, 3.4),
        sparkle(17.4, 16.0, 3.0, 3.2),
      ].join("")}"/>`,
      "#005338",
    ),
  },

  /** tune —— 偏好设置卡片的滑杆图标（设计稿字形）。 */
  "tune.svg": {
    source: "设计稿字形 tune",
    content: stroke(
      '<path d="M4 7h9M17.5 7H20"/><path d="M4 17h3.5M12 17h8"/><circle cx="15.2" cy="7" r="2.2"/><circle cx="9.7" cy="17" r="2.2"/>',
      "#3323cc",
    ),
  },

  /** sports_tennis —— 运动活力分组的羽毛球（设计稿字形）。 */
  "shuttlecock.svg": {
    source: "设计稿字形 sports_tennis",
    content: stroke(
      '<circle cx="12" cy="6" r="3"/><path d="M9.6 9.2 6 20h12l-3.6-10.8"/><path d="M9.6 9.2h4.8"/>',
      "#464555",
    ),
  },

  /** local_cafe —— 探店体验分组的咖啡杯（设计稿字形）。 */
  "cafe.svg": {
    source: "设计稿字形 local_cafe",
    content: stroke(
      '<path d="M4 9h13v5.5A5.5 5.5 0 0 1 11.5 20h-2A5.5 5.5 0 0 1 4 14.5V9Z"/><path d="M17 10.5h1.2a2.4 2.4 0 0 1 0 4.8H17"/><path d="M7.5 3.5v2.5M12 3.5v2.5"/>',
      "#464555",
    ),
  },

  /** schedule —— 时间与准则分组的时钟（设计稿字形）。 */
  "schedule.svg": {
    source: "设计稿字形 schedule",
    content: stroke(
      '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.2V12l3.2 2"/>',
      "#464555",
    ),
  },

  /** place —— 常住区域卡片的地图针（设计稿字形）。 */
  "place.svg": {
    source: "设计稿字形 place",
    content: stroke(
      '<path d="M12 21.2s7-6.4 7-11.2a7 7 0 1 0-14 0c0 4.8 7 11.2 7 11.2Z"/><circle cx="12" cy="10" r="2.6"/>',
      "#3323cc",
    ),
  },

  /** verified_user —— 合规卡片的盾牌（设计稿字形）。 */
  "verified-user.svg": {
    source: "设计稿字形 verified_user",
    content: stroke(
      '<path d="M12 3.2 19 6v5.6c0 4.4-3 7.9-7 9.7-4-1.8-7-5.3-7-9.7V6l7-2.8Z"/><path d="M9.2 12.1l2 2 3.6-3.9"/>',
      "#005338",
    ),
  },
};

mkdirSync(OUT_DIR, { recursive: true });
let count = 0;
for (const [name, icon] of Object.entries(ICONS)) {
  writeFileSync(resolve(OUT_DIR, name), icon.content, "utf8");
  count += 1;
  console.log(`✓ 生成 ${name} —— ${icon.source}`);
}
console.log(`\n共生成 ${count} 个 → apps/app/src/static/icons/`);
