import { z } from "zod";

/**
 * 评价 —— 团长对参加者的评价（`activity-feedback` 能力域）。
 *
 * **一条活动对一名参加者只有一条有效记录**：重复提交以最新一次覆盖
 * （主规格 F1「重复评价」场景）。所以这里没有「版本」的概念 ——
 * 「最新」就是唯一的那条。
 *
 * **短评的可见范围**：只有「给出的人」（团长看自己给出的）与
 * 「收到的人」（本人看自己收到的）两端可见；活动详情只展示均分与条数，
 * **不展示短评**（公开短评与短评风控归 `0007`）。
 */
export const ReviewSchema = z.object({
  id: z.string().uuid(),
  activityId: z.string().uuid(),
  /** 活动标题 —— 「我收到的评价」列表要能看出是哪个局 */
  activityTitle: z.string().min(1).max(60),
  /** 评价人（团长）的昵称 */
  reviewerNickname: z.string().min(1).max(50),
  /** 被评价人（参加者）的 id 与昵称 */
  revieweeId: z.string().uuid(),
  revieweeNickname: z.string().min(1).max(50),
  /**
   * 评分 1–5 星。
   *
   * **可空**：标记「未到场」时没有评分（主规格「团长可标记参加者未到场」）。
   * 空值**不计入评价条数**，但计入履约率。
   */
  rating: z.number().int().min(1).max(5).nullable().default(null),
  /** 短评，可选 */
  comment: z.string().max(200).nullable().default(null),
  /** 是否到场 —— 履约率的唯一输入源 */
  attended: z.boolean().default(true),
  createdAt: z.string(),
});
export type Review = z.infer<typeof ReviewSchema>;

/**
 * 评价汇总 —— 均分与条数。
 *
 * ⚠️ **`average` 为 `null` 表示「暂无评价」**，不是 `0`：
 * `0` 是一个真实存在的评分均值（全是 1 星），前端据此显示
 * 「暂无评价」而不是「0 分」。
 */
export const RatingSummarySchema = z.object({
  /** 评价均分（保留一位小数）；无评价时为 null */
  average: z.number().min(0).max(5).nullable().default(null),
  /** 评价条数（不含「未到场」标记） */
  count: z.number().int().min(0).default(0),
});
export type RatingSummary = z.infer<typeof RatingSummarySchema>;

/**
 * 个人中心的信用与评价概况。
 *
 * **`creditScore` 是「有效信用分」** —— 人工纠偏在有效期内时是调整值，
 * 否则是自动算分（口径见 `CreditService.effectiveScore()`）。
 */
export const UserCreditProfileSchema = z.object({
  /** 有效信用分，0–100 */
  creditScore: z.number().min(0).max(100),
  /** 评价均分（保留一位小数）；无评价时为 null */
  ratingAverage: z.number().min(0).max(5).nullable().default(null),
  /** 评价条数 */
  ratingCount: z.number().int().min(0).default(0),
  /** 履约率 0–1（无结论时为 1 —— 没有证据就不惩罚） */
  fulfillmentRate: z.number().min(0).max(1).default(1),
  /** 已确认到场次数 */
  attendedCount: z.number().int().min(0).default(0),
  /** 明确未到场次数 */
  absentCount: z.number().int().min(0).default(0),
});
export type UserCreditProfile = z.infer<typeof UserCreditProfileSchema>;

/**
 * 提交评价的请求体。
 *
 * **「到场」与「未到场」是同一个动作的两面**（design.md D1/D2）：
 * - `attended: true`（默认）→ **必须给星**（1–5），这是一次「评价」；
 * - `attended: false` → **不能给星**，这是一次「标记未到场」。
 *
 * 两条规则用 `superRefine` 写死在契约里，而不是散在各个调用点 ——
 * 「到场却没打分」与「没到场却打了分」在契约层就是非法的。
 * 第二条同样重要：一条「没到场但给了 3 星」的记录会让
 * 「有评价」与「已到场」两套计数对不上（评了分却不算到场）。
 */
export const SubmitReviewSchema = z
  .object({
    /** 评分 1–5 星；`attended` 为 true 时必填 */
    rating: z.number().int().min(1).max(5).nullable().default(null),
    /** 短评，可选 */
    comment: z.string().max(200).nullable().default(null),
    /** 是否到场，默认 true */
    attended: z.boolean().default(true),
  })
  .superRefine((value, ctx) => {
    if (value.attended && value.rating === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rating"],
        message: "确认到场时必须给出 1–5 星评分",
      });
    }
    if (!value.attended && value.rating !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rating"],
        message: "标记未到场时不能给评分",
      });
    }
  });
export type SubmitReview = z.infer<typeof SubmitReviewSchema>;
