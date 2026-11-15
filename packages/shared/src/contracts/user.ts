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

/** 信用分变动记录。 */
export const CreditRecordSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  delta: z.number().int().min(-100).max(100),
  reason: z.string().max(200),
  createdAt: z.string(),
});
export type CreditRecord = z.infer<typeof CreditRecordSchema>;
