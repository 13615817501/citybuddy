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

  /**
   * schedule —— 时钟。
   *
   * ⚠️ **主色蓝**（#3525cd），不是深灰 —— 这个图标在四处都是「时间」语义
   * （发局页时间格、活动卡时间、详情页时间、偏好分组），而那些地方的设计稿
   * 用的是主色图标。原稿的深灰（#464555）是 C02 偏好分组里的深色变体。
   */
  "schedule.svg": {
    source: "设计稿字形 schedule（主色版）",
    content: stroke(
      '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.2V12l3.2 2"/>',
      "#3525cd",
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

  // ------------------------------------------------------------------
  // 0008a-2（C 端 AI 找局页，设计稿 C03）新增的 8 个
  // ------------------------------------------------------------------

  /**
   * auto_awesome —— **白色版**。
   *
   * 同一个字形在两个设计稿里有两种颜色：C01 的品牌角标是**翠绿**（`auto-awesome.svg`），
   * C03 的「契合度」胶囊在**渐变底**上要用白色。
   * 颜色是烤进文件的 → 所以这里给第二个文件，而不是在页面里换色。
   */
  "auto-awesome-white.svg": {
    source: "设计稿字形 auto_awesome（FILL，白色版）",
    content: fill(
      `<path d="${[
        sparkle(8.2, 10.4, 6.4, 6.8),
        sparkle(17.2, 5.0, 3.2, 3.4),
        sparkle(17.4, 16.0, 3.0, 3.2),
      ].join("")}"/>`,
      "#ffffff",
    ),
  },

  /**
   * auto_awesome —— **主色版**（底部导航「AI找局」当前项）。
   *
   * 三个颜色版本各有各的用处，颜色烤进文件，所以是三个文件：
   *   · `auto-awesome.svg`        翠绿 —— C01 的品牌角标
   *   · `auto-awesome-white.svg`  白色 —— C03 的「契合度」胶囊（在渐变底上）
   *   · `auto-awesome-primary.svg` 主色 —— 底部导航当前项
   */
  "auto-awesome-primary.svg": {
    source: "设计稿字形 auto_awesome（FILL，主色版）",
    content: fill(
      `<path d="${[
        sparkle(8.2, 10.4, 6.4, 6.8),
        sparkle(17.2, 5.0, 3.2, 3.4),
        sparkle(17.4, 16.0, 3.0, 3.2),
      ].join("")}"/>`,
      "#3525cd",
    ),
  },

  /**
   * explore —— **线性版**（底部导航「广场」）。
   *
   * ⚠️ 与品牌角标那个 `explore.svg`（**白色实心**，落在渐变方块上）不是同一个文件：
   * 导航在**浅色底**上，要的是深色线性罗盘。
   */
  "explore-outline.svg": {
    source: "设计稿字形 explore（线性版）",
    content: stroke(
      '<circle cx="12" cy="12" r="9"/><path d="m15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1 5.1-2.1Z"/>',
      "#464555",
    ),
  },

  /**
   * arrow_back —— 偏好设置页顶栏的返回箭头。
   *
   * 偏好设置页现在是**从找局页「设置」按钮进来的**（不是应用入口），
   * 所以需要一个返回箭头 —— 否则用户进去就出不来了。
   */
  "arrow-back.svg": {
    source: "设计稿字形 arrow_back",
    content: stroke(
      '<path d="M15 4.5 7.5 12l7.5 7.5"/>',
      "#131b2e",
    ),
  },

  /**
   * rocket_launch —— 找局页「全城寻局」主按钮上的火箭。
   *
   * 设计稿用的是 Material Symbols 的**字体字形**（rocket_launch），
   * 字形在 CDN 上、小程序端拿不到 → 按其形态重绘成 SVG（优先级 ②）。
   *
   * ⚠️ **字形是「倾斜」的** —— Material 的 `rocket_launch` 是一枚**朝右上方 45°**
   * 的火箭（不是竖直的）。用户 2026-11-18 验收时指出「设计稿是倾斜的」。
   * → 这里画的是竖直的火箭，**整体顺时针转 45°**（`rotate(45 12 12)`：
   * 屏幕坐标里顺时针 = SVG 的正角度），机头就指向右上、尾焰落在左下，与设计稿一致。
   *
   * ⚠️ 与 `explore` 那类**品牌标志**不同，这个不要求 1:1 ——
   * 页面里它只有「发射/出发」这一个语义，干净可辨即可。
   */
  "rocket-launch.svg": {
    source: "设计稿字形 rocket_launch（倾斜 45°）",
    content: stroke(
      '<g transform="rotate(45 12 12)"><path d="M12 2.2c2.7 2.7 4.2 6 4.2 9.5 0 2.1-.4 3.9-1.1 5.3H8.9c-.7-1.4-1.1-3.2-1.1-5.3 0-3.5 1.5-6.8 4.2-9.5Z"/><circle cx="12" cy="9.4" r="1.9"/><path d="M7.7 13.4 5.2 17.6l3.1-.7"/><path d="M16.3 13.4l2.5 4.2-3.1-.7"/><path d="M10.6 19.4h2.8L12 22l-1.4-2.6Z"/></g>',
      "#ffffff",
    ),
  },

  /** refresh —— 找局页输入卡右上角的「重置」。 */
  "refresh.svg": {
    source: "设计稿字形 refresh",
    content: stroke(
      '<path d="M19.6 12a7.6 7.6 0 1 1-2.24-5.36"/><path d="M18 3.4v4.1h-4.1"/>',
      "#464555",
    ),
  },

  /**
   * psychology —— 意图胶囊标题旁的「心智」图标。
   *
   * 轮廓是**侧脸头形**（Material Symbols psychology 的辨识特征），
   * 里面两道弧表示「在想」—— 比纯色块更能表达「AI 在理解意图」。
   */
  "psychology.svg": {
    source: "设计稿字形 psychology",
    content: stroke(
      '<path d="M15.4 20.6v-1.7c2.3-1.3 3.7-3.6 3.7-6.2 0-4.1-3.2-7.4-7.2-7.4S4.7 8.6 4.7 12.7c0 1.9.7 3.7 2 5l.4 2.9h3.1v-1.5h1.7v1.5h3.5Z"/><path d="M9.4 10.6c1-1 2.7-.9 3.6.3"/><path d="M9.7 14.3c1.3 1 3.1 1.1 4.4.2"/>',
      "#3525cd",
    ),
  },

  /** stars —— 匹配理由区块标题旁的星（表示「AI 给出的理由」）。 */
  "stars.svg": {
    source: "设计稿字形 stars",
    content: stroke(
      '<path d="m12 2.9 2.85 5.77 6.37.93-4.61 4.49 1.09 6.34L12 17.44l-5.7 3-1.09-6.35-4.61-4.49 6.37-.92L12 2.9Z"/>',
      "#712ae2",
    ),
  },

  /**
   * magic_button —— 「让 AI 为你一键发起此局」按钮上的魔杖。
   *
   * 魔杖 + 两颗小星（设计稿里这个图标是 FILL 的多子路径，
   * 这里用**干净的单色线性版**——本页图标体系全是单色描边）。
   */
  "magic-button.svg": {
    source: "设计稿字形 magic_button",
    content: stroke(
      '<path d="M4 20 13.6 10.4"/><path d="M11.9 7.6 16.4 12.1"/><path d="M18.4 3.2 19.1 5.6 21.5 6.3 19.1 7 18.4 9.4 17.7 7 15.3 6.3 17.7 5.6 18.4 3.2Z" fill="#712ae2" stroke="none"/><path d="M6.2 3.4 6.7 5.1 8.4 5.6 6.7 6.1 6.2 7.8 5.7 6.1 4 5.6 5.7 5.1 6.2 3.4Z" fill="#712ae2" stroke="none"/>',
      "#712ae2",
    ),
  },

  /**
   * add_task —— 空结果引导卡那个渐变圆形里的图标。
   *
   * 形态是**带加号的清单板**（Material Symbols add_task），
   * 白色描边，因为底子是渐变色块。
   */
  "add-task.svg": {
    source: "设计稿字形 add_task",
    content: stroke(
      '<rect x="4" y="4.2" width="16" height="16.8" rx="3"/><path d="M9 4.4v-.6A1.3 1.3 0 0 1 10.3 2.5h3.4A1.3 1.3 0 0 1 15 3.8v.6"/><path d="M12 10.6v6M9 13.6h6"/>',
      "#ffffff",
    ),
  },

  /** add_circle —— 底部导航「发起」。 */
  "add-circle.svg": {
    source: "设计稿字形 add_circle",
    content: stroke(
      '<circle cx="12" cy="12" r="8.6"/><path d="M12 8.2v7.6M8.2 12h7.6"/>',
      "#464555",
    ),
  },

  /** person —— 底部导航「我的」。 */
  "person.svg": {
    source: "设计稿字形 person",
    content: stroke(
      '<circle cx="12" cy="8.2" r="3.6"/><path d="M4.9 20.3c0-3.4 3.2-5.9 7.1-5.9s7.1 2.5 7.1 5.9"/>',
      "#464555",
    ),
  },

  // ------------------------------------------------------------------
  // 0008b（C 端广场页 / 详情页，设计稿 C02 + C05）新增的 14 个
  //
  // ⚠️ **一律走单色描边**（与本套图标里已有的 tune / place / person / arrow-back
  // 同一套语言）—— 设计稿 C02/C05 用的是 Material Symbols 的**字形**，
  // 小程序端拿不到 CDN 字体 → 按优先级 ② 生成干净的 SVG。
  // ------------------------------------------------------------------

  /** home —— 详情页顶栏的「返回首页」。 */
  "home.svg": {
    source: "设计稿字形 home",
    content: stroke(
      '<path d="M3.5 10.6 12 3.6l8.5 7"/><path d="M5.6 9.4V20h12.8V9.4"/><path d="M10 20v-5.6h4V20"/>',
      "#131b2e",
    ),
  },

  /** shield —— 详情页「安全与实名保护指引」的标题图标。 */
  "shield.svg": {
    source: "设计稿字形 security / shield",
    content: stroke(
      '<path d="M12 3 4.6 6v5.8c0 4.3 3 8.3 7.4 9.4 4.4-1.1 7.4-5.1 7.4-9.4V6L12 3Z"/>',
      "#ba1a1a",
    ),
  },

  /** person-add —— 席位网格里的「虚位以待」。 */
  "person-add.svg": {
    source: "设计稿字形 person_add",
    content: stroke(
      '<circle cx="9.2" cy="7.8" r="3.6"/><path d="M2.6 20c0-3.4 2.9-5.6 6.6-5.6.9 0 1.8.13 2.6.38"/><path d="M18 14v6M15 17h6"/>',
      "#712ae2",
    ),
  },

  /** payments —— 详情页费用分摊区块的图标。 */
  "payments.svg": {
    source: "设计稿字形 payments",
    content: stroke(
      '<path d="M3.2 7.5h17.6v11H3.2z"/><path d="M3.2 10.8h17.6"/><path d="M6.6 14.6h4.2"/>',
      "#712ae2",
    ),
  },

  /** warning —— 详情页的安全警示框。 */
  "warning.svg": {
    source: "设计稿字形 warning",
    content: stroke(
      '<path d="M12 3.6 2.6 20h18.8L12 3.6Z"/><path d="M12 9.8v4.6"/><path d="M12 17.1v.1"/>',
      "#ba1a1a",
    ),
  },

  /** lock —— 紧急联系人输入框的「端到端脱敏加密」标记。 */
  "lock.svg": {
    source: "设计稿字形 lock",
    content: stroke(
      '<path d="M6.4 10.4V8a5.6 5.6 0 0 1 11.2 0v2.4"/><path d="M5 10.4h14v9.6H5z"/>',
      "#777587",
    ),
  },

  /** chat-bubble-outline —— 详情页底部的「在线问局」。 */
  "chat-bubble-outline.svg": {
    source: "设计稿字形 chat_bubble_outline",
    content: stroke(
      '<path d="M20.5 11.8c0 3.9-3.8 7-8.5 7-.9 0-1.8-.1-2.6-.3L4 20.4l1.6-4.3c-1.4-1.2-2.1-2.7-2.1-4.3 0-3.9 3.8-7 8.5-7s8.5 3.1 8.5 7Z"/>',
      "#464555",
    ),
  },

  /** share —— 详情页底部的「分享活动」。 */
  "share.svg": {
    source: "设计稿字形 ios_share",
    content: stroke(
      '<path d="M12 3.6v11"/><path d="m8 7.6 4-4 4 4"/><path d="M5 12.6v7.4h14v-7.4"/>',
      "#464555",
    ),
  },

  /** arrow-forward —— 详情页底部主 CTA 上的箭头。 */
  "arrow-forward.svg": {
    source: "设计稿字形 arrow_forward",
    content: stroke(
      '<path d="M4 12h15"/><path d="m13 6 6 6-6 6"/>',
      "#ffffff",
    ),
  },

  /** check-circle —— 报名成功弹层的对勾。 */
  "check-circle.svg": {
    source: "设计稿字形 check_circle",
    content: stroke(
      '<circle cx="12" cy="12" r="8.8"/><path d="m8 12.2 2.8 2.8 5.4-5.6"/>',
      "#006e4b",
    ),
  },

  /** close —— 报名成功弹层的关闭按钮。 */
  "close.svg": {
    source: "设计稿字形 close",
    content: stroke(
      '<path d="M6.2 6.2 17.8 17.8M17.8 6.2 6.2 17.8"/>',
      "#464555",
    ),
  },

  /** content-copy —— 复制入队暗号。 */
  "content-copy.svg": {
    source: "设计稿字形 content_copy",
    content: stroke(
      '<path d="M9 9h10.5v11.5H9z"/><path d="M15 6.5V4H4.5v11H7"/>',
      "#3525cd",
    ),
  },

  /** info —— 报名成功弹层的履约提醒。 */
  "info.svg": {
    source: "设计稿字形 info",
    content: stroke(
      '<circle cx="12" cy="12" r="8.8"/><path d="M12 11v5.4"/><path d="M12 7.6v.1"/>',
      "#712ae2",
    ),
  },

  /** calendar-month —— 活动卡片的开始时间。 */
  "calendar-month.svg": {
    source: "设计稿字形 calendar_month",
    content: stroke(
      '<path d="M4.5 6.5h15v13h-15z"/><path d="M4.5 10.6h15"/><path d="M8.2 3.6v4M15.8 3.6v4"/><path d="M8 14h3.2v3.2H8z"/>',
      "#3525cd",
    ),
  },

  /**
   * explore —— **线性版的主色态**（底部导航「广场」当前项）。
   *
   * ⚠️ 与 `explore-outline.svg`（灰色态）是**同一个字形、两种颜色** ——
   * 颜色烤进文件，所以是两个文件，不是在页面里换色
   * （与 `auto-awesome` 的三个颜色版本同一套路）。
   */
  "explore-outline-primary.svg": {
    source: "设计稿字形 explore（线性版，主色态）",
    content: stroke(
      '<circle cx="12" cy="12" r="9"/><path d="m15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1 5.1-2.1Z"/>',
      "#3525cd",
    ),
  },

  /**
   * auto_awesome —— **紫色 FILL 版**（找局页「AI 意图理解与混合召回」标题前的星）。
   *
   * ⚠️ 设计稿 C03 那一行是
   * `<span class="material-symbols-outlined text-secondary text-[20px]" FILL>auto_awesome</span>`
   * —— **紫色的实心四角星**，不是 emoji。
   */
  "auto-awesome-secondary.svg": {
    source: "设计稿字形 auto_awesome（FILL，紫色）",
    content: fill(
      `<path d="${[
        sparkle(8.2, 10.4, 6.4, 6.8),
        sparkle(17.2, 5.0, 3.2, 3.4),
        sparkle(17.4, 16.0, 3.0, 3.2),
      ].join("")}"/>`,
      "#712ae2",
    ),
  },

  /**
   * auto_awesome —— **浅绿 FILL 版**（广场页 Agent 卡 badge 上的星）。
   *
   * ⚠️ 设计稿 C02 那个 badge 的图标是 `text-tertiary-fixed`（#6ffbbe 浅绿），
   * 与 badge 里的文字同色 —— 用白色会跟文字对不上。
   */
  "auto-awesome-tertiary.svg": {
    source: "设计稿字形 auto_awesome（FILL，浅绿）",
    content: fill(
      `<path d="${[
        sparkle(8.2, 10.4, 6.4, 6.8),
        sparkle(17.2, 5.0, 3.2, 3.4),
        sparkle(17.4, 16.0, 3.0, 3.2),
      ].join("")}"/>`,
      "#6ffbbe",
    ),
  },

  /**
   * auto_awesome —— **灰实心版**（底部导航「AI找局」的**非当前项**）。
   *
   * ⚠️ **两态必须同款同尺寸，只差颜色**：当前 = `#3525cd` 实心、
   *   非当前 = `#464555`（`on-surface-variant`）实心 —— 同一段路径、同一个 viewBox，
   *   换色就完了。**不做空心版**：空心与实心是两种观感，
   *   切 tab 时星星会看起来"变形 + 缩了一圈"（用户 2026-11-20 判过）。
   * ⚠️ 设计稿源码里非当前项确实没带 `FILL`，但**设计稿的字体字形**
   *   非 FILL 只是描边变细、星还是那颗星 —— 我们重绘的路径一去掉 FILL
   *   就变成明显更小的空心星，观感对不上，所以以**实心的灰版**为准。
   */
  "auto-awesome-muted.svg": {
    source: "设计稿字形 auto_awesome（FILL，非当前项灰版）",
    content: fill(
      `<path d="${[
        sparkle(8.2, 10.4, 6.4, 6.8),
        sparkle(17.2, 5.0, 3.2, 3.4),
        sparkle(17.4, 16.0, 3.0, 3.2),
      ].join("")}"/>`,
      "#464555",
    ),
  },

  /** chevron-right —— 广场页官方横幅右侧的箭头。 */
  "chevron-right.svg": {
    source: "设计稿字形 chevron_right",
    content: stroke(
      '<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>',
      "#464555",
    ),
  },

  /**
   * shield —— **深绿版**（详情页「发起人资质与履约记录」右上角的官方标识胶囊）。
   *
   * ⚠️ 那个胶囊的底是 `bg-tertiary-fixed`（**浅绿** #6ffbbe）、文字是
   * `text-tertiary-container`（**深绿** #006e4b）⇒ 图标也要**深绿**才看得清
   * （浅绿版压在浅绿底上会看不见 —— 与广场那条横幅同一个坑）。
   *
   * ⚠️ **为什么不用 `verified-user`（带勾）**：那个字形会被读成「这个人被认证过」，
   * 而我们系统里**没有**个人认证流程（`users` 表没有实名字段）。
   * 这里表达的是「**这条活动是平台官方发布的**」⇒ 用**纯盾牌**。
   */
  "shield-tertiary.svg": {
    source: "设计稿字形 shield（深绿版，详情页官方标识胶囊）",
    content: stroke(
      '<path d="M12 3 4.6 6v5.8c0 4.3 3 8.3 7.4 9.4 4.4-1.1 7.4-5.1 7.4-9.4V6L12 3Z"/>',
      "#006e4b",
    ),
  },

  /**
   * shield —— **白色版**（设计稿 C05 详情页「发起人」头像**右下角角标**）。
   *
   * ⚠️ 设计稿 C05 那个角标是 `bg-primary-container`（紫 #4f46e5）的圆底 +
   * `text-on-primary`（**白**）的盾牌 ⇒ 白描边压在紫底上才看得清。
   * 之前用的是深绿描边的 `verified-user`，压在紫底上**又暗又读成「已认证」**——
   * 而「实名认证」在我们系统里**根本不存在**（见 `design.md` D2.1 的处置）。
   *
   * 颜色烤进文件（项目约定：一个图标一种颜色）→ 另存一份，不在页面里换色。
   */
  "shield-white.svg": {
    source: "设计稿字形 shield（白色版，详情页发起人头像角标）",
    content: stroke(
      '<path d="M12 3 4.6 6v5.8c0 4.3 3 8.3 7.4 9.4 4.4-1.1 7.4-5.1 7.4-9.4V6L12 3Z"/>',
      "#ffffff",
    ),
  },

  /**
   * shield —— **浅绿版**（广场页「官方认证」横幅的圆底上）。
   *
   * ⚠️ 设计稿 C02 那个圆底是 `bg-tertiary-container`（深绿 #006e4b），
   * 盾牌是 `text-tertiary-fixed`（**浅绿 #6ffbbe**）——
   * 之前用了深绿描边的版本，压在深绿底上**几乎看不见**。
   * 颜色烤进文件（前端规范）→ 另存一份，不在页面里换色。
   */
  "shield-light.svg": {
    source: "设计稿字形 shield（浅绿版，广场页官方横幅）",
    content: stroke(
      '<path d="M12 3 4.6 6v5.8c0 4.3 3 8.3 7.4 9.4 4.4-1.1 7.4-5.1 7.4-9.4V6L12 3Z"/>',
      "#6ffbbe",
    ),
  },

  /**
   * sports_score —— 详情页「装备自备与提供清单」的图标。
   *
   * 形态是**一张带勾的清单**（Material Symbols sports_score）。
   */
  "equipment-list.svg": {
    source: "设计稿字形 sports_score",
    content: stroke(
      '<path d="M4 6.5h6M4 12h6M4 17.5h6"/><path d="m13 6 2 2 4-4"/><path d="m13 16.5 2 2 4-4"/>',
      "#3525cd",
    ),
  },

  /**
   * photo-camera —— 发局页「更换主题封面」（设计稿字形 photo_camera）。
   *
   * ⚠️ 设计稿 C04 用的是 Material Symbols 的**字体字形**（photo_camera），
   * 字形在 CDN 上、小程序端拿不到 → 按其官方路径重绘成 SVG（优先级 ②）。
   *
   * 形态：相机机身 + 上凸的取景器 + 圆形镜头。
   */
  "photo-camera.svg": {
    source: "设计稿字形 photo_camera",
    content: stroke(
      '<path d="M3.5 8.5h3.2l1.5-2.2h7.6l1.5 2.2h3.2v11H3.5z"/><circle cx="12" cy="14" r="3.4"/>',
      "#3525cd",
    ),
  },

  /**
   * group —— 发局页「群名单」入口的图标（设计稿字形 group）。
   *
   * 形态：三个圆头小人并排（中间那个稍高）。
   */
  "group.svg": {
    source: "设计稿字形 group",
    content: stroke(
      '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><circle cx="17.5" cy="9.5" r="2.5"/><path d="M16.5 14.6c2.4.3 4 2 4 4.4"/>',
      "#3525cd",
    ),
  },

  /**
   * phone —— 报名成功页的「团长联系方式」（设计稿字形 phone）。
   *
   * 形态：一台听筒斜放的座机。
   */
  "phone.svg": {
    source: "设计稿字形 phone",
    content: stroke(
      '<path d="M6.5 3.5 9 4l-.7 3.2-2-.8a11 11 0 0 0 3.3 3.3l-.8-2L12 6.9l.5 2.5c.3 1.5-.7 2.9-2.2 3.2-4.7 1-9.9-4.2-8.9-8.9.3-1.5 1.7-2.5 3.2-2.2Z"/>',
      "#3525cd",
    ),
  },

  /**
   * report —— 举报入口的图标（设计稿字形 report）。
   *
   * 形态：一张纸 + 一个感叹号（举报「说明 + 警示」）。
   */
  "report.svg": {
    source: "设计稿字形 report",
    content: stroke(
      '<path d="M5.5 3.5h9l4 4v13h-13z"/><path d="M14.5 3.5v4h4"/><path d="M12 9.5v4.5"/><path d="M12 17h.01"/>',
      "#3525cd",
    ),
  },

  /**
   * check —— 免责协议勾选框里的对勾。
   *
   * ⚠️ **只有对勾、没有外圈** —— 外圈由 CSS 画（未勾选是空心圈，
   * 勾上是主色实心圈 + 这个白色对勾）。
   * 白色是因为它落在主色实心圈上。
   */
  "check.svg": {
    source: "设计稿字形 check",
    content: stroke('<path d="m4.8 12.4 4.6 4.6L19.2 7"/>', "#ffffff"),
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

/**
 * 占位图（**不是图标**，是插画）—— 活动封面图没有时用的默认图。
 *
 * ⚠️ **为什么必须有一张设计过的占位图**：
 * 活动封面图来自对象存储，**很多活动根本没有封面**（`coverUrl` 为 null），
 * 而图片地址也可能失效（对象被删、链接过期）。
 * → 兜底**不能是一块灰底**（看起来像「图没加载出来」），
 * 也不能是**浏览器默认的破图图标**（小程序端根本没有那个图标，只有一个空框）。
 * → 兜底要是一张**看着就是设计的一部分**的图。
 *
 * 这张图用设计 token 里的色（`--cb-surface-container-low` → `--cb-primary-fixed`
 * → `--cb-secondary-fixed`）+ 品牌渐变方块 + 品牌罗盘，
 * 与 C01 的品牌区同一套语言。
 *
 * ⚠️ **尺寸按卡片封面区给**（750×360 ≈ 卡片宽 750rpx × 封面高 200rpx），
 * 页面用 `mode="aspectFill"` 铺满，比例略有出入也不会变形。
 */
const PLACEHOLDER_DIR = resolve(
  resolve(here, ".."),
  "apps/app/src/static/placeholders",
);

/** 品牌罗盘（`explore` 字形，白色实心，**三个子路径**）—— 与品牌角标同一个。 */
const BRAND_COMPASS =
  '<path fill="#ffffff" fill-rule="evenodd" d="M12 10.9c-.61 0-1.1.49-1.1 1.1s.49 1.1 1.1 1.1c.61 0 1.1-.49 1.1-1.1s-.49-1.1-1.1-1.1ZM12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2Zm2.19 12.19L6 18l3.81-8.19L18 6l-3.81 8.19Z"/>';

const ACTIVITY_COVER_PLACEHOLDER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 750 360" width="750" height="360">
  <defs>
    <linearGradient id="cbBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f2f3ff"/>
      <stop offset="0.5" stop-color="#e2dfff"/>
      <stop offset="1" stop-color="#eaddff"/>
    </linearGradient>
    <linearGradient id="cbTile" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#3525cd"/>
      <stop offset="1" stop-color="#712ae2"/>
    </linearGradient>
    <radialGradient id="cbGlow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#8a4cfc" stop-opacity="0.25"/>
      <stop offset="1" stop-color="#8a4cfc" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="750" height="360" fill="url(#cbBg)"/>
  <circle cx="120" cy="40" r="150" fill="url(#cbGlow)"/>
  <circle cx="650" cy="330" r="160" fill="url(#cbGlow)"/>
  <g transform="translate(327 132)">
    <rect width="96" height="96" rx="28" fill="url(#cbTile)"/>
    <g transform="translate(24 24) scale(2)">${BRAND_COMPASS}</g>
  </g>
</svg>
`;

mkdirSync(PLACEHOLDER_DIR, { recursive: true });
writeFileSync(
  resolve(PLACEHOLDER_DIR, "activity-cover.svg"),
  ACTIVITY_COVER_PLACEHOLDER,
  "utf8",
);
console.log(
  `✓ 生成 activity-cover.svg —— 活动封面占位图（设计 token 底色 + 品牌方块）→ apps/app/src/static/placeholders/`,
);
