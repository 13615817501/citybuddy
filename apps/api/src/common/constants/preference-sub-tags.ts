import type {
  C01NonCategoryTag,
  C01PreferenceTag,
  C01_PREFERENCE_TAG_MAP,
  PreferenceTag,
} from "@citybuddy/shared";

/**
 * C01 细分标签 → 活动类目（**运行时副本**）。
 *
 * **为什么要在后端也有一份**：
 * `@citybuddy/shared` **只产出类型声明、不产出运行时 JS**（0009a 起是 `emitDeclarationOnly`），
 * 而 `apps/api` 是 CommonJS 且 Nest 依赖 `emitDecoratorMetadata` ——
 * 运行期 `require()` shared 的值**没有实现可 require**
 * （见 `common/geo/districts.ts` 里的同一段论证）。
 * 所以后端要有自己的运行时副本 —— 但**不许漂**，靠下面两道**编译期**断言守住。
 *
 * **为什么由后端推导类目**（而不是前端把类目和细分标签一起传上来）：
 * 两份输入各说各话时，账号上会出现「界面显示勾了『剧本杀』，
 * 但画像里没有 boardgame」这种**静默不一致** ——
 * 用户以为选上了，检索却看不见。以细分标签为准、类目由它推导，只有一个事实源。
 */

/** 细分标签 → 类目。键与 shared 的 `C01_PREFERENCE_TAG_MAP` **完全一致**。 */
export const SUB_TAG_CATEGORIES = {
  羽毛球搭子: ["sports"],
  网球双打: ["sports"],
  夜跑小队: ["sports"],
  极限飞盘: ["sports"],
  徒步骑行: ["outdoor", "walking"],
  周末早午餐: ["food"],
  咖啡特调品鉴: ["food"],
  "剧本杀/重策桌游": ["boardgame"],
  精酿特调微醺: ["food"],
} as const satisfies Record<C01PreferenceTag, readonly PreferenceTag[]>;

/**
 * 编译期断言 ①：**键集与 shared 完全一致**。
 *
 * `satisfies Record<C01PreferenceTag, …>` 已经在**编译期**保证：
 * 少一个键、多一个键、或值不是合法的 `PreferenceTag` —— 都**编译不过**。
 */

/**
 * 编译期断言 ②：**值（每个标签的类目列表）与 shared 完全一致**。
 *
 * `Equals` 是「类型完全相同」的判定（不是子类型判定）——
 * 所以「徒步骑行」少写一个 `walking`、或者两个类目**顺序**不同，都会编译不过。
 */
type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;

export const SUB_TAG_CATEGORIES_MATCH_SHARED: Equals<
  typeof SUB_TAG_CATEGORIES,
  typeof C01_PREFERENCE_TAG_MAP
> = true;

/**
 * 那 4 个「时间与准则」标签 —— **不落画像**。
 *
 * 它们描述的是时间偏好、费用方式与新手门槛，装进类目维度会污染画像语义。
 * 但它们**是用户的选择**，要存下来供回显（否则刷新一次就没了）。
 */
export const NON_CATEGORY_SUB_TAGS = [
  "AA制透明",
  "工作日下班后",
  "周末全天可约",
  "新手包容/友好",
] as const satisfies readonly C01NonCategoryTag[];

/** 全部 13 个细分标签（校验用）。 */
export const PREFERENCE_SUB_TAGS: readonly string[] = [
  ...Object.keys(SUB_TAG_CATEGORIES),
  ...NON_CATEGORY_SUB_TAGS,
];

/** 这个取值是不是约定的细分标签。 */
export function isPreferenceSubTag(value: string): boolean {
  return PREFERENCE_SUB_TAGS.includes(value);
}

/**
 * 细分标签 → **类目**（去重）。
 *
 * 「时间与准则」那 4 个标签**不产出任何类目**。
 */
export function categoriesOfSubTags(
  subTags: readonly string[],
): PreferenceTag[] {
  const result: PreferenceTag[] = [];
  for (const label of subTags) {
    const categories =
      SUB_TAG_CATEGORIES[label as keyof typeof SUB_TAG_CATEGORIES];
    if (!categories) continue;
    for (const category of categories) {
      if (!result.includes(category)) result.push(category);
    }
  }
  return result;
}
