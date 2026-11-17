import { z } from "zod";

/** 统一分页请求参数。 */
export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

/** 统一分页响应元信息。 */
export const PaginationMetaSchema = z.object({
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0).optional(),
});
export type PaginationMeta = z.infer<typeof PaginationMetaSchema>;

/** 统一错误响应体。 */
export const ErrorResponseSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

/** 业务错误码（跨端共享，前端按码决定文案）。 */
export const ErrorCode = {
  ACTIVITY_NOT_FOUND: "ACTIVITY_NOT_FOUND",
  ACTIVITY_FULL: "ACTIVITY_FULL",
  ACTIVITY_CANCELLED: "ACTIVITY_CANCELLED",
  ACTIVITY_OFFLINE: "ACTIVITY_OFFLINE",
  ACTIVITY_ALREADY_STARTED: "ACTIVITY_ALREADY_STARTED",
  /// 不是该活动的发起人（资源归属问题，与「角色不匹配」是两回事）—— 403
  ACTIVITY_NOT_HOST: "ACTIVITY_NOT_HOST",
  /// 活动尚未结束，不能评价 —— 422
  ACTIVITY_NOT_ENDED: "ACTIVITY_NOT_ENDED",
  ENROLLMENT_NOT_FOUND: "ENROLLMENT_NOT_FOUND",
  ENROLLMENT_DUPLICATED: "ENROLLMENT_DUPLICATED",
  ENROLLMENT_CLOSED: "ENROLLMENT_CLOSED",
  AGREEMENT_REQUIRED: "AGREEMENT_REQUIRED",
  /// 缺紧急联系人姓名或电话 —— 与 `AGREEMENT_REQUIRED` 同族（报名的两道硬门槛）—— 422
  EMERGENCY_CONTACT_REQUIRED: "EMERGENCY_CONTACT_REQUIRED",
  /// 评价目标未报名该活动（含**已取消报名**的人）—— 422
  REVIEW_TARGET_NOT_ENROLLED: "REVIEW_TARGET_NOT_ENROLLED",
  /// 评价记录不存在 —— 404
  REVIEW_NOT_FOUND: "REVIEW_NOT_FOUND",
  MODERATION_REJECTED: "MODERATION_REJECTED",
  USER_BANNED: "USER_BANNED",
  USER_NOT_FOUND: "USER_NOT_FOUND",
  REPORT_NOT_FOUND: "REPORT_NOT_FOUND",
  ROLE_REQUIRED: "ROLE_REQUIRED",
  UNAUTHORIZED: "UNAUTHORIZED",
  INVALID_SMS_CODE: "INVALID_SMS_CODE",
  /// 微信授权凭证无效 / 已过期 / 已被用过 —— 统一 401，不区分「用户是否存在」
  WECHAT_AUTH_FAILED: "WECHAT_AUTH_FAILED",
  /// 微信授权服务不可用（上游错误或超时）—— 503
  WECHAT_SERVICE_UNAVAILABLE: "WECHAT_SERVICE_UNAVAILABLE",
  /// 手机号已归属其他账号 —— 422
  PHONE_IN_USE: "PHONE_IN_USE",
  /// 偏好标签不在平台约定的集合内 —— 422
  ///
  /// **拒绝而不是静默丢弃**：用户明确勾选的东西被丢掉会让人以为选上了
  /// （对比意图提取 —— 那里的输入是 AI 猜的，才适合丢弃 + 告警）。
  PREFERENCE_TAG_INVALID: "PREFERENCE_TAG_INVALID",
  /// 偏好**细分标签**不在约定的 13 个之内 —— 422
  PREFERENCE_SUB_TAG_INVALID: "PREFERENCE_SUB_TAG_INVALID",
  /// 本人尚未填写紧急联系人 —— 404
  EMERGENCY_CONTACT_NOT_FOUND: "EMERGENCY_CONTACT_NOT_FOUND",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  /// 对象存储（封面图直传）不可用 —— 503
  STORAGE_SERVICE_UNAVAILABLE: "STORAGE_SERVICE_UNAVAILABLE",
  AI_UNAVAILABLE: "AI_UNAVAILABLE",
  INTERNAL_ERROR: "INTERNAL_ERROR",
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
