import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";

/** 评价行 —— 带参加者昵称、评价人昵称与活动标题。 */
export type ReviewRow = Prisma.ReviewGetPayload<{
  include: {
    reviewee: { select: { nickname: true } };
    reviewer: { select: { nickname: true } };
    activity: { select: { title: true } };
  };
}>;

/**
 * 评价汇总 —— 均分 / 条数 / 到场 / 未到场。
 *
 * **「条数」只数有星评分的记录** —— 「未到场」标记不是一条评价，
 * 它只进履约率（design.md D2）。
 */
export interface RatingStats {
  /** 评价均分（保留一位小数）；无评价时为 null */
  average: number | null;
  /** 评价条数 */
  count: number;
  /** 已确认到场次数 */
  attendedCount: number;
  /** 明确未到场次数 */
  absentCount: number;
}

/** 空的汇总 —— 「暂无评价」不是一个特殊值，它就是「什么都没有」。 */
export function emptyRatingStats(): RatingStats {
  return { average: null, count: 0, attendedCount: 0, absentCount: 0 };
}

/**
 * 评价的存储。
 *
 * ⚠️ **写入走 `upsert`（唯一键兜底），不「先查后写」**：
 * `@@unique([activityId, revieweeId])` 保证「一条活动一个人只有一条有效评价」，
 * 并发提交时数据库只留一条 —— 主规格 F1「重复评价以最新一次覆盖」由此成立。
 */
@Injectable()
export class ActivityFeedbackRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsertReview(
    activityId: string,
    revieweeId: string,
    reviewerId: string,
    data: {
      rating: number | null;
      comment: string | null;
      attended: boolean;
    },
  ): Promise<ReviewRow> {
    return this.prisma.review.upsert({
      where: { activityId_revieweeId: { activityId, revieweeId } },
      create: { activityId, revieweeId, reviewerId, ...data },
      // 覆盖时也更新评价人 —— 活动换团长不存在，但记录是谁写的要准确
      update: { reviewerId, ...data },
      include: {
        reviewee: { select: { nickname: true } },
        reviewer: { select: { nickname: true } },
        activity: { select: { title: true } },
      },
    });
  }

  /** 我收到的评价（本人视角）—— 倒序，最近的在前。 */
  async listByReviewee(userId: string): Promise<ReviewRow[]> {
    return this.prisma.review.findMany({
      where: { revieweeId: userId },
      include: {
        reviewee: { select: { nickname: true } },
        reviewer: { select: { nickname: true } },
        activity: { select: { title: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /** 某个活动里我（团长）给出的评价。 */
  async listByReviewerAndActivity(
    reviewerId: string,
    activityId: string,
  ): Promise<ReviewRow[]> {
    return this.prisma.review.findMany({
      where: { reviewerId, activityId },
      include: {
        reviewee: { select: { nickname: true } },
        reviewer: { select: { nickname: true } },
        activity: { select: { title: true } },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  /** 单个用户的评价汇总 —— 信用分计算的唯一输入。 */
  async statsOf(userId: string): Promise<RatingStats> {
    const [rating, attendedCount, absentCount] = await Promise.all([
      this.prisma.review.aggregate({
        where: { revieweeId: userId, rating: { not: null } },
        _avg: { rating: true },
        _count: { _all: true },
      }),
      this.prisma.review.count({
        where: { revieweeId: userId, attended: true },
      }),
      this.prisma.review.count({
        where: { revieweeId: userId, attended: false },
      }),
    ]);
    return toRatingStats(
      rating._avg.rating,
      rating._count._all,
      attendedCount,
      absentCount,
    );
  }

  /**
   * 一批用户的评价汇总 —— 活动列表用。
   *
   * **一次查完，不按用户循环查**（列表里 N 个团长就是 N+1 次查询）。
   */
  async statsOfMany(userIds: string[]): Promise<Map<string, RatingStats>> {
    const result = new Map<string, RatingStats>();
    for (const id of userIds) {
      result.set(id, emptyRatingStats());
    }
    if (userIds.length === 0) {
      return result;
    }

    const [ratingRows, attendedRows, absentRows] = await Promise.all([
      this.prisma.review.groupBy({
        by: ["revieweeId"],
        where: { revieweeId: { in: userIds }, rating: { not: null } },
        _avg: { rating: true },
        _count: { _all: true },
      }),
      this.prisma.review.groupBy({
        by: ["revieweeId"],
        where: { revieweeId: { in: userIds }, attended: true },
        _count: { _all: true },
      }),
      this.prisma.review.groupBy({
        by: ["revieweeId"],
        where: { revieweeId: { in: userIds }, attended: false },
        _count: { _all: true },
      }),
    ]);

    for (const row of ratingRows) {
      const current = result.get(row.revieweeId) ?? emptyRatingStats();
      result.set(row.revieweeId, {
        ...current,
        average: toAverage(row._avg.rating),
        count: row._count._all,
      });
    }
    for (const row of attendedRows) {
      const current = result.get(row.revieweeId) ?? emptyRatingStats();
      result.set(row.revieweeId, {
        ...current,
        attendedCount: row._count._all,
      });
    }
    for (const row of absentRows) {
      const current = result.get(row.revieweeId) ?? emptyRatingStats();
      result.set(row.revieweeId, { ...current, absentCount: row._count._all });
    }
    return result;
  }

  /**
   * 待评价的活动 —— 资格判定需要的字段。
   *
   * ⚠️ **只取 `endsAt`（结束时刻），不取派生状态**：
   * 「进行中 / 已结束」不落库（库里永远是 `OPEN/FULL`），
   * 评价窗口按 `endsAt` 判定，与 `deriveActivityStatus()` 同一套口径。
   */
  async findActivityForReview(
    activityId: string,
  ): Promise<{ hostId: string; status: string; endsAt: Date } | null> {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { hostId: true, status: true, endsAt: true },
    });
    return activity;
  }

  /**
   * 目标用户的报名记录 —— 评价资格用。
   *
   * ⚠️ **已取消报名（CANCELLED）不算「已报名」**：
   * 取消报名的人没到场，给他打分既不成立，
   * 也会把「报名过」误算成「参加过」。
   */
  async findEnrollment(
    activityId: string,
    userId: string,
  ): Promise<{ status: string } | null> {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { activityId_userId: { activityId, userId } },
      select: { status: true },
    });
    return enrollment;
  }
}

/** 均分保留一位小数；没有评分时是 `null`（「暂无评价」不是 0）。 */
export function toAverage(value: number | null): number | null {
  return value === null ? null : Math.round(value * 10) / 10;
}

function toRatingStats(
  average: number | null,
  count: number,
  attendedCount: number,
  absentCount: number,
): RatingStats {
  return {
    average: toAverage(average),
    count,
    attendedCount,
    absentCount,
  };
}
