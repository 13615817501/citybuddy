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
 * 报名。 */
export const EnrollmentSchema = z.object({
  id: z.string().uuid(),
  activityId: z.string().uuid(),
  userId: z.string().uuid(),
  userNickname: z.string().min(1).max(50),
  status: z.enum(EnrollmentStatus),
  /**
   * 紧急联系人姓名 —— **仅本人视角返回**，他人视角为 `null`。
   *
   * 为什么可空：紧急联系人只对本人与平台可见（`0004b`）。
   * 报名记录是会被发起人与其他报名者看到的对象，所以姓名默认**不带**
   * （见 `enrollment.service.ts` 的 `toEnrollment`）。
   */
  emergencyContactName: z.string().min(1).max(30).nullable().default(null),
  /** 加密存储，不回传明文 —— 任何视角都只返回掩码 */
  emergencyContactPhone: z.string().min(1).max(20),
  /** 已勾选《线下活动安全免责协议》的时间 */
  agreementAcceptedAt: z.string(),
  createdAt: z.string(),
});
export type Enrollment = z.infer<typeof EnrollmentSchema>;

/** 报名请求。 */
export const CreateEnrollmentSchema = z.object({
  /**
   * 紧急联系人姓名 —— **可省略**。
   *
   * 省略时服务端复用账号上已保存的紧急联系人（主规格 E2「供后续报名复用」）。
   * 账号上也没存过时才拒绝，并指明缺失项。
   */
  emergencyContactName: z.string().min(1).max(30).optional(),
  /**
   * 紧急联系人电话 —— **可省略**，语义同 {@link CreateEnrollmentSchema.emergencyContactName}。
   *
   * ⚠️ **只给一个不成立**：姓名与电话要么都填、要么都不填。
   * 半个新的半个旧的拼在一起，比让用户重填一遍更危险。
   */
  emergencyContactPhone: z.string().min(6).max(20).optional(),
  /** 必须为 true —— 未勾选免责协议不得报名 */
  agreementAccepted: z.literal(true),
});
export type CreateEnrollment = z.infer<typeof CreateEnrollmentSchema>;

/** 报名人数与名额状态。 */
export const EnrollmentQuotaSchema = z.object({
  activityId: z.string().uuid(),
  /**
   * 读模型下限是 2 不是 3 —— 写侧的门槛（`MinActivityCapacity`）生效前入库的
   * 存量行仍要能解析；收紧读侧等于宣称「库里没有 capacity=2 的数据」。
   */
  capacity: z.number().int().min(2),
  enrolledCount: z.number().int().min(0),
  remaining: z.number().int(),
  /** 剩余为 0 时活动状态变为 full */
  isFull: z.boolean(),
});
export type EnrollmentQuota = z.infer<typeof EnrollmentQuotaSchema>;

/**
 * 报名人名单项 —— 活动详情页的「已报名搭子头像」。
 *
 * ⚠️ **刻意不含**紧急联系人姓名 / 电话：
 * - 紧急联系人只对本人与平台可见（PRD 硬约束）。
 *
 * 这不是「记得别带出去」，而是**结构上就装不下** ——
 * 名单接口是给多方看的对象，联系方式不该挂在它上面。
 */
export const ActivityParticipantSchema = z.object({
  userId: z.string().uuid(),
  userNickname: z.string().min(1).max(50),
  /** 头像 —— 没有上传过就是 null */
  userAvatarUrl: z.string().url().nullable().default(null),
  /** 该报名人的有效信用分（0-100） */
  creditScore: z.number().min(0).max(100).default(60),
  /** 该报名人的偏好细分标签 —— 界面上显示成「信用94 · 新手友好」那一类 */
  preferenceSubTags: z.array(z.string()).default([]),
  status: z.enum(EnrollmentStatus),
  /** 报名时间（ISO8601） */
  createdAt: z.string(),
});
export type ActivityParticipant = z.infer<typeof ActivityParticipantSchema>;

/**
 * 团长联系方式（读取结果）。
 *
 * ⚠️ **它是一个独立端点的返回，不是活动详情的一部分** ——
 * `GET /activities/{id}` 对**所有登录用户**开放，
 * 把手机号放进详情就等于发给未报名者。
 * 只有**该活动的未取消报名者**能取到它。
 *
 * ⚠️ **`phone` 为 `null` 有两种含义**：团长没填，或密文解不开
 * （密钥轮换后旧密文解不开）。两种都按「尚未提供」处理 ——
 * 页面说明当前无法通过平台联系团长，**不编造、也不报错**。
 */
export const HostContactSchema = z.object({
  /** 团长填写的手机号；未提供或无法解密时为 `null` */
  phone: z.string().min(1).max(20).nullable().default(null),
});
export type HostContact = z.infer<typeof HostContactSchema>;
