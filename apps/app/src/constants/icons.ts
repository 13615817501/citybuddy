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
  /**
   * auto_awesome 的**灰色实心版**（底部导航「AI找局」的**非当前项**）。
   *
   * ⚠️ 与 `autoAwesomePrimary` **同一段路径、同一尺寸，只差颜色** ——
   * 两态做成"实心 vs 空心"会让星星在切 tab 时看起来变形缩一圈。
   */
  autoAwesomeMuted: "/static/icons/auto-awesome-muted.svg",
  /** 品牌角标的**紫色版**（找局页「AI 意图理解与混合召回」标题前的星） */
  autoAwesomeSecondary: "/static/icons/auto-awesome-secondary.svg",
  /** 品牌角标的**浅绿版**（广场页 Agent 卡 badge 上的星，与 badge 文字同色） */
  autoAwesomeTertiary: "/static/icons/auto-awesome-tertiary.svg",
  /** 罗盘的**线性版**（底部导航「广场」；品牌角标那个是白色实心，不能混用） */
  exploreOutline: "/static/icons/explore-outline.svg",
  /** 罗盘线性版的**主色态**（底部导航「广场」当前项 —— 颜色烤进文件，故另存一份） */
  exploreOutlinePrimary: "/static/icons/explore-outline-primary.svg",
  /** 偏好设置页顶栏的返回箭头 */
  arrowBack: "/static/icons/arrow-back.svg",

  // ---- 0008b：C 端广场页（C02）与详情页（C05） ----

  /** 详情页顶栏的「返回首页」 */
  home: "/static/icons/home.svg",
  /** 详情页「安全与实名保护指引」的标题图标 */
  shield: "/static/icons/shield.svg",
  /** 席位网格里的「虚位以待」 */
  personAdd: "/static/icons/person-add.svg",
  /** 详情页费用分摊区块 */
  payments: "/static/icons/payments.svg",
  /** 详情页的安全警示框 */
  warning: "/static/icons/warning.svg",
  /** 紧急联系人输入框的「端到端脱敏加密」标记 */
  lock: "/static/icons/lock.svg",
  /** 详情页底部的「在线问局」 */
  chatBubbleOutline: "/static/icons/chat-bubble-outline.svg",
  /** 详情页底部的「分享活动」 */
  share: "/static/icons/share.svg",
  /** 详情页底部主 CTA 上的箭头（白色，落在主色底上） */
  arrowForward: "/static/icons/arrow-forward.svg",
  /** 报名成功弹层的对勾 */
  checkCircle: "/static/icons/check-circle.svg",
  /** 报名成功弹层的关闭按钮 */
  close: "/static/icons/close.svg",
  /** 复制集合特征 */
  contentCopy: "/static/icons/content-copy.svg",
  /** 报名成功弹层的履约提醒 */
  info: "/static/icons/info.svg",
  /** 活动卡片的开始时间 */
  calendarMonth: "/static/icons/calendar-month.svg",
  /** 免责协议勾选框里的对勾（白色，落在主色实心圈上） */
  check: "/static/icons/check.svg",
  /** 广场页官方横幅右侧的箭头 */
  chevronRight: "/static/icons/chevron-right.svg",
  /** 广场页官方横幅圆底上的盾牌（**浅绿**，深绿底上要看得见） */
  shieldLight: "/static/icons/shield-light.svg",
  /**
   * **白色版**盾牌 —— 详情页「发起人」头像**右下角角标**（设计稿 C05）。
   *
   * ⚠️ 那个角标是 `bg-primary-container`（紫）圆底 + `text-on-primary`（白）盾牌 ⇒
   * 白描边压在紫底上才看得清。
   * ⚠️ 之前用的是深绿的 `verified-user`（带勾）—— 压在紫底上**又暗、又读成「已认证」**，
   * 而「实名认证」在我们系统里**不存在**（见 `design.md` D2.1）。
   */
  shieldWhite: "/static/icons/shield-white.svg",
  /**
   * **深绿版**盾牌 —— 详情页「发起人资质与履约记录」右上角的**官方活动**标识胶囊。
   *
   * ⚠️ 那个胶囊是浅绿底（`--cb-tertiary-fixed`）+ 深绿字 ⇒ 图标也要深绿才看得清。
   * ⚠️ **不用 `verified-user`（带勾）** —— 那会被读成「这个人被认证过」，
   * 我们系统里**没有**个人认证流程；这里表达的是「平台官方发布的活动」。
   */
  shieldTertiary: "/static/icons/shield-tertiary.svg",
  /** 详情页「装备自备与提供清单」的图标 */
  equipmentList: "/static/icons/equipment-list.svg",

  // ---- 0008c-1：C 端发局页（设计稿 C04） ----

  /** 发局页「更换主题封面」 */
  photoCamera: "/static/icons/photo-camera.svg",
  /** 个人中心「群名单」入口（0008c-2 用） */
  group: "/static/icons/group.svg",
  /** 报名成功页的「团长联系方式」 */
  phone: "/static/icons/phone.svg",
  /** 举报入口 */
  report: "/static/icons/report.svg",
  /**
   * **shield-check 的中性色版**（发局页「发布须知」用）。
   *
   * ⚠️ 与 `verifiedUser` 是**同一个字形、两种颜色** —— 颜色烤进文件
   *（项目约定：一个图标一种颜色），所以是两个文件，不在页面里换色。
   *
   * ⚠️ 为什么要另存一份：发局页那个是**说明性**图标，不是「已认证」徽章，
   * 用深绿会读成「已通过」；设计稿那里用的是中性描边色。
   */
  verifiedUserMuted: "/static/icons/verified-user-muted.svg",
  /**
   * **刷新图标的主色版**（发局页「换组词」「换一换」用）。
   *
   * ⚠️ `refresh.svg` 本身是**深灰**（#464555）—— 放在浅底小按钮上会灰弱到
   * 看不见；发局页那里要的是**蓝紫色**的强调（与「换组词」文字同色）。
   * 同字形两种颜色两个文件（同 `auto-awesome` / `auto-awesome-white`）。
   */
  refreshPrimary: "/static/icons/refresh-primary.svg",
} as const;

export type IconName = keyof typeof ICON_PATHS;

/** 图标的静态资源地址。 */
export function iconUrl(name: IconName): string {
  return ICON_PATHS[name];
}
