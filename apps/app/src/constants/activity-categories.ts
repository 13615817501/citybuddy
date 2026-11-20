/**
 * 活动类目的**中文名** —— 契约里是英文枚举，界面上要中文。
 *
 * ⚠️ **为什么这张表在前端而不放 `packages/shared`**：
 * 它只是**展示用的翻译**，不是跨端契约字段 ——
 * B 端与 C 端的类目文案未必一致（B 端可能要更正式的说法）。
 * 放 shared 会把一句 UI 文案变成跨端事实源。
 * （`0006c` 的「别把报名数写成报名条数」是同一类教训：**两份映射表会漂**。）
 *
 * ⚠️ **但前端只有这一份** —— 别处（意图胶囊、结果卡片）都从这里取，
 * 不许再写第二张 `Record<category, string>`。
 *
 * 取值必须与 `ActivityCategoryDto` 的枚举**逐项对齐**（7 个）。
 */

/** 类目枚举值（小写）→ 中文名。 */
export const ACTIVITY_CATEGORY_LABELS: Record<string, string> = {
  sports: "运动",
  food: "美食",
  outdoor: "户外",
  culture: "文化",
  boardgame: "桌游",
  study: "学习",
  other: "其他",
};

/**
 * 类目的中文名。
 *
 * ⚠️ **认不出来的值一律显示「其他」** —— 不显示原始枚举值，
 * 更不能显示 `undefined`（界面上出现 `undefined` 是最难看的一种 bug）。
 */
export function categoryLabel(category: string | undefined | null): string {
  if (!category) return "其他";
  return ACTIVITY_CATEGORY_LABELS[category.toLowerCase()] ?? "其他";
}

/**
 * 类目筛选胶囊的**有序列表**（广场页用）。
 *
 * ⚠️ **顺序来自这张表本身**，不是另写一份数组 ——
 * 枚举值与中文名仍然只有 {@link ACTIVITY_CATEGORY_LABELS} 一处。
 */
export const ACTIVITY_CATEGORY_OPTIONS: ReadonlyArray<{
  /** 契约里的枚举值（小写）—— 传给 `GET /activities` 的 `category` */
  value: string;
  /** 中文名 */
  label: string;
}> = Object.entries(ACTIVITY_CATEGORY_LABELS).map(([value, label]) => ({
  value,
  label,
}));
