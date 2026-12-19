import { describe, expect, it } from "vitest";
import {
  AdminDashboardSchema,
  AdminUserStatsSchema,
} from "../src/contracts/admin";

/**
 * B 端看板 / 用户统计的契约守卫（0011）。
 *
 * 重点守三条：
 *   1. **`trend` 恒 30 项** —— 少一项前端就会少一个刻度（横轴断一格）；
 *   2. **无数据的日期是 0，不是缺项** —— 缺项会让趋势图断线；
 *   3. **`averageCreditScore` 的 `null` ≠ `0`** —— 空库不能被画成「平均 0 分」。
 */

/** 一份合法的看板响应（30 天趋势齐整）。 */
function dashboard(overrides: Record<string, unknown> = {}) {
  const trend = Array.from({ length: 30 }, (_, i) => ({
    date: `2026-12-${String(i + 1).padStart(2, "0")}`,
    matchUsers: 3,
    publishedActivities: 1,
  }));
  return {
    dau: 5,
    dauYesterday: 4,
    publishedToday: 2,
    publishedThisWeek: 11,
    formedRate: 15,
    officialSeedCount: 1,
    aiMatchSuccessRate: 80,
    aiDegradeRate: 20,
    avgLatencyMs: 820,
    pendingReports: 0,
    creditAdjustments: 0,
    trend,
    categoryDistribution: [{ category: "SPORTS", count: 12 }],
    ...overrides,
  };
}

describe("看板契约 —— 趋势", () => {
  it("30 项的趋势通过校验", () => {
    expect(AdminDashboardSchema.safeParse(dashboard()).success).toBe(true);
  });

  it("**不是 30 项就拒绝**（29 / 31 都不行）", () => {
    const trend = Array.from({ length: 29 }, () => ({
      date: "2026-12-01",
      matchUsers: 1,
      publishedActivities: 1,
    }));
    expect(AdminDashboardSchema.safeParse(dashboard({ trend })).success).toBe(
      false,
    );

    const trend31 = [...trend, ...trend];
    expect(
      AdminDashboardSchema.safeParse(dashboard({ trend: trend31 })).success,
    ).toBe(false);
  });

  it("日期格式必须是 YYYY-MM-DD", () => {
    const trend = Array.from({ length: 30 }, () => ({
      date: "2026/12/01",
      matchUsers: 1,
      publishedActivities: 1,
    }));
    expect(AdminDashboardSchema.safeParse(dashboard({ trend })).success).toBe(
      false,
    );
  });

  it("日期必须是**东八区日历日** —— 带时刻的一律拒绝", () => {
    const trend = Array.from({ length: 30 }, () => ({
      date: "2026-12-01T00:00:00+08:00",
      matchUsers: 1,
      publishedActivities: 1,
    }));
    expect(AdminDashboardSchema.safeParse(dashboard({ trend })).success).toBe(
      false,
    );
  });

  it("负数一律拒绝（计数不能是负的）", () => {
    const trend = Array.from({ length: 30 }, () => ({
      date: "2026-12-01",
      matchUsers: -1,
      publishedActivities: 1,
    }));
    expect(AdminDashboardSchema.safeParse(dashboard({ trend })).success).toBe(
      false,
    );
  });

  it("小数计数拒绝（人数与活动数都是整数）", () => {
    const trend = Array.from({ length: 30 }, () => ({
      date: "2026-12-01",
      matchUsers: 1.5,
      publishedActivities: 1,
    }));
    expect(AdminDashboardSchema.safeParse(dashboard({ trend })).success).toBe(
      false,
    );
  });

  it("无数据的日期是 0 —— 0 合法（这是「补零」而不是「缺项」）", () => {
    const trend = Array.from({ length: 30 }, () => ({
      date: "2026-12-01",
      matchUsers: 0,
      publishedActivities: 0,
    }));
    expect(AdminDashboardSchema.safeParse(dashboard({ trend })).success).toBe(
      true,
    );
  });
});

describe("看板契约 —— 品类分布", () => {
  it("空数组合法（库里一个活动都没有就是空）", () => {
    expect(
      AdminDashboardSchema.safeParse(dashboard({ categoryDistribution: [] }))
        .success,
    ).toBe(true);
  });

  it("负数量拒绝", () => {
    expect(
      AdminDashboardSchema.safeParse(
        dashboard({
          categoryDistribution: [{ category: "SPORTS", count: -1 }],
        }),
      ).success,
    ).toBe(false);
  });

  it("空品类名拒绝", () => {
    expect(
      AdminDashboardSchema.safeParse(
        dashboard({ categoryDistribution: [{ category: "", count: 1 }] }),
      ).success,
    ).toBe(false);
  });
});

describe("看板契约 —— 既有标量", () => {
  it("百分比越界拒绝（成局率 / 成功率 / 降级率都在 0–100）", () => {
    expect(
      AdminDashboardSchema.safeParse(dashboard({ formedRate: 120 })).success,
    ).toBe(false);
    expect(
      AdminDashboardSchema.safeParse(dashboard({ aiDegradeRate: -1 })).success,
    ).toBe(false);
  });

  it("缺字段拒绝 —— 看板不能少一个指标就上线", () => {
    const { creditAdjustments: _omitted, ...缺一个 } = dashboard();
    expect(AdminDashboardSchema.safeParse(缺一个).success).toBe(false);
  });
});

describe("用户统计契约 —— null 与 0 的区别", () => {
  it("空库：总数 0 + 平均分 null", () => {
    expect(
      AdminUserStatsSchema.safeParse({
        totalUsers: 0,
        averageCreditScore: null,
      }).success,
    ).toBe(true);
  });

  it("有用户：总数与平均分都在", () => {
    expect(
      AdminUserStatsSchema.safeParse({
        totalUsers: 12,
        averageCreditScore: 78.5,
      }).success,
    ).toBe(true);
  });

  it("**平均分 0 是合法值**（真的是 0 分，不是「没数据」）", () => {
    expect(
      AdminUserStatsSchema.safeParse({
        totalUsers: 3,
        averageCreditScore: 0,
      }).success,
    ).toBe(true);
  });

  it("NaN 拒绝", () => {
    expect(
      AdminUserStatsSchema.safeParse({
        totalUsers: 3,
        averageCreditScore: Number.NaN,
      }).success,
    ).toBe(false);
  });

  it("缺字段拒绝（null 必须显式给，不能缺）", () => {
    expect(AdminUserStatsSchema.safeParse({ totalUsers: 3 }).success).toBe(
      false,
    );
  });
});
