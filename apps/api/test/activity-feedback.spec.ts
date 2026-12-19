import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  ActivityFeedbackRepository,
  toAverage,
  type ReviewRow,
} from "../src/modules/activity-feedback/activity-feedback.repository";
import {
  ActivityFeedbackService,
  toReview,
} from "../src/modules/activity-feedback/activity-feedback.service";
import {
  CreditService,
  computeCreditScore,
} from "../src/modules/activity-feedback/credit.service";
import type { PrismaService } from "../src/prisma/prisma.service";

/**
 * 评价与信用分（0006c）的单测。
 *
 * 覆盖的**不变量**：
 *   · 资格判定只有四条：是不是团长、结束了没、活动能不能评价、目标报名了没；
 *   · 「已取消报名的人」不算已报名，也进不了履约率；
 *   · 信用分公式的**样例表逐行**成立（含「报名多但从不参加 → 分更低」）；
 *   · 人工纠偏是**绝对值 + 有效期**，过期后自动回归自动算分。
 *
 * ⚠️ 这里证不了「并发」：这里的 tx 是假的。真并发在冒烟脚本里打。
 */

const HOST_ID = "5b2c3d6e-7f80-4192-83a4-b5c6d7e8f901";
const USER_ID = "6c3d4e7f-8091-42a3-94b5-c6d7e8f90123";
const OTHER_ID = "7d4e5f80-91a2-43b4-a5c6-d7e8f9012345";
const ACTIVITY_ID = "8e5f6091-a2b3-44c5-b6d7-e8f901234567";

const HOUR = 3600_000;

function errorShape(error: unknown): { status: number; code: string } {
  const response = (
    error as { getResponse?: () => { code?: string } }
  ).getResponse?.();
  const status = (error as { getStatus?: () => number }).getStatus?.() ?? 0;
  return { status, code: response?.code ?? "" };
}

function reviewRow(overrides: Partial<ReviewRow> = {}): ReviewRow {
  return {
    id: "r-1",
    activityId: ACTIVITY_ID,
    reviewerId: HOST_ID,
    revieweeId: USER_ID,
    rating: 5,
    comment: "很守时",
    attended: true,
    createdAt: new Date(),
    reviewee: { nickname: "搭子小张" },
    reviewer: { nickname: "团长阿明" },
    activity: { title: "周六滨江羽毛球新手局" },
    ...overrides,
  } as ReviewRow;
}

// ---------------------------------------------------------------------------
// 信用分公式：样例表逐行断言（design.md D3）
// ---------------------------------------------------------------------------

describe("computeCreditScore —— 信用分公式（design.md D3 样例表）", () => {
  it("零评价零未到场 → 基准分 60", () => {
    expect(
      computeCreditScore({
        ratingAverage: null,
        ratingCount: 0,
        attendedCount: 0,
        absentCount: 0,
      }),
    ).toBe(60);
  });

  it("收到 1 条 5 星、到场 1 次 → 63（上调）", () => {
    expect(
      computeCreditScore({
        ratingAverage: 5,
        ratingCount: 1,
        attendedCount: 1,
        absentCount: 0,
      }),
    ).toBe(63);
  });

  it("10 场全到场全 5 星 → 90", () => {
    expect(
      computeCreditScore({
        ratingAverage: 5,
        ratingCount: 10,
        attendedCount: 10,
        absentCount: 0,
      }),
    ).toBe(90);
  });

  it("10 场全到场全 1 星 → 50（低于基准）", () => {
    expect(
      computeCreditScore({
        ratingAverage: 1,
        ratingCount: 10,
        attendedCount: 10,
        absentCount: 0,
      }),
    ).toBe(50);
  });

  it("2 场 3★ 全到场 → 62", () => {
    expect(
      computeCreditScore({
        ratingAverage: 3,
        ratingCount: 2,
        attendedCount: 2,
        absentCount: 0,
      }),
    ).toBe(62);
  });

  it("**10 报名、8 次未到场、2 次 3★ → 42**（履约率低 → 分低于上一行）", () => {
    const neverAttended = computeCreditScore({
      ratingAverage: 3,
      ratingCount: 2,
      attendedCount: 2,
      absentCount: 8,
    });
    const sameRatingButAttended = computeCreditScore({
      ratingAverage: 3,
      ratingCount: 2,
      attendedCount: 2,
      absentCount: 0,
    });
    expect(neverAttended).toBe(42);
    expect(neverAttended).toBeLessThan(sameRatingButAttended);
  });

  it("10 次全未到场（无评分）→ 35", () => {
    expect(
      computeCreditScore({
        ratingAverage: null,
        ratingCount: 0,
        attendedCount: 0,
        absentCount: 10,
      }),
    ).toBe(35);
  });

  it("**报名多但从未到场 → 不因报名次数多而加分**", () => {
    // 到场 0 次 = 报名项 0 分
    expect(
      computeCreditScore({
        ratingAverage: null,
        ratingCount: 0,
        attendedCount: 0,
        absentCount: 10,
      }),
    ).toBeLessThan(60);
  });

  it("取值恒在 0–100 之间", () => {
    for (const stats of [
      {
        ratingAverage: 5,
        ratingCount: 100,
        attendedCount: 100,
        absentCount: 0,
      },
      {
        ratingAverage: 1,
        ratingCount: 100,
        attendedCount: 0,
        absentCount: 100,
      },
    ]) {
      const score = computeCreditScore(stats);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });

  it("样本量置信度：一条 5 星不吃满权重（不能等于十条 5 星）", () => {
    const one = computeCreditScore({
      ratingAverage: 5,
      ratingCount: 1,
      attendedCount: 1,
      absentCount: 0,
    });
    const ten = computeCreditScore({
      ratingAverage: 5,
      ratingCount: 10,
      attendedCount: 10,
      absentCount: 0,
    });
    expect(one).toBeLessThan(ten);
  });
});

// ---------------------------------------------------------------------------
// 评价的资格判定
// ---------------------------------------------------------------------------

describe("ActivityFeedbackService.submit —— 评价资格判定（design.md D5）", () => {
  function makeService(
    options: {
      activity?: {
        hostId: string;
        status: string;
        endsAt: Date;
      } | null;
      enrollment?: { status: string } | null;
    } = {},
  ) {
    const activity =
      options.activity === undefined
        ? {
            hostId: HOST_ID,
            status: "OPEN",
            endsAt: new Date(Date.now() - HOUR),
          }
        : options.activity;
    const enrollment =
      options.enrollment === undefined
        ? { status: "PENDING" }
        : options.enrollment;

    const repository = {
      findActivityForReview: jest.fn().mockResolvedValue(activity),
      findEnrollment: jest.fn().mockResolvedValue(enrollment),
      upsertReview: jest.fn().mockResolvedValue(reviewRow()),
    } as unknown as ActivityFeedbackRepository;

    const credit = {
      recompute: jest.fn().mockResolvedValue({ before: 60, after: 63 }),
    } as unknown as CreditService;

    const service = new ActivityFeedbackService(repository, credit);
    return { service, repository, credit };
  }

  it("成功：活动已结束且目标已报名 → 落库并**同步触发重算**", async () => {
    const { service, repository, credit } = makeService();
    const result = await service.submit(ACTIVITY_ID, HOST_ID, USER_ID, {
      rating: 5,
      comment: "很守时",
    });

    expect(result.rating).toBe(5);
    expect(result.revieweeNickname).toBe("搭子小张");
    expect(repository.upsertReview).toHaveBeenCalledTimes(1);
    // 重算是**同步**的：提交完分就已经变了
    expect(credit.recompute).toHaveBeenCalledWith(USER_ID);
  });

  it("活动不存在 → 404 ACTIVITY_NOT_FOUND", async () => {
    const { service } = makeService({ activity: null });
    const error = await service
      .submit(ACTIVITY_ID, HOST_ID, USER_ID, { rating: 5 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundException);
    expect(errorShape(error)).toEqual({
      status: 404,
      code: "ACTIVITY_NOT_FOUND",
    });
  });

  it("非团长 → 403 ACTIVITY_NOT_HOST", async () => {
    const { service } = makeService();
    const error = await service
      .submit(ACTIVITY_ID, OTHER_ID, USER_ID, { rating: 5 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(errorShape(error)).toEqual({
      status: 403,
      code: "ACTIVITY_NOT_HOST",
    });
  });

  it("活动未结束 → 422 ACTIVITY_NOT_ENDED", async () => {
    const { service } = makeService({
      activity: {
        hostId: HOST_ID,
        status: "OPEN",
        endsAt: new Date(Date.now() + HOUR),
      },
    });
    const error = await service
      .submit(ACTIVITY_ID, HOST_ID, USER_ID, { rating: 5 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect(errorShape(error)).toEqual({
      status: 422,
      code: "ACTIVITY_NOT_ENDED",
    });
  });

  it("**恰好到达结束时刻 → 允许评价**（边界与取消侧一致）", async () => {
    const endsAt = new Date(Date.now() + HOUR);
    const now = jest.spyOn(Date, "now").mockReturnValue(endsAt.getTime());
    const { service } = makeService({
      activity: { hostId: HOST_ID, status: "OPEN", endsAt },
    });
    await expect(
      service.submit(ACTIVITY_ID, HOST_ID, USER_ID, { rating: 4 }),
    ).resolves.toBeDefined();
    now.mockRestore();
  });

  it("活动已取消 → 409 ACTIVITY_CANCELLED", async () => {
    const { service } = makeService({
      activity: {
        hostId: HOST_ID,
        status: "CANCELLED",
        endsAt: new Date(Date.now() - HOUR),
      },
    });
    const error = await service
      .submit(ACTIVITY_ID, HOST_ID, USER_ID, { rating: 5 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(errorShape(error)).toEqual({
      status: 409,
      code: "ACTIVITY_CANCELLED",
    });
  });

  it("活动已下架 → 409 ACTIVITY_OFFLINE", async () => {
    const { service } = makeService({
      activity: {
        hostId: HOST_ID,
        status: "OFFLINE",
        endsAt: new Date(Date.now() - HOUR),
      },
    });
    const error = await service
      .submit(ACTIVITY_ID, HOST_ID, USER_ID, { rating: 5 })
      .catch((e: unknown) => e);
    expect(errorShape(error)).toEqual({
      status: 409,
      code: "ACTIVITY_OFFLINE",
    });
  });

  it("目标未报名 → 422 REVIEW_TARGET_NOT_ENROLLED", async () => {
    const { service } = makeService({ enrollment: null });
    const error = await service
      .submit(ACTIVITY_ID, HOST_ID, USER_ID, { rating: 5 })
      .catch((e: unknown) => e);
    expect(errorShape(error)).toEqual({
      status: 422,
      code: "REVIEW_TARGET_NOT_ENROLLED",
    });
  });

  it("**目标已取消报名 → 同样拒**（取消报名的人不算已报名）", async () => {
    const { service } = makeService({ enrollment: { status: "CANCELLED" } });
    const error = await service
      .submit(ACTIVITY_ID, HOST_ID, USER_ID, { rating: 5 })
      .catch((e: unknown) => e);
    expect(errorShape(error)).toEqual({
      status: 422,
      code: "REVIEW_TARGET_NOT_ENROLLED",
    });
  });

  it("到场却没给星 → 422 VALIDATION_ERROR", async () => {
    const { service } = makeService();
    const error = await service
      .submit(ACTIVITY_ID, HOST_ID, USER_ID, { attended: true })
      .catch((e: unknown) => e);
    expect(errorShape(error)).toEqual({
      status: 422,
      code: "VALIDATION_ERROR",
    });
  });

  it("标记未到场却给了星 → 422 VALIDATION_ERROR", async () => {
    const { service } = makeService();
    const error = await service
      .submit(ACTIVITY_ID, HOST_ID, USER_ID, { attended: false, rating: 3 })
      .catch((e: unknown) => e);
    expect(errorShape(error)).toEqual({
      status: 422,
      code: "VALIDATION_ERROR",
    });
  });

  it("标记未到场（不打星）→ 合法", async () => {
    const { service, repository } = makeService();
    await service.submit(ACTIVITY_ID, HOST_ID, USER_ID, { attended: false });
    expect(repository.upsertReview).toHaveBeenCalledWith(
      ACTIVITY_ID,
      USER_ID,
      HOST_ID,
      { rating: null, comment: null, attended: false },
    );
  });

  it("**取消未到场标记**：改提交评分 → 覆盖成「已到场 + 评分」", async () => {
    const { service, repository } = makeService();
    // 先标记未到场
    await service.submit(ACTIVITY_ID, HOST_ID, USER_ID, { attended: false });
    // 再改成评分（attended 默认 true）
    await service.submit(ACTIVITY_ID, HOST_ID, USER_ID, { rating: 4 });
    expect(repository.upsertReview).toHaveBeenLastCalledWith(
      ACTIVITY_ID,
      USER_ID,
      HOST_ID,
      { rating: 4, comment: null, attended: true },
    );
  });
});

describe("toReview —— 评价行的映射", () => {
  it("未到场的记录 rating 为 null、attended 为 false", () => {
    const mapped = toReview(
      reviewRow({ rating: null, comment: null, attended: false }),
    );
    expect(mapped.rating).toBeNull();
    expect(mapped.attended).toBe(false);
  });
});

describe("评价均分 —— 保留一位小数（「暂无评价」不是 0）", () => {
  it("4.25 → 4.3", () => {
    expect(toAverage(4.25)).toBe(4.3);
  });

  it("没有评分 → null（不是 0）", () => {
    expect(toAverage(null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 人工纠偏：绝对值 + 有效期
// ---------------------------------------------------------------------------

describe("CreditService —— 有效信用分与人工纠偏（design.md D4）", () => {
  function makeService(options: {
    autoScore?: number;
    adjustments?: Array<{
      userId: string;
      score: number;
      expiresAt: Date;
      revokedAt?: Date | null;
    }>;
  }) {
    const created: unknown[] = [];
    const prisma = {
      user: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: USER_ID,
            creditScore: options.autoScore ?? 60,
          },
        ]),
        findUnique: jest.fn().mockResolvedValue({
          id: USER_ID,
          creditScore: options.autoScore ?? 60,
        }),
      },
      creditAdjustment: {
        findMany: jest.fn().mockResolvedValue(
          (options.adjustments ?? []).map((row) => ({
            userId: row.userId,
            score: row.score,
            expiresAt: row.expiresAt,
            revokedAt: row.revokedAt ?? null,
          })),
        ),
        create: jest.fn().mockImplementation(async (args: unknown) => {
          created.push(args);
          return {};
        }),
      },
      creditRecord: {
        create: jest.fn().mockImplementation(async (args: unknown) => {
          created.push(args);
          return {};
        }),
      },
      $transaction: jest.fn(async (args: unknown[]) =>
        Promise.all(args.map((arg) => arg)),
      ),
    } as unknown as PrismaService;

    return { service: new CreditService(prisma), created, prisma };
  }

  it("没有人工调整时，有效信用分 = 自动算分", async () => {
    const { service } = makeService({ autoScore: 62 });
    await expect(service.effectiveScore(USER_ID)).resolves.toBe(62);
  });

  it("人工调整在有效期内 → 有效信用分是调整值", async () => {
    const { service } = makeService({
      autoScore: 62,
      adjustments: [
        {
          userId: USER_ID,
          score: 85,
          expiresAt: new Date(Date.now() + HOUR),
        },
      ],
    });
    await expect(service.effectiveScore(USER_ID)).resolves.toBe(85);
  });

  it("人工调整**已过期** → 回归自动算分（不需要定时任务）", async () => {
    const { service } = makeService({
      autoScore: 62,
      adjustments: [
        {
          userId: USER_ID,
          score: 85,
          expiresAt: new Date(Date.now() - HOUR),
        },
      ],
    });
    await expect(service.effectiveScore(USER_ID)).resolves.toBe(62);
  });

  it("人工调整是**绝对值**：调整 85 → 有效分是 85（不是 60+85），且不动自动分", async () => {
    const { service, created, prisma } = makeService({ autoScore: 60 });
    const result = await service.adjust(
      USER_ID,
      OTHER_ID,
      85,
      "线下配合度高",
      30,
    );
    expect(result.creditScore).toBe(85);
    // 自动分那一列**没有被写** —— 人工纠偏不能覆盖自动算分的位置
    expect(prisma.user.update).toBeUndefined();
    const adjustmentCall = created.find(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        "data" in item &&
        (item as { data: { score?: number } }).data.score === 85,
    );
    expect(adjustmentCall).toBeDefined();
  });

  it("人工调整会留下一条 MANUAL 变动记录", async () => {
    const { service, created } = makeService({ autoScore: 60 });
    await service.adjust(USER_ID, OTHER_ID, 85, "线下配合度高", 30);
    const record = created.find(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        "data" in item &&
        (item as { data: { source?: string } }).data.source === "MANUAL",
    );
    expect(record).toBeDefined();
  });

  it("调整值超出 0–100 → 夹逼到边界", async () => {
    const { service } = makeService({ autoScore: 60 });
    const high = await service.adjust(USER_ID, OTHER_ID, 999, "越界");
    expect(high.creditScore).toBe(100);
    const low = await service.adjust(USER_ID, OTHER_ID, -50, "越界");
    expect(low.creditScore).toBe(0);
  });
});

/**
 * 有效信用分 —— **多条人工调整时，最新的那条生效**。
 *
 * ⚠️ 这里曾经有个**真 bug**：查询是「新的在前」（`createdAt desc`），
 * 但取分时无条件 `set` —— 迭代到**最旧**的那条会把新值覆盖掉，
 * 结果「最新一次纠偏」**不生效**（运营改完分，列表里的数字纹丝不动，
 * 误以为接口坏了）。
 *
 * 规则来自设计稿：**后创建的覆盖先创建的**。
 */
describe("CreditService —— 多条人工调整：最新的那条生效", () => {
  function makeService(options: {
    autoScore?: number;
    /** 按**查询返回的顺序**给（真实查询是 createdAt desc —— 新的在前） */
    adjustments?: Array<{
      userId: string;
      score: number;
      expiresAt: Date;
      revokedAt?: Date | null;
    }>;
  }) {
    const prisma = {
      user: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: USER_ID, creditScore: options.autoScore ?? 60 },
          ]),
      },
      creditAdjustment: {
        findMany: jest.fn().mockResolvedValue(
          (options.adjustments ?? []).map((row) => ({
            userId: row.userId,
            score: row.score,
            expiresAt: row.expiresAt,
            revokedAt: row.revokedAt ?? null,
          })),
        ),
      },
    } as unknown as PrismaService;

    return { service: new CreditService(prisma) };
  }

  const HOUR = 60 * 60 * 1000;

  it("两条都在有效期内 → 取**最新**的那条（不是最旧的）", async () => {
    const { service } = makeService({
      autoScore: 60,
      adjustments: [
        // 新的在前（查询就是 createdAt desc）
        { userId: USER_ID, score: 77, expiresAt: new Date(Date.now() + HOUR) },
        { userId: USER_ID, score: 88, expiresAt: new Date(Date.now() + HOUR) },
      ],
    });

    await expect(service.effectiveScore(USER_ID)).resolves.toBe(77);
  });

  it("最新的那条**已过期** → 落到上一条还在有效期里的", async () => {
    const { service } = makeService({
      autoScore: 60,
      adjustments: [
        { userId: USER_ID, score: 77, expiresAt: new Date(Date.now() - HOUR) },
        { userId: USER_ID, score: 88, expiresAt: new Date(Date.now() + HOUR) },
      ],
    });

    await expect(service.effectiveScore(USER_ID)).resolves.toBe(88);
  });

  it("最新的那条**被撤销** → 落到上一条还在有效期里的", async () => {
    const { service } = makeService({
      autoScore: 60,
      adjustments: [
        {
          userId: USER_ID,
          score: 77,
          expiresAt: new Date(Date.now() + HOUR),
          revokedAt: new Date(),
        },
        { userId: USER_ID, score: 88, expiresAt: new Date(Date.now() + HOUR) },
      ],
    });

    await expect(service.effectiveScore(USER_ID)).resolves.toBe(88);
  });
});
