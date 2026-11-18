import { z } from "zod";

/** 用户状态。 */
export const UserStatus = ["active", "banned", "inactive"] as const;
export type UserStatus = (typeof UserStatus)[number];

/** 用户角色。 */
export const UserRole = ["member", "host", "operator", "admin"] as const;
export type UserRole = (typeof UserRole)[number];

/** 偏好标签 —— 登录后勾选，用于生成 AI 初始画像。 */
export const PreferenceTag = [
  "sports",
  "food",
  "outdoor",
  "culture",
  "boardgame",
  "study",
  "walking",
  "music",
] as const;
export type PreferenceTag = (typeof PreferenceTag)[number];

export const UserSchema = z.object({
  id: z.string().uuid(),
  nickname: z.string().min(1).max(50),
  avatarUrl: z.string().url().nullable().default(null),
  /** 信用分（展示用），0–100，越高越可信 */
  creditScore: z.number().min(0).max(100).default(60),
  status: z.enum(UserStatus).default("active"),
  roles: z.array(z.enum(UserRole)).default(["member"]),
  preferenceTags: z.array(z.enum(PreferenceTag)).default([]),
  /**
   * 偏好**细分标签**（用户真正勾的那几个）—— 回显用。
   *
   * ⚠️ 与 `preferenceTags` 的关系：`preferenceTags` 是**类目**（可由细分标签推导），
   * 这一项是**选择本身**（不可推导）—— 所以界面回显只能用这一项，
   * 用类目反推会把「点了 1 个」摊成「4 个都选中」。
   */
  preferenceSubTags: z.array(z.string()).default([]),
  city: z.string().max(50).nullable().default(null),
  /** 常住区域的中文名（展示用）—— 与 `districtCode` 成对 */
  district: z.string().max(50).nullable().default(null),
  /**
   * 行政区划代码（GB/T 2260）—— 结构过滤与排序用。
   * 中文名保留在 `city` / `district` 供展示与理由文案（编码在理由里出现是荒谬的）。
   */
  cityCode: z.string().max(12).nullable().default(null),
  districtCode: z.string().max(12).nullable().default(null),
});
export type User = z.infer<typeof UserSchema>;

/**
 * C01 设计稿（`docs/design/screens/c-end/01-wechat-auth-preferences.html`）里的
 * 13 个细分标签 → `PreferenceTag` 的映射。
 *
 * **为什么需要这张表**：`PreferenceTag` 是跨端唯一事实源（8 个活动类别），
 * 而设计稿画的是面向用户的细分标签（13 个）。两端不一致时**以 shared 为准**
 * （设计稿可改，契约不可各写一份）—— 前端渲染 C01 时用这张表把按钮归到类目，
 * 提交时只提交类目值。
 *
 * **一条细分标签可以映射到多个类目**（「徒步骑行」同时是 outdoor 与 walking）——
 * 用户的勾选表达的是「这类我都行」，不是单选。
 *
 * 设计稿里 `culture` / `study` / `music` 三个类目暂时没有对应按钮：
 * 它们在 shared 里先留着，等业务真要用时再在设计稿补。
 */
export const C01_PREFERENCE_TAG_MAP = {
  羽毛球搭子: ["sports"],
  网球双打: ["sports"],
  夜跑小队: ["sports"],
  极限飞盘: ["sports"],
  徒步骑行: ["outdoor", "walking"],
  周末早午餐: ["food"],
  咖啡特调品鉴: ["food"],
  "剧本杀/重策桌游": ["boardgame"],
  精酿特调微醺: ["food"],
} as const satisfies Record<string, readonly PreferenceTag[]>;
export type C01PreferenceTag = keyof typeof C01_PREFERENCE_TAG_MAP;

/**
 * C01 里剩下的 4 个「时间与准则」标签。
 *
 * **它们不是活动类别** —— 描述的是时间偏好、费用方式与新手门槛，
 * 装进 `PreferenceTag`（活动类别维度）会污染画像的语义。
 * 因此本期**不落 `preferenceTags`**；这张表保留它们的归属，
 * 供 `0008a`（C 端偏好设置页）决定去向 —— 届时若要落库，
 * 需要**新增**一个时间/氛围维度的字段与契约，而不是往 `PreferenceTag` 里塞。
 */
/**
 * 紧急联系人 —— 账号级的一处记录（**仅本人与平台可见**）。
 *
 * **为什么放在 `user.ts` 而不是报名契约里**：紧急联系人是**账号的属性**，
 * 它跨报名复用、被本人回读、被平台按用户查询（见 `0004b` 的 design.md D2）。
 * 报名记录里那份只是**快照**，不是它的家。
 *
 * **明文只出现在两个地方**：本人查自己的紧急联系人、平台按用户查。
 * 其余场合（列表、他人视角）一律不返回 —— 见 `EmergencyContact` 的使用说明。
 */
export const EmergencyContactSchema = z.object({
  /** 紧急联系人姓名 */
  name: z.string().min(1).max(30),
  /** 紧急联系人电话 */
  phone: z.string().min(6).max(20),
});
export type EmergencyContact = z.infer<typeof EmergencyContactSchema>;

/**
 * 设置 / 更新紧急联系人的请求体。
 *
 * 与 `EmergencyContactSchema` 同字段，但**单独一个名字** ——
 * 请求与响应分开命名，跨端调用方不会把「能写」误当成「能读别人的」。
 */
export const UpdateEmergencyContactSchema = EmergencyContactSchema;
export type UpdateEmergencyContact = z.infer<
  typeof UpdateEmergencyContactSchema
>;

export const C01_NON_CATEGORY_TAGS = [
  "AA制透明",
  "工作日下班后",
  "周末全天可约",
  "新手包容/友好",
] as const;
export type C01NonCategoryTag = (typeof C01_NON_CATEGORY_TAGS)[number];

/**
 * 偏好**细分标签**（UI 回显用）—— 13 个：9 个类目标签 + 4 个非类别标签。
 *
 * **为什么要有它（而不是只用类目）**：
 * 契约里的 `preferenceTags` 只有 8 个**类目**，而界面勾的是 13 个**细分标签**，
 * 且**一个类目对应多个细分标签**（`sports` → 羽毛球搭子 / 网球双打 / 夜跑小队 / 极限飞盘）。
 * 只存类目的话，界面回显只能「按类目反推」→ 用户点了 1 个，回显变成 4 个。
 * → 存**用户真正勾的那几个**，回显才是 1:1。
 *
 * **与类目的关系**：`preferenceTags`（类目）= 由细分标签**推导**出来的画像维度，
 * `preferenceSubTags`（细分标签）= 用户的选择本身。**前者可推导，后者不可** ——
 * 所以回显必须用后者。
 */
export type PreferenceSubTag = C01PreferenceTag | C01NonCategoryTag;

/** 这个取值是不是约定的细分标签。 */
export function isPreferenceSubTag(value: string): value is PreferenceSubTag {
  return (
    value in C01_PREFERENCE_TAG_MAP ||
    (C01_NON_CATEGORY_TAGS as readonly string[]).includes(value)
  );
}

/**
 * 细分标签 → **类目**（去重）。
 *
 * 「时间与准则」那 4 个非类别标签**不产出任何类目** ——
 * 它们描述的是时间偏好、费用方式与新手门槛，装进类目维度会污染画像语义。
 */
export function categoriesOfSubTags(
  subTags: readonly string[],
): PreferenceTag[] {
  const result: PreferenceTag[] = [];
  for (const label of subTags) {
    const categories =
      C01_PREFERENCE_TAG_MAP[label as keyof typeof C01_PREFERENCE_TAG_MAP];
    if (!categories) continue;
    for (const category of categories) {
      if (!result.includes(category)) result.push(category);
    }
  }
  return result;
}

/**
 * 偏好细分标签的**全部取值**（13 个）。
 *
 * ⚠️ **由两张表拼出来**（9 个类目标签 + 4 个非类别标签）——
 * 所以这里只能断言一次成元组（`Object.keys()` 的类型是 `string[]`）。
 * **判定仍然走 `isPreferenceSubTag`（唯一事实源）**，不重复写第三份清单。
 */
export const PREFERENCE_SUB_TAG_VALUES = [
  ...Object.keys(C01_PREFERENCE_TAG_MAP),
  ...C01_NON_CATEGORY_TAGS,
] as unknown as readonly [PreferenceSubTag, ...PreferenceSubTag[]];

/**
 * 细分标签的 zod 校验（非法值拒绝，不静默丢弃）。
 *
 * 用 `z.enum` 而不是 `z.string().refine(...)`：
 * 校验失败时 zod 会**列出全部可选值**，
 * 而 refine 的自定义文案只能写一句「不是约定的偏好细分标签」——
 * 调用方（尤其是 B 端改配置时）看不出到底是哪个值不合法。
 *
 * ⚠️ **枚举的取值来自上表**（由两张表拼出来），
 * **判定函数仍是 `isPreferenceSubTag`** —— 两边不会漂。
 */
export const PreferenceSubTagSchema = z.enum(PREFERENCE_SUB_TAG_VALUES);

/**
 * 更新「我的偏好标签与常住区域」的请求体。
 *
 * **字段都是可选的**：没提交的字段**保持原值**，不是清空。
 *
 * ⚠️ **「未提交」与「提交了空」要分得开**（服务端实现要按这个语义写）：
 * - `preferenceTags` 不传 → 不动偏好；
 * - `preferenceTags: []` → **清空偏好**（用户明确表达「都不要了」）。
 *
 * ⚠️ **`preferenceSubTags` 存在时，类目由它推导**（服务端以细分标签为准，
 * 同次提交的 `preferenceTags` 被忽略）—— 两份输入不许各说各话。
 * 只提交类目（老客户端）时，细分标签会被**清空**（否则两者会不一致）。
 *
 * 之所以要这个请求体，是为了让**已登录**的用户能改设置而不必重新走一遍授权登录 ——
 * `account-and-identity` 的规格里写着「用户后续可自行修改」。
 */
export const UpdatePreferencesRequestSchema = z.object({
  /** 偏好标签（活动类别）—— 提交空数组表示清空 */
  preferenceTags: z
    .array(z.enum(PreferenceTag))
    .max(PreferenceTag.length)
    .optional(),
  /**
   * 偏好**细分标签**（用户真正勾的那几个，13 个里的若干个）—— 回显用。
   *
   * 给了它就以它为准（类目由它推导）；不给才用 `preferenceTags`。
   */
  preferenceSubTags: z
    .array(PreferenceSubTagSchema)
    .max(
      Object.keys(C01_PREFERENCE_TAG_MAP).length + C01_NON_CATEGORY_TAGS.length,
    )
    .optional(),
  /** 常住城市（行政区划代码，GB/T 2260） */
  homeCityCode: z.string().length(6).optional(),
  /** 常住区域（行政区划代码，GB/T 2260） */
  homeDistrictCode: z.string().length(6).optional(),
});
export type UpdatePreferencesRequest = z.infer<
  typeof UpdatePreferencesRequestSchema
>;

/** 信用分变动记录。 */
export const CreditRecordSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  delta: z.number().int().min(-100).max(100),
  reason: z.string().max(200),
  createdAt: z.string(),
});
export type CreditRecord = z.infer<typeof CreditRecordSchema>;
