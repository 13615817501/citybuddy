/**
 * 评价提交（团长对参加者）。
 *
 * 后端已有完整的评价逻辑（权限校验、重复覆盖、信用分回流），
 * 前端只提供 UI 与交互。
 */
import { paths } from "@citybuddy/api-client";
import type { ReviewDto } from "@citybuddy/api-client";
import { request } from "./client";

export interface SubmitReviewPayload {
  /** 评分 1–5 星；确认到场时必填 */
  rating?: number | null;
  /** 短评，可选（≤200 字） */
  comment?: string | null;
  /** 是否到场，默认 true；为 false 表示「标记未到场」 */
  attended?: boolean;
}

export const reviewApi = {
  /**
   * 提交评价 —— 重复提交以最新一次覆盖。
   */
  submit(activityId: string, revieweeId: string, payload: SubmitReviewPayload) {
    return request<ReviewDto>(paths.submitReview(activityId, revieweeId), {
      method: "PUT",
      data: payload,
    });
  },

  /**
   * 查看某活动团长已给出的评价列表。
   */
  listByActivity(activityId: string) {
    return request<ReviewDto[]>(paths.reviewsByActivity(activityId), {
      method: "GET",
    });
  },
};
