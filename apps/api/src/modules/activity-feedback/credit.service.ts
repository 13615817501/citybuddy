import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";

/** 基准分 —— 没有任何评价信号时的分（主规格「零评价时使用基准分 60」）。 */
export const CREDIT_BASE_SCORE = 60;

/** 评价项的系数：均分每偏离 3 分一星，在满信心时贡献 ±20 分。 */
export const RATING_WEIGHT = 10;

/** 履约项的系数：全部未到场 = −25 分（爽约比「评价一般」更伤信用）。 */
export const FULFILLMENT_WEIGHT = 25;

/** 报名项的上限：每场到场 +1，最多 +10（刷场次灌不了多少分）。 */
export const JOIN_CAP = 10;

/** 样本量置信度的上限：评价条数超过 10 条不再加置信度。 */
export const CONFIDENCE_CAP = 10;

/** 人工纠偏的默认有效期（天）。 */
export const DEFAULT_CREDIT_ADJUSTMENT_DAYS = 30;

/** 信用分的输入 —— 评价记录是唯一来源。 */
export interface CreditStats {
  /** 评价均分（1–5，保留一位小数）；无评分时为 null */
  ratingAverage: number | null;
  /** 评价条数 */
  ratingCount: number;
  /** 已确认到场次数 */
  attendedCount: number;
  /** 明确未到场次数 */
  absentCount: number;
}

/**
 * **信用分公式**（design.md D3）—— 纯函数，便于逐行单测。
 *
 * ```
 * BASE        = 60
 * confidence  = min(评价条数, 10) / 10
 * ratingAdj   = (评价均分 - 3) * 10 * confidence      # -20 .. +20
 * fulfillAdj  = (履约率 - 1) * 25                     # -25 .. 0
 * activityAdj = min(到场次数, 10)                     # 0 .. +10
 * creditScore = clamp(0, 100, BASE + ratingAdj + fulfillAdj + activityAdj)
 * ```
 *
 * 三条不能改的口径：
 * 1. **零评价零未到场 → 恒 60**（基准分）—— 规格明写，不依赖缺失数据。
 * 2. **「报名数」是已确认到场的次数**，不是报名记录条数 ——
 *    写成报名条数会让「报名 10 次却从不参加」的人分数反而高，与主规格矛盾。
 * 3. **未到场的报名不进履约率分母** —— 没有明确结论就不惩罚，也不奖励。
 */
export function computeCreditScore(stats: CreditStats): number {
  const { ratingAverage, ratingCount, attendedCount, absentCount } = stats;

  // 特例：既无评分也无未到场标记 → 基准分
  if (ratingCount === 0 && absentCount === 0) {
    return CREDIT_BASE_SCORE;
  }

  // 履约率：到场 / (到场 + 明确未到场)；没有任何结论时视为 1（不惩罚）
  const decided = attendedCount + absentCount;
  const fulfillment = decided > 0 ? attendedCount / decided : 1;

  // 置信度：评价样本越多，均分越可信（一条 5 星不等于十条 5 星）
  const confidence = Math.min(ratingCount, CONFIDENCE_CAP) / CONFIDENCE_CAP;

  const ratingAdj =
    ratingAverage === null
      ? 0
      : (ratingAverage - 3) * RATING_WEIGHT * confidence;
  const fulfillmentAdj = (fulfillment - 1) * FULFILLMENT_WEIGHT;
  const activityAdj = Math.min(attendedCount, JOIN_CAP);

  const raw = CREDIT_BASE_SCORE + ratingAdj + fulfillmentAdj + activityAdj;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

/**
 * 信用分的计算与有效值判定。
 *
 * ⚠️ **「有效信用分」的口径只有这一处实现** —— 排序、活动详情、个人中心、
 * 运营后台都调这里，不许在调用点各写一遍「取调整再判过期」。
 */
@Injectable()
export class CreditService {
  constructor(private readonly prisma: PrismaService) {}

  /** 评价汇总 —— 信用分的输入。 */
  async statsOf(userId: string): Promise<CreditStats> {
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
    const average = rating._avg.rating;
    return {
      ratingAverage: average === null ? null : Math.round(average * 10) / 10,
      ratingCount: rating._count._all,
      attendedCount,
      absentCount,
    };
  }

  /** 自动算分（不落库）—— 用来预览与单测。 */
  async computeAutoScore(userId: string): Promise<number> {
    return computeCreditScore(await this.statsOf(userId));
  }

  /**
   * 重算信用分、落库、留痕。
   *
   * **自动分写在 `users.credit_score`** —— 那是检索排序读的那一列
   * （`retrieval.service.ts` 的 `loadCorpus()`）。
   * 人工纠偏不写这一列（见 `CreditAdjustService`），
   * 这样「过期后回归自动计算」才可能实现。
   */
  async recompute(
    userId: string,
    reason = "评价变化触发的自动重算",
  ): Promise<{ before: number; after: number }> {
    const stats = await this.statsOf(userId);
    const next = computeCreditScore(stats);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { creditScore: true },
    });
    const before = user?.creditScore ?? CREDIT_BASE_SCORE;
    if (before === next) {
      // 没变就不写记录 —— 变动历史记的是**变动**，不是每次重算
      return { before, after: next };
    }

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { creditScore: next },
      }),
      this.prisma.creditRecord.create({
        data: {
          userId,
          delta: next - before,
          scoreBefore: before,
          scoreAfter: next,
          source: "AUTO",
          reason,
        },
      }),
    ]);
    return { before, after: next };
  }

  /**
   * 有效信用分 = **有效期内的人工调整** ?? 自动算分。
   *
   * 过期靠**读取时**判定，不需要定时任务（与「状态不落库、读取时算」的
   * 既有思路一致）。
   */
  async effectiveScore(userId: string): Promise<number> {
    const map = await this.effectiveScores([userId]);
    return map.get(userId) ?? CREDIT_BASE_SCORE;
  }

  /**
   * 一批用户的有效信用分 —— 排序与列表用（一次查完，不按用户循环查）。
   */
  async effectiveScores(userIds: string[]): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (userIds.length === 0) {
      return result;
    }
    const unique = [...new Set(userIds)];

    const [users, adjustments] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: unique } },
        select: { id: true, creditScore: true },
      }),
      this.prisma.creditAdjustment.findMany({
        where: {
          userId: { in: unique },
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: {
          userId: true,
          score: true,
          expiresAt: true,
          revokedAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    for (const user of users) {
      result.set(user.id, user.creditScore);
    }
    // 同一个人可能有多条有效调整 —— **后创建的覆盖先创建的**
    //
    // ⚠️ **查询是「新的在前」（createdAt desc），所以这里只认第一条**。
    // ⚠️ 之前是无条件 `set` —— 迭代到**最旧**的那条时会把新值覆盖掉，
    // 结果「最新一次纠偏」**不生效**（列表里看到的还是最早那次调整的分，
    // 运营改完信用分看到数字没动，误以为接口坏了）。
    const latest = new Map<string, number>();
    for (const adjustment of adjustments) {
      // ⚠️ **过期与撤销在代码里再判一次**（数据库已经过滤过了）：
      // 「过期即失效」这条规则要写在**看得见的地方**，
      // 而不是只活在一条 SQL 的 where 里 —— 只写在 SQL 里的话，
      // 单测只能去 mock 那条 SQL，测的就不是生产里真正在跑的逻辑了。
      if (adjustment.revokedAt) continue;
      if (adjustment.expiresAt.getTime() <= Date.now()) continue;
      if (latest.has(adjustment.userId)) continue;
      latest.set(adjustment.userId, adjustment.score);
    }
    for (const [userId, score] of latest) {
      result.set(userId, score);
    }
    return result;
  }

  /**
   * 运营人工纠偏 —— **按绝对值调整，带有效期**。
   *
   * ⚠️ **不写 `users.credit_score`**：那一列是「自动算分」的位置，
   * 人工纠偏写进去就把自动分覆盖了，「过期后回归自动计算」从此不可能。
   * 人工调整落 `credit_adjustments`（带 `expiresAt`），
   * 有效信用分在**读取时**判定 —— 过期不需要定时任务。
   */
  async adjust(
    userId: string,
    operatorId: string,
    score: number,
    reason: string,
    expiresInDays = DEFAULT_CREDIT_ADJUSTMENT_DAYS,
  ): Promise<{
    creditScore: number;
    reason: string;
    userId: string;
    expiresAt: string;
  }> {
    const target = Math.max(0, Math.min(100, Math.round(score)));
    const before = await this.effectiveScore(userId);
    const expiresAt = new Date(
      Date.now() + expiresInDays * 24 * 60 * 60 * 1000,
    );

    await this.prisma.$transaction([
      this.prisma.creditAdjustment.create({
        data: {
          userId,
          score: target,
          reason,
          operatorId,
          expiresAt,
        },
      }),
      this.prisma.creditRecord.create({
        data: {
          userId,
          delta: target - before,
          scoreBefore: before,
          scoreAfter: target,
          source: "MANUAL",
          reason,
          expiresAt,
          operatorId,
        },
      }),
    ]);

    return {
      creditScore: target,
      reason,
      userId,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /** 信用分变动历史（倒序）—— 本人可见。 */
  async recordsOf(userId: string, take = 50) {
    const rows = await this.prisma.creditRecord.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take,
    });
    return rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      delta: row.delta,
      scoreBefore: row.scoreBefore,
      scoreAfter: row.scoreAfter,
      source: row.source.toLowerCase() as "auto" | "manual",
      reason: row.reason,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
