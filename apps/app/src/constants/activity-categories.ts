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

/**
 * **发局页专用**的类目文案（设计稿 C04）。
 *
 * ⚠️ **为什么发局页要另一套文案**：
 * 广场/找局的设计稿（C02/C03）画的是**短名**（「桌游」「户外」），
 * 发局页的设计稿（C04）画的是**长名**（「桌游娱乐」「户外徒步」）。
 * 两套都是设计稿口径 —— 不是哪一套错了，是**两个场景的用词不同**
 * （广场是筛选胶囊，发的场景是「我要组个什么局」，长名更像在描述活动本身）。
 *
 * ⚠️ **枚举值一个不多、一个不少**（契约的 7 个）：本表只是**展示用的翻译**，
 * 键与 {@link ACTIVITY_CATEGORY_LABELS} **逐项对齐**。
 * 设计稿没画「文化」，但契约里有 `culture` ⇒ **保留**（稿子没画 ≠ 能删）。
 *
 * ⚠️ **放在这个文件里而不是发局页里**：枚举→中文名的映射全仓仍然**只有这一处文件**
 * （另写一份就是 `0006c` 踩过的「两份映射表会漂」）。
 */
export const CREATE_CATEGORY_LABELS: Record<string, string> = {
  sports: "运动健身",
  food: "探店咖啡",
  outdoor: "户外徒步",
  culture: "文化",
  boardgame: "桌游娱乐",
  study: "自习充电",
  other: "更多类型",
};

/**
 * 发局页的类目选项（有序）。
 *
 * ⚠️ **顺序对齐设计稿 C04**：运动健身 / 探店咖啡 / 桌游娱乐 / 户外徒步 /
 * 自习充电 / 更多类型，**「文化」保留但放最后**（稿子没画它，但契约里有 `culture`
 * ⇒ 不能删，放后面让它不抢前 6 个的视觉顺序）。
 * 枚举值与中文名仍只来自 {@link CREATE_CATEGORY_LABELS} 一处 ——
 * **这里显式列出顺序**，不跟 `ACTIVITY_CATEGORY_LABELS` 的插入序走
 * （否则「文化」会卡在「户外徒步」前面，不符合设计稿）。
 */
const CREATE_CATEGORY_ORDER = [
  "sports",
  "food",
  "boardgame",
  "outdoor",
  "study",
  "other",
  "culture",
] as const;

export const CREATE_CATEGORY_OPTIONS: ReadonlyArray<{
  value: string;
  label: string;
}> = CREATE_CATEGORY_ORDER.map((value) => ({
  value,
  label: CREATE_CATEGORY_LABELS[value] ?? ACTIVITY_CATEGORY_LABELS[value],
}));
