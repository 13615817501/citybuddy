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

  // ---- 0008a-2：C 端 AI 找局页（设计稿 C03） ----

  /** 找局页「全城寻局」主按钮上的火箭（白色，落在渐变底上） */
  rocketLaunch: "/static/icons/rocket-launch.svg",
  /** 找局页输入卡右上角的「重置」 */
  refresh: "/static/icons/refresh.svg",
  /** 意图胶囊标题旁的「心智」图标 */
  psychology: "/static/icons/psychology.svg",
  /** 匹配理由区块标题旁的星 */
  stars: "/static/icons/stars.svg",
  /** 「让 AI 为你一键发起此局」按钮上的魔杖 */
  magicButton: "/static/icons/magic-button.svg",
  /** 空结果引导卡那个渐变圆形里的图标（白色） */
  addTask: "/static/icons/add-task.svg",
  /** 底部导航「发起」 */
  addCircle: "/static/icons/add-circle.svg",
  /** 底部导航「我的」 */
  person: "/static/icons/person.svg",
  /**
   * 品牌角标的**白色版**（C03 的「契合度」胶囊在渐变底上要用白色）。
   *
   * ⚠️ 与 `autoAwesome` 是**同一个字形、两种颜色** ——
   * 颜色烤进文件，所以是两个文件，不是在页面里换色。
   */
  autoAwesomeWhite: "/static/icons/auto-awesome-white.svg",
  /** 品牌角标的**主色版**（底部导航「AI找局」当前项） */
  autoAwesomePrimary: "/static/icons/auto-awesome-primary.svg",
  /** 罗盘的**线性版**（底部导航「广场」；品牌角标那个是白色实心，不能混用） */
  exploreOutline: "/static/icons/explore-outline.svg",
  /** 偏好设置页顶栏的返回箭头 */
  arrowBack: "/static/icons/arrow-back.svg",
} as const;

export type IconName = keyof typeof ICON_PATHS;

/** 图标的静态资源地址。 */
export function iconUrl(name: IconName): string {
  return ICON_PATHS[name];
}
