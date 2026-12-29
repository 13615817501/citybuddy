import { z } from "zod";

/**
 * 中国大陆手机号（严格版）。
 *
 * ⚠️ **这是「手机号」判定标准的唯一事实源** —— 登录手机号、团长联系方式都用它。
 * 同一件事的判定标准必须只有一处，否则会出现「前端校验过了、后端校验不过」
 * 这种以最难查的形式出现的不一致（`0006b` 的「手机号那组的 salt 与 info 一个字都不能改」
 * 是同一类教训）。
 *
 * ⚠️ **它与「紧急联系人电话」不是一回事** —— 那两个字段是**故意宽松**的
 * （`min(6).max(20)`，允许座机与境外号码），**不要**改成这一份。
 * 那是一个不同的产品决定。
 *
 * ⚠️ **它与合规规则层的「手机号形态」检测也不是一回事** ——
 * 后者要能命中「加我微信 abc123」这类**夹带**形态，所以刻意宽松。
 */
export const PhoneSchema = z
  .string()
  .regex(/^1[3-9]\d{9}$/, "手机号格式不正确");
export type Phone = z.infer<typeof PhoneSchema>;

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
  /// **未报名**该活动（查看团长联系方式等「仅报名者可见」的资源）—— 403
  ACTIVITY_NOT_ENROLLED: "ACTIVITY_NOT_ENROLLED",
  /// 活动尚未结束，不能评价 —— 422
  ACTIVITY_NOT_ENDED: "ACTIVITY_NOT_ENDED",
  /// 该活动不是草稿，不能再执行「发布上线」 —— 422
  ///
  /// 与 `ACTIVITY_ALREADY_STARTED` 分开的理由：那是「时间过了」，这是「状态不对」，
  /// 运营看到的处置动作不同（前者要改时间，后者是重复点击或页面过期）。
  ACTIVITY_NOT_DRAFT: "ACTIVITY_NOT_DRAFT",
  /// 发布官方活动时选的身份不是平台登记的官方身份 —— 422
  ///
  /// ⚠️ **不用 `ROLE_REQUIRED`**：那是「你这个账号没权限」（403，调用者本人的问题）；
  /// 这条是「你有权发布，但你填的发布身份不合法」（422，请求体的问题）。
  HOST_NOT_OFFICIAL: "HOST_NOT_OFFICIAL",
  ENROLLMENT_NOT_FOUND: "ENROLLMENT_NOT_FOUND",
  ENROLLMENT_DUPLICATED: "ENROLLMENT_DUPLICATED",
  ENROLLMENT_CLOSED: "ENROLLMENT_CLOSED",
  /// 报名**已取消** —— 重复取消是幂等的（不重复释放名额）—— 409
  ENROLLMENT_CANCELLED: "ENROLLMENT_CANCELLED",
  /// **活动已开始**（含恰好等于开始时刻）⇒ 不能取消报名 —— 422
  ///
  /// ⚠️ **与 `ENROLLMENT_CLOSED` 同族但方向相反**：
  /// 那是「报名截止了」，这是「报名开始了，取消的口子关了」——
  /// 判定用的是**同一个时刻**（活动的开始时刻），但拒绝的是**取消**不是**报名**。
  ENROLLMENT_CANCEL_CLOSED: "ENROLLMENT_CANCEL_CLOSED",
  /// 取消报名时状态发生了**说不清**的并发变化 —— 409（让用户重试，不谎报原因）
  ENROLLMENT_CANCEL_CONFLICT: "ENROLLMENT_CANCEL_CONFLICT",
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
