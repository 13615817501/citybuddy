/**
 * 后端枚举 → 运营看的中文标签。
 *
 * ⚠️ **放在一处** —— 五个页面都要显示状态，
 * 散着写就会出现「活动页叫『报名中』、用户页叫『开放中』」这种不一致。
 * 认不出的值**原样显示**（比显示成空白强）。
 */

/** 活动状态。 */
export const ACTIVITY_STATUS_LABELS: Record<string, string> = {
  DRAFT: "草稿",
  OPEN: "报名中",
  FULL: "已满员",
  ONGOING: "进行中",
  COMPLETED: "已结束",
  CANCELLED: "已取消",
  OFFLINE: "已下架",
};

/** 举报状态。 */
export const REPORT_STATUS_LABELS: Record<string, string> = {
  PENDING: "待处理",
  PROCESSING: "处理中",
  RESOLVED: "已处理",
  REJECTED: "已驳回",
};

/** 用户状态。 */
export const USER_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "正常",
  BANNED: "已封禁",
  INACTIVE: "已停用",
};

/** 敏感词分类。 */
export const SENSITIVE_WORD_CATEGORY_LABELS: Record<string, string> = {
  PORN: "色情",
  GAMBLE: "赌博",
  DRUG: "毒品",
  TRAFFIC: "引流",
  OTHER: "其他",
};

/**
 * 活动品类。
 *
 * ⚠️ **放这里而不是各页面自己写一份** —— 看板的品类环图（0011）
 * 与活动列表的品类列要显示**同一个中文名**；
 * 两处各写一份，改了标签只改一处就会漂。
 */
export const CATEGORY_LABELS: Record<string, string> = {
  SPORTS: "运动",
  FOOD: "美食",
  OUTDOOR: "户外",
  CULTURE: "文化",
  BOARDGAME: "桌游",
  STUDY: "学习",
  OTHER: "其他",
};

/** 取标签 —— 认不出的原样返回。 */
export function labelOf(
  labels: Record<string, string>,
  value: string | null | undefined,
): string {
  if (!value) return "—";
  return labels[value] ?? value;
}
