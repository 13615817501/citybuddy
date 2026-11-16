import { Injectable, NotFoundException } from "@nestjs/common";
import { divisionByCode } from "../../common/geo/districts";
import { PrismaService } from "../../prisma/prisma.service";
import { ActivityFeedbackRepository } from "../activity-feedback/activity-feedback.repository";
import { ActivityFeedbackService } from "../activity-feedback/activity-feedback.service";
import { CreditService } from "../activity-feedback/credit.service";

/**
 * 个人中心与他人档案。
 *
 * ⚠️ **「有效信用分」与「评价汇总」的口径都来自 `CreditService` /
 * `ActivityFeedbackRepository`** —— 这里不重新实现一遍，
 * 免得两处算法漂移（排序用一套、页面用另一套，最难查）。
 */
@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: ActivityFeedbackRepository,
    private readonly feedback: ActivityFeedbackService,
    private readonly credit: CreditService,
  ) {}

  /** 我的资料 + 信用与评价概况（本人视角）。 */
  async me(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException({
        code: "USER_NOT_FOUND",
        message: "用户不存在",
      });
    }
    const [stats, creditScore] = await Promise.all([
      this.repository.statsOf(userId),
      this.credit.effectiveScore(userId),
    ]);

    return {
      id: user.id,
      nickname: user.nickname,
      avatarUrl: user.avatarUrl,
      creditScore,
      ratingAverage: stats.average,
      ratingCount: stats.count,
      fulfillmentRate: fulfillmentRateOf(stats),
      attendedCount: stats.attendedCount,
      absentCount: stats.absentCount,
      city: user.city,
      district: user.homeDistrictCode
        ? (divisionByCode(user.homeDistrictCode)?.name ?? null)
        : null,
      cityCode: user.homeCityCode,
      districtCode: user.homeDistrictCode,
      preferenceTags: user.preferenceTags,
    };
  }

  /**
   * 他人档案 —— **只给公开字段**。
   *
   * 手机号、紧急联系人、偏好标签一概不给：联系方式类字段是
   * 「本人与平台可见」的（0004b），出现在他人视角就是越权。
   */
  async profile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, nickname: true, avatarUrl: true },
    });
    if (!user) {
      throw new NotFoundException({
        code: "USER_NOT_FOUND",
        message: "用户不存在",
      });
    }
    const [stats, creditScore] = await Promise.all([
      this.repository.statsOf(userId),
      this.credit.effectiveScore(userId),
    ]);
    return {
      id: user.id,
      nickname: user.nickname,
      avatarUrl: user.avatarUrl,
      creditScore,
      ratingAverage: stats.average,
      ratingCount: stats.count,
    };
  }

  /** 我收到的评价（含短评）。 */
  async myRatings(userId: string) {
    return this.feedback.listReceivedByUser(userId);
  }

  /** 我的信用分变动历史（倒序）。 */
  async myCreditRecords(userId: string) {
    return this.credit.recordsOf(userId);
  }
}

/** 履约率 = 到场 / (到场 + 明确未到场)；没有明确结论时为 1。 */
function fulfillmentRateOf(stats: {
  attendedCount: number;
  absentCount: number;
}): number {
  const decided = stats.attendedCount + stats.absentCount;
  return decided > 0 ? stats.attendedCount / decided : 1;
}
