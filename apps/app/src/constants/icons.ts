/**
 * 图标资源清单 —— 指向 `apps/app/src/static/icons/` 下的 `.svg` 文件。
 *
 * 依据 `harness/conventions/frontend-ui-assets.md`：
 *   ① 优先**从设计稿提取**（`scripts/extract-design-icons.mjs`）；
 *   ② 没有现成切图才**生成**干净 SVG（`scripts/generate-design-icons.mjs`）；
 *   ③ 纯 CSS 画图标 —— **禁止**。
 *
 * ⚠️ **为什么是文件而不是页面里的内联 `<svg>`**：
 * 微信小程序**不支持 `<svg>` 标签**（只在 `<image>` 里支持 svg 文件），
 * 而 H5 与小程序要跑同一套代码 → 统一落盘成 `.svg`，页面用 `<image>` 引用。
 * 这是对「内联」的平台适配，**不是**降级成 CSS 拼图。
 *
 * ⚠️ **颜色烤进了文件**：每个图标在设计稿里只有一种用法、一种颜色。
 */
export const ICON_PATHS = {
  /** 品牌方块中心的指南针（设计稿字形 explore，FILL） */
  explore: "/static/icons/explore.svg",
  /** 品牌角标（设计稿字形 auto_awesome） */
  autoAwesome: "/static/icons/auto-awesome.svg",
  /** 偏好设置卡片的滑杆（设计稿字形 tune） */
  tune: "/static/icons/tune.svg",
  /** 运动活力分组（设计稿字形 sports_tennis） */
  shuttlecock: "/static/icons/shuttlecock.svg",
  /** 探店体验分组（设计稿字形 local_cafe） */
  cafe: "/static/icons/cafe.svg",
  /** 时间与准则分组（设计稿字形 schedule） */
  schedule: "/static/icons/schedule.svg",
  /** 常住区域卡片（设计稿字形 place） */
  place: "/static/icons/place.svg",
  /** 合规卡片（设计稿字形 verified_user） */
  verifiedUser: "/static/icons/verified-user.svg",
  /** 授权按钮的微信气泡（**从设计稿 inline <svg> 提取**） */
  wechat: "/static/icons/wechat.svg",
} as const;

export type IconName = keyof typeof ICON_PATHS;

/** 图标的静态资源地址。 */
export function iconUrl(name: IconName): string {
  return ICON_PATHS[name];
}
