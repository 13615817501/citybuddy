import { z } from "zod";

/** 报名状态。 */
export const EnrollmentStatus = [
  "pending",
  "confirmed",
  "cancelled",
  "attended",
] as const;
export type EnrollmentStatus = (typeof EnrollmentStatus)[number];

/**
 * 入场暗号 —— 合规替代方案。
 * 平台不索取微信号，也不在站内聊天；线下靠暗号相认。
 */
export const SecretCodeSchema = z.object({
  /** 暗号本体，如「红色外套」 */
  phrase: z.string().min(1).max(30),
  /** 暗号类型：着装 / 物品 / 动作 */
  kind: z.enum(["outfit", "item", "action"]).default("outfit"),
});
export type SecretCode = z.infer<typeof SecretCodeSchema>;

/** 报名。 */
export const EnrollmentSchema = z.object({
  id: z.string().uuid(),
  activityId: z.string().uuid(),
  userId: z.string().uuid(),
  userNickname: z.string().min(1).max(50),
  status: z.enum(EnrollmentStatus),
  emergencyContactName: z.string().min(1).max(30),
  /** 加密存储，不回传明文 */
  emergencyContactPhone: z.string().min(1).max(20),
  /** 已勾选《线下活动安全免责协议》的时间 */
  agreementAcceptedAt: z.string(),
  secretCode: SecretCodeSchema.nullable().default(null),
  createdAt: z.string(),
});
export type Enrollment = z.infer<typeof EnrollmentSchema>;

/** 报名请求。 */
export const CreateEnrollmentSchema = z.object({
  emergencyContactName: z.string().min(1).max(30),
  emergencyContactPhone: z.string().min(6).max(20),
  /** 必须为 true —— 未勾选免责协议不得报名 */
  agreementAccepted: z.literal(true),
});
export type CreateEnrollment = z.infer<typeof CreateEnrollmentSchema>;

/** 报名人数与名额状态。 */
export const EnrollmentQuotaSchema = z.object({
  activityId: z.string().uuid(),
  capacity: z.number().int().min(2),
  enrolledCount: z.number().int().min(0),
  remaining: z.number().int(),
  /** 剩余为 0 时活动状态变为 full */
  isFull: z.boolean(),
});
export type EnrollmentQuota = z.infer<typeof EnrollmentQuotaSchema>;
