import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { divisionByCode } from "../../common/geo/districts";
import { PREFERENCE_TAGS } from "../../common/constants/preference-tags";
import {
  categoriesOfSubTags,
  isPreferenceSubTag,
} from "../../common/constants/preference-sub-tags";
import { PrismaService } from "../../prisma/prisma.service";
import { ActivityFeedbackRepository } from "../activity-feedback/activity-feedback.repository";
import { ActivityFeedbackService } from "../activity-feedback/activity-feedback.service";
import { CreditService } from "../activity-feedback/credit.service";
import type {
  PreferencesDto,
  UpdatePreferencesDto,
} from "./dto/user-profile.dto";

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
    const [stats, creditScore, hostedCount] = await Promise.all([
      this.repository.statsOf(userId),
      this.credit.effectiveScore(userId),
      // 成局次数：作为发起人且已结束的活动数（endsAt <= now AND status != CANCELLED）
      this.prisma.activity.count({
        where: {
          hostId: userId,
          endsAt: { lte: new Date() },
          status: { not: "CANCELLED" },
        },
      }),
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
      hostedCount,
      city: user.city,
      district: user.homeDistrictCode
        ? (divisionByCode(user.homeDistrictCode)?.name ?? null)
        : null,
      cityCode: user.homeCityCode,
      districtCode: user.homeDistrictCode,
      preferenceTags: user.preferenceTags,
      preferenceSubTags: user.preferenceSubTags,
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

  /**
   * 待评价活动列表 —— 我作为团长、活动已结束、但尚未对全部参加者完成评价。
   *
   * ⚠️ **用 NOT EXISTS 在数据库层过滤**，禁止全量捞到内存 JS 过滤。
   * 逻辑：一个活动 A 是「待评价」当且仅当：
   * - hostId = me AND endsAt <= now AND status != CANCELLED
   * - 存在至少一个未取消的报名者 P，使得 reviews 里没有 (activityId=A, revieweeId=P, reviewerId=me) 的记录
   */
  async pendingReviews(userId: string) {
    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        title: string;
        ends_at: Date;
        participant_count: number;
        reviewed_count: number;
      }>
    >(
      Prisma.sql`
        SELECT
          a.id,
          a.title,
          a.ends_at,
          (
            SELECT COUNT(*)::int
            FROM enrollments e
            WHERE e.activity_id = a.id
              AND e.status != 'CANCELLED'
          ) AS participant_count,
          (
            SELECT COUNT(*)::int
            FROM reviews r
            WHERE r.activity_id = a.id
              AND r.reviewer_id = a.host_id
          ) AS reviewed_count
        FROM activities a
        WHERE a.host_id = ${userId}::uuid
          AND a.ends_at <= NOW()
          AND a.status != 'CANCELLED'
          AND EXISTS (
            SELECT 1
            FROM enrollments e
            WHERE e.activity_id = a.id
              AND e.status != 'CANCELLED'
              AND NOT EXISTS (
                SELECT 1
                FROM reviews r
                WHERE r.activity_id = a.id
                  AND r.reviewee_id = e.user_id
                  AND r.reviewer_id = a.host_id
              )
          )
        ORDER BY a.ends_at DESC
      `,
    );

    return {
      items: rows.map((row) => ({
        id: row.id,
        title: row.title,
        endsAt: row.ends_at.toISOString(),
        participantCount: row.participant_count,
        reviewedCount: row.reviewed_count,
      })),
    };
  }

  /**
   * 更新「我的偏好标签与常住区域」。
   *
   * **只改本人** —— `userId` 从令牌取（控制器传 `@CurrentUser()`），请求体里没有 userId；
   * 而全局校验管道开了 `forbidNonWhitelisted`，请求体里塞 userId 会直接 422。
   * 「改不了别人的设置」是**结构上**做不到的，不是靠 if 挡住的。
   *
   * **没提交的字段保持原值**（不是清空）：
   * - `preferenceTags` 不传 → 不动；传 `[]` → **清空**（用户明确表达「都不要了」）；
   * - 区域编码不传 → 不动。
   */
  async updatePreferences(
    userId: string,
    dto: UpdatePreferencesDto,
  ): Promise<PreferencesDto> {
    // ⚠️ **细分标签优先**：给了 `preferenceSubTags` 就以它为准，
    // 类目由它推导（`preferenceTags` 被忽略）——
    // 两份输入各说各话时，账号上会出现「界面显示勾了『剧本杀』，
    // 但画像里没有 boardgame」这种静默不一致。
    const subTags = this.validateSubTags(dto.preferenceSubTags);
    const preferenceTags =
      subTags !== undefined
        ? categoriesOfSubTags(subTags)
        : this.validatePreferenceTags(dto.preferenceTags);
    const region = this.resolveRegionUpdate(dto);

    let user;
    try {
      user = await this.prisma.user.update({
        where: { id: userId },
        data: {
          // ⚠️ 「没提交」与「提交了空」要分得开：
          // 给了细分标签 → 两份都写（类目由它推导）；
          // 只给了类目（老客户端）→ 细分标签**清空**（否则两者不一致，界面回显会撒谎）；
          // 都没给 → 不动。
          ...(dto.preferenceSubTags !== undefined
            ? { preferenceTags, preferenceSubTags: subTags ?? [] }
            : dto.preferenceTags !== undefined
              ? { preferenceTags, preferenceSubTags: [] }
              : {}),
          ...region,
        },
      });
    } catch (error) {
      // 令牌有效但用户没了 —— 极少见，但不该变成 500
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2025"
      ) {
        throw new NotFoundException({
          code: "USER_NOT_FOUND",
          message: "用户不存在",
        });
      }
      throw error;
    }

    return {
      preferenceTags: user.preferenceTags,
      preferenceSubTags: user.preferenceSubTags,
      city: user.city,
      district: user.homeDistrictCode
        ? (divisionByCode(user.homeDistrictCode)?.name ?? null)
        : null,
      cityCode: user.homeCityCode,
      districtCode: user.homeDistrictCode,
    };
  }

  /**
   * 偏好标签校验 —— 只接受共享契约约定的有限集合。
   *
   * **拒绝而不是静默丢弃**：用户明确勾选的东西被丢掉会让人以为选上了
   * （对比意图提取 —— 那里的输入是 AI 猜的，才适合丢弃 + 告警）。
   */
  private validatePreferenceTags(tags: string[] | undefined): string[] {
    if (!tags) return [];
    const allowed = new Set<string>(PREFERENCE_TAGS);
    for (const tag of tags) {
      if (!allowed.has(tag)) {
        throw new UnprocessableEntityException({
          code: "PREFERENCE_TAG_INVALID",
          message: `偏好标签不合法：${tag}`,
        });
      }
    }
    return [...new Set(tags)];
  }

  /**
   * 偏好**细分标签**校验 —— 只接受约定的 13 个（C01 设计稿那批）。
   *
   * **拒绝而不是静默丢弃**：用户明确勾选的东西被丢掉会让人以为选上了。
   */
  private validateSubTags(subTags: string[] | undefined): string[] | undefined {
    if (subTags === undefined) return undefined;
    for (const tag of subTags) {
      if (!isPreferenceSubTag(tag)) {
        throw new UnprocessableEntityException({
          code: "PREFERENCE_SUB_TAG_INVALID",
          message: `偏好细分标签不合法：${tag}`,
        });
      }
    }
    return [...new Set(subTags)];
  }

  /**
   * 常住区域解析 —— 编码必须在行政区划字典里。
   *
   * **只写提交的字段**：没提交区域就不动区域（不提交 ≠ 清空）。
   * 提交了区域 → 连同它所属的城市一起写（区域能推出城市）。
   * 只提交城市 → 只写城市，区域保持原值。
   */
  private resolveRegionUpdate(dto: UpdatePreferencesDto): {
    homeCityCode?: string;
    homeDistrictCode?: string;
    city?: string | null;
  } {
    if (dto.homeDistrictCode !== undefined) {
      const district = divisionByCode(dto.homeDistrictCode);
      if (!district) {
        throw new UnprocessableEntityException({
          code: "VALIDATION_ERROR",
          message: "常住区域无法识别",
        });
      }
      const cityCode = district.cityCode ?? district.code;
      if (dto.homeCityCode !== undefined && dto.homeCityCode !== cityCode) {
        throw new UnprocessableEntityException({
          code: "VALIDATION_ERROR",
          message: "常住区域不属于所选城市",
        });
      }
      return {
        homeDistrictCode: district.code,
        homeCityCode: cityCode,
        city: divisionByCode(cityCode)?.name ?? null,
      };
    }

    if (dto.homeCityCode !== undefined) {
      const division = divisionByCode(dto.homeCityCode);
      if (!division) {
        throw new UnprocessableEntityException({
          code: "VALIDATION_ERROR",
          message: "常住城市无法识别",
        });
      }
      // 提交的是区时归到它所属的城市（常住城市存的是城市，不是区）
      const cityCode = division.cityCode ?? division.code;
      return {
        homeCityCode: cityCode,
        city: divisionByCode(cityCode)?.name ?? null,
      };
    }

    return {};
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
