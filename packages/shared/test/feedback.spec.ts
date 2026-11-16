import { describe, expect, it } from "vitest";
import { ErrorCode } from "../src/contracts/common";
import {
  RatingSummarySchema,
  ReviewSchema,
  SubmitReviewSchema,
  UserCreditProfileSchema,
} from "../src/contracts/feedback";

describe("ReviewSchema —— 评价契约（0006c）", () => {
  const review = {
    id: "11111111-1111-4111-8111-111111111111",
    activityId: "22222222-2222-4222-8222-222222222222",
    activityTitle: "周六滨江羽毛球新手局",
    reviewerNickname: "团长阿明",
    revieweeId: "33333333-3333-4333-8333-333333333333",
    revieweeNickname: "搭子小张",
    rating: 5,
    comment: "打得很认真",
    attended: true,
    createdAt: "2026-11-20T09:00:00.000Z",
  };

  it("字段集合恰好是这十项", () => {
    const parsed = ReviewSchema.parse(review);
    expect(Object.keys(parsed).sort()).toEqual([
      "activityId",
      "activityTitle",
      "attended",
      "comment",
      "createdAt",
      "id",
      "rating",
      "revieweeId",
      "revieweeNickname",
      "reviewerNickname",
    ]);
  });

  it("**装不下**评价人的手机号 / 紧急联系人（评价不是联系方式的出口）", () => {
    const parsed = ReviewSchema.parse({
      ...review,
      phone: "13800000000",
      emergencyContactName: "张三",
    });
    expect(parsed).not.toHaveProperty("phone");
    expect(parsed).not.toHaveProperty("emergencyContactName");
  });

  it("标记「未到场」时评分可以为空", () => {
    const parsed = ReviewSchema.parse({
      ...review,
      rating: null,
      comment: null,
      attended: false,
    });
    expect(parsed.rating).toBeNull();
    expect(parsed.attended).toBe(false);
  });

  it("拒绝 0 星、6 星与半星", () => {
    for (const rating of [0, 6, 4.5]) {
      expect(ReviewSchema.safeParse({ ...review, rating }).success).toBe(false);
    }
  });
});

describe("RatingSummarySchema —— 评价汇总契约（0006c）", () => {
  it("字段集合恰好是两项", () => {
    const parsed = RatingSummarySchema.parse({ average: 4.25, count: 2 });
    expect(Object.keys(parsed).sort()).toEqual(["average", "count"]);
  });

  it("**无评价时 average 是 null，不是 0**", () => {
    const parsed = RatingSummarySchema.parse({ average: null, count: 0 });
    expect(parsed.average).toBeNull();
    expect(parsed.count).toBe(0);
  });
});

describe("UserCreditProfileSchema —— 个人中心信用概况契约（0006c）", () => {
  it("字段集合恰好是这六项", () => {
    const parsed = UserCreditProfileSchema.parse({
      creditScore: 62,
      ratingAverage: 4.3,
      ratingCount: 5,
      fulfillmentRate: 0.8,
      attendedCount: 4,
      absentCount: 1,
    });
    expect(Object.keys(parsed).sort()).toEqual([
      "absentCount",
      "attendedCount",
      "creditScore",
      "fulfillmentRate",
      "ratingAverage",
      "ratingCount",
    ]);
  });

  it("履约率在 0–1 之间（超出即非法）", () => {
    const base = {
      creditScore: 60,
      ratingAverage: null,
      ratingCount: 0,
      attendedCount: 0,
      absentCount: 0,
    };
    expect(
      UserCreditProfileSchema.safeParse({ ...base, fulfillmentRate: 1.2 })
        .success,
    ).toBe(false);
    expect(
      UserCreditProfileSchema.safeParse({ ...base, fulfillmentRate: -0.1 })
        .success,
    ).toBe(false);
  });

  it("信用分越界即非法（0–100）", () => {
    const base = {
      ratingAverage: null,
      ratingCount: 0,
      fulfillmentRate: 1,
      attendedCount: 0,
      absentCount: 0,
    };
    expect(
      UserCreditProfileSchema.safeParse({ ...base, creditScore: 101 }).success,
    ).toBe(false);
    expect(
      UserCreditProfileSchema.safeParse({ ...base, creditScore: -1 }).success,
    ).toBe(false);
  });
});

describe("SubmitReviewSchema —— 提交评价契约（0006c）", () => {
  it("到场 + 打星 → 合法", () => {
    const result = SubmitReviewSchema.safeParse({
      rating: 4,
      comment: "不错",
      attended: true,
    });
    expect(result.success).toBe(true);
  });

  it("标记未到场（不打星）→ 合法", () => {
    const result = SubmitReviewSchema.safeParse({ attended: false });
    expect(result.success).toBe(true);
  });

  it("**到场却没打分 → 非法**（规则写死在契约里，不散在调用点）", () => {
    const result = SubmitReviewSchema.safeParse({ attended: true });
    expect(result.success).toBe(false);
  });

  it("**没到场却打了分 → 非法**（评了分却不算到场，两套计数会对不上）", () => {
    const result = SubmitReviewSchema.safeParse({ attended: false, rating: 3 });
    expect(result.success).toBe(false);
  });

  it("未到场的评价不能带评分之外的花活：星级越界非法", () => {
    expect(
      SubmitReviewSchema.safeParse({ attended: false, rating: 6 }).success,
    ).toBe(false);
  });

  it("短评超长 → 非法（≤200 字）", () => {
    expect(
      SubmitReviewSchema.safeParse({
        rating: 3,
        comment: "好".repeat(201),
      }).success,
    ).toBe(false);
  });
});

describe("ErrorCode —— 评价相关的码都在", () => {
  it("活动未结束、目标未报名、评价不存在都有码", () => {
    expect(ErrorCode.ACTIVITY_NOT_ENDED).toBe("ACTIVITY_NOT_ENDED");
    expect(ErrorCode.REVIEW_TARGET_NOT_ENROLLED).toBe(
      "REVIEW_TARGET_NOT_ENROLLED",
    );
    expect(ErrorCode.REVIEW_NOT_FOUND).toBe("REVIEW_NOT_FOUND");
  });
});
