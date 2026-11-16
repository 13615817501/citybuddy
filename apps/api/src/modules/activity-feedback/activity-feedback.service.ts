import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { Review } from "@citybuddy/shared";
import {
  ActivityFeedbackRepository,
  type ReviewRow,
} from "./activity-feedback.repository";
import { CreditService } from "./credit.service";
import type { SubmitReviewDto } from "./dto/review.dto";

/** 评价行 → 响应体。 */
export function toReview(row: ReviewRow): Review {
  return {
    id: row.id,
    activityId: row.activityId,
    activityTitle: row.activity.title,
    reviewerNickname: row.reviewer.nickname,
    revieweeId: row.revieweeId,
    revieweeNickname: row.reviewee.nickname,
    rating: row.rating,
    comment: row.comment,
    attended: row.attended,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * 评价采集 —— 团长在活动结束后对参加者评价。
 *
 * ⚠️ **资格判定只认四件事**（design.md D5）：
 * 是不是团长、活动结束了没、活动能不能评价、目标报名了没。
 * 其余一律不拦（不拦「评价过几次」「短评写了什么」）。
 */
@Injectable()
export class ActivityFeedbackService {
  constructor(
    private readonly repository: ActivityFeedbackRepository,
    private readonly credit: CreditService,
  ) {}

  /**
   * 提交 / 覆盖一条评价。
   *
   * **重复评价以最新一次覆盖**（主规格 F1）—— 由数据库唯一约束兜底，
   * 并发提交也只留一条。
   */
  async submit(
    activityId: string,
    reviewerId: string,
    revieweeId: string,
    dto: SubmitReviewDto,
  ): Promise<Review> {
    // 0. 「到场」与「评分」的互斥规则 —— 写在这里，而不是散在调用点
    const attended = dto.attended ?? true;
    const rating = dto.rating ?? null;
    if (attended && rating === null) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: "确认到场时必须给出 1–5 星评分",
        details: { field: "rating" },
      });
    }
    if (!attended && rating !== null) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: "标记未到场时不能给评分",
        details: { field: "rating" },
      });
    }

    // 1. 活动：存在、是不是团长的、能不能评价、结束了没
    const activity = await this.repository.findActivityForReview(activityId);
    if (!activity) {
      throw new NotFoundException({
        code: "ACTIVITY_NOT_FOUND",
        message: "活动不存在",
      });
    }
    if (activity.hostId !== reviewerId) {
      // 「不是这个活动的发起人」—— 资源归属问题，用专属错误码（与取消活动同一套口径）
      throw new ForbiddenException({
        code: "ACTIVITY_NOT_HOST",
        message: "只有团长可以评价参加者",
      });
    }
    if (activity.status === "CANCELLED") {
      throw new ConflictException({
        code: "ACTIVITY_CANCELLED",
        message: "活动已取消",
      });
    }
    if (activity.status === "OFFLINE") {
      throw new ConflictException({
        code: "ACTIVITY_OFFLINE",
        message: "活动已被强制下架",
      });
    }
    // ⚠️ **按结束时刻判定，恰好相等也算已结束** ——
    // 与 `deriveActivityStatus()` 的 completed 判定完全一致。
    if (Date.now() < activity.endsAt.getTime()) {
      throw new UnprocessableEntityException({
        code: "ACTIVITY_NOT_ENDED",
        message: "活动结束后才能评价",
      });
    }

    // 2. 目标必须已报名（**已取消报名的人不算**）
    const enrollment = await this.repository.findEnrollment(
      activityId,
      revieweeId,
    );
    if (!enrollment || enrollment.status === "CANCELLED") {
      throw new UnprocessableEntityException({
        code: "REVIEW_TARGET_NOT_ENROLLED",
        message: "无法评价未报名用户",
      });
    }

    // 3. 落库（一条活动一人一条，重复提交覆盖）
    const row = await this.repository.upsertReview(
      activityId,
      revieweeId,
      reviewerId,
      { rating, comment: dto.comment ?? null, attended },
    );

    // 4. **同步触发一次信用分重算** —— 不引队列（仓库里也没有队列基建）
    await this.credit.recompute(revieweeId);

    return toReview(row);
  }

  /** 某个活动里我（团长）给出的评价 —— 让我知道自己还差谁没评。 */
  async listGivenByHost(
    activityId: string,
    reviewerId: string,
  ): Promise<Review[]> {
    const activity = await this.repository.findActivityForReview(activityId);
    if (!activity) {
      throw new NotFoundException({
        code: "ACTIVITY_NOT_FOUND",
        message: "活动不存在",
      });
    }
    if (activity.hostId !== reviewerId) {
      throw new ForbiddenException({
        code: "ACTIVITY_NOT_HOST",
        message: "只有团长可以查看自己给出的评价",
      });
    }
    const rows = await this.repository.listByReviewerAndActivity(
      reviewerId,
      activityId,
    );
    return rows.map(toReview);
  }

  /** 我收到的评价（本人视角）—— 含短评。 */
  async listReceivedByUser(userId: string): Promise<Review[]> {
    const rows = await this.repository.listByReviewee(userId);
    return rows.map(toReview);
  }
}
