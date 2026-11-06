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
});
export type User = z.infer<typeof UserSchema>;

/** 信用分变动记录。 */
export const CreditRecordSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  delta: z.number().int().min(-100).max(100),
  reason: z.string().max(200),
  createdAt: z.string(),
});
export type CreditRecord = z.infer<typeof CreditRecordSchema>;
