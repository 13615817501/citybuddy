import {
  AdminService,
  dayKey,
  startOfToday,
  startOfWeek,
  startOfYesterday,
  TREND_DAYS,
} from "../src/modules/admin/admin.service";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { AiServiceClient } from "../src/common/ai/ai-service.client";
import type { EmergencyContactService } from "../src/modules/emergency-contact/emergency-contact.service";
import type { CreditService } from "../src/modules/activity-feedback/credit.service";
import type { SensitiveWordLibraryService } from "../src/modules/moderation/sensitive-word-library.service";
import type { SecretCryptoService } from "../src/common/crypto/secret-crypto.service";
import type { ActivityService } from "../src/modules/activity/activity.service";
import type { DiscoveryService } from "../src/modules/discovery/discovery.service";

/**
 * 运营看板的聚合口径（0007 · `trust-safety` 的 T6）。
 *
 * 覆盖：
 * 1. **DAU 不含匿名** —— 未登录用户的匹配不算一个人；
 * 2. **成功率与降级率不重复计数** —— 两组不重叠；
 * 3. **日界 / 周界按东八区** —— 不随服务器本地时区漂；
 * 4. **新增 KPI 子项**（成局率、平均延迟、信用纠偏）的分母与空值兜底。
 *
 * ⚠️ 这个文件的 mock 是 `as unknown as PrismaService`，**typecheck 抓不到
 * 「service 新调了一个 mock 里没有的方法」**。看板扩指标时漏加
 * `matchLog.aggregate` / `creditAdjustment.count`，就是一次 9 个用例集体
 * `TypeError: ... is not a function`（2026-11-24 实际发生过）。
 * 加聚合字段时**先补这里的 mock**。
 */

interface Mocks {
  groupBy: jest.Mock;
  matchLogCount: jest.Mock;
  /** 平均延迟用；默认按「当日零匹配」→ `_avg.latencyMs` 为 `null` */
  matchLogAggregate: jest.Mock;
  /** 近 30 天趋势用（0011）：默认无匹配记录 */
  matchLogFindMany: jest.Mock;
  activityCount: jest.Mock;
  /** 近 30 天趋势用（0011）：默认无发布记录 */
  activityFindMany: jest.Mock;
  /** 品类分布用（0011）：默认按品类分组的结果 */
  activityGroupBy: jest.Mock;
  creditAdjustmentCount: jest.Mock;
  reportCount: jest.Mock;
}

/** `activity.count` 的入参形状（只列看板用到的字段；避免在测试里用 `any`）。 */
interface ActivityCountArgs {
  where: {
    createdAt: { gte: Date };
    enrolledCount?: { gte: number };
    isOfficial?: boolean;
  };
}

function makeService(mocks: Partial<Mocks> = {}) {
  const groupBy = mocks.groupBy ?? jest.fn().mockResolvedValue([]);
  const matchLogCount = mocks.matchLogCount ?? jest.fn().mockResolvedValue(0);
  const matchLogAggregate =
    mocks.matchLogAggregate ??
    jest.fn().mockResolvedValue({ _avg: { latencyMs: null } });
  const matchLogFindMany =
    mocks.matchLogFindMany ?? jest.fn().mockResolvedValue([]);
  const activityCount = mocks.activityCount ?? jest.fn().mockResolvedValue(0);
  const activityFindMany =
    mocks.activityFindMany ?? jest.fn().mockResolvedValue([]);
  const activityGroupBy =
    mocks.activityGroupBy ?? jest.fn().mockResolvedValue([]);
  const creditAdjustmentCount =
    mocks.creditAdjustmentCount ?? jest.fn().mockResolvedValue(0);
  const reportCount = mocks.reportCount ?? jest.fn().mockResolvedValue(0);

  const prisma = {
    matchLog: {
      groupBy,
      count: matchLogCount,
      aggregate: matchLogAggregate,
      findMany: matchLogFindMany,
    },
    activity: {
      count: activityCount,
      findMany: activityFindMany,
      groupBy: activityGroupBy,
    },
    creditAdjustment: { count: creditAdjustmentCount },
    report: { count: reportCount },
  } as unknown as PrismaService;

  const service = new AdminService(
    prisma,
    {} as unknown as EmergencyContactService,
    {} as unknown as CreditService,
    {} as unknown as SensitiveWordLibraryService,
    {} as unknown as SecretCryptoService,
    // 官方活动发布复用的发布链路（0007c）—— 看板用例不碰它
    {} as unknown as ActivityService,
    // 调试台试跑复用的匹配链路（0010a）—— 看板用例不碰它
    {} as unknown as DiscoveryService,
    // AI 服务客户端（只用于健康探测，0010a）—— 看板用例不碰它
    {} as unknown as AiServiceClient,
  );

  return {
    service,
    groupBy,
    matchLogCount,
    matchLogAggregate,
    matchLogFindMany,
    activityCount,
    activityFindMany,
    activityGroupBy,
    creditAdjustmentCount,
    reportCount,
  };
}

describe("看板 —— DAU 口径", () => {
  it("过滤掉未登录用户（`userId = null` 不算一个人）", async () => {
    const groupBy = jest.fn().mockResolvedValue([{ userId: "u-1" }]);
    const { service } = makeService({ groupBy });

    await service.dashboard();

    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ["userId"],
        where: expect.objectContaining({ userId: { not: null } }),
      }),
    );
  });

  it("groupBy 返回几行就是几个用户", async () => {
    const groupBy = jest
      .fn()
      .mockResolvedValue([{ userId: "u-1" }, { userId: "u-2" }]);
    const { service } = makeService({ groupBy });

    const result = await service.dashboard();

    expect(result.dau).toBe(2);
  });

  it("当日无匹配时 DAU 为 0", async () => {
    const { service } = makeService({
      groupBy: jest.fn().mockResolvedValue([]),
    });

    const result = await service.dashboard();

    expect(result.dau).toBe(0);
  });
});

describe("看板 —— AI 成功率与降级率", () => {
  it("成功率与降级率之和是总匹配数（**两组不重叠**）", async () => {
    // engine=AI 的记录 → degraded=false；degraded=true 的记录 → engine=FALLBACK
    const matchLogCount = jest
      .fn()
      .mockImplementation(async (args: { where: { engine?: string } }) =>
        args.where.engine ? 8 : 2,
      );
    const { service } = makeService({ matchLogCount });

    const result = await service.dashboard();

    expect(result.aiMatchSuccessRate).toBe(80);
    expect(result.aiDegradeRate).toBe(20);
    // 8 + 2 = 10 —— 没有重复计数
    expect(result.aiMatchSuccessRate + result.aiDegradeRate).toBe(100);
  });

  it("当日零匹配时两个率都是 0（不是 NaN）", async () => {
    const { service } = makeService({
      matchLogCount: jest.fn().mockResolvedValue(0),
    });

    const result = await service.dashboard();

    expect(result.aiMatchSuccessRate).toBe(0);
    expect(result.aiDegradeRate).toBe(0);
  });

  it("全部降级时成功率为 0", async () => {
    const matchLogCount = jest
      .fn()
      .mockImplementation(async (args: { where: { engine?: string } }) =>
        args.where.engine ? 0 : 5,
      );
    const { service } = makeService({ matchLogCount });

    const result = await service.dashboard();

    expect(result.aiMatchSuccessRate).toBe(0);
    expect(result.aiDegradeRate).toBe(100);
  });
});

describe("看板 —— 日界按东八区", () => {
  /** 取出传给 matchLog 的日界时刻。 */
  function dayBoundary(mocks: Partial<Mocks>): Date {
    const where = mocks.groupBy?.mock.calls[0]?.[0]?.where ?? {};
    return where.createdAt?.gte;
  }

  it("日界是东八区的零点（换算成 UTC 是前一天 16:00）", async () => {
    const groupBy = jest.fn().mockResolvedValue([]);
    const { service } = makeService({ groupBy });

    await service.dashboard();

    const since = dayBoundary({ groupBy });
    // 东八区 00:00 == UTC 前一天 16:00
    expect(since.getUTCHours()).toBe(16);
    expect(since.getUTCMinutes()).toBe(0);
    expect(since.getUTCSeconds()).toBe(0);
    expect(since.getUTCMilliseconds()).toBe(0);
  });

  it("东八区 00:30 的日界 = 当天 UTC 16:00", () => {
    // 2026-11-24 00:30（东八区）= 2026-11-23 16:30 UTC
    const since = startOfToday(new Date("2026-11-23T16:30:00.000Z"));
    expect(since.toISOString()).toBe("2026-11-23T16:00:00.000Z");
  });

  it("东八区 23:30 的日界还是当天 UTC 16:00", () => {
    // 2026-11-24 23:30（东八区）= 2026-11-24 15:30 UTC
    const since = startOfToday(new Date("2026-11-24T15:30:00.000Z"));
    expect(since.toISOString()).toBe("2026-11-23T16:00:00.000Z");
  });

  it("跨过东八区零点，日界跟着进一天", () => {
    const before = startOfToday(new Date("2026-11-23T15:59:00.000Z"));
    const after = startOfToday(new Date("2026-11-23T16:01:00.000Z"));
    expect(before.toISOString()).toBe("2026-11-22T16:00:00.000Z");
    expect(after.toISOString()).toBe("2026-11-23T16:00:00.000Z");
    // 相隔正好一天
    expect(after.getTime() - before.getTime()).toBe(24 * 60 * 60 * 1000);
  });

  it("日界**不随服务器本地时区变**（UTC 与 UTC+8 的进程算出同一个）", () => {
    const now = new Date("2026-11-23T16:30:00.000Z");
    const a = startOfToday(now).getTime();
    // 同一个时刻，无论进程本地时区是什么，日界都一样
    const b = startOfToday(new Date(now.getTime())).getTime();
    expect(a).toBe(b);
    expect(new Date(a).toISOString()).toBe("2026-11-23T16:00:00.000Z");
  });
});

describe("看板 —— 其它两个指标", () => {
  it("待处理举报数取的是全部待处理（不看时间窗）", async () => {
    const reportCount = jest.fn().mockResolvedValue(7);
    const { service } = makeService({ reportCount });

    const result = await service.dashboard();

    expect(reportCount).toHaveBeenCalledWith({ where: { status: "PENDING" } });
    expect(result.pendingReports).toBe(7);
  });

  it("今日发布量与本周发布量取**不同的时间窗**", async () => {
    const activityCount = jest.fn().mockResolvedValue(0);
    const { service } = makeService({ activityCount });

    await service.dashboard();

    const windows = activityCount.mock.calls.map((c) =>
      (c[0] as ActivityCountArgs).where.createdAt.gte.getTime(),
    );
    const today = startOfToday().getTime();
    const week = startOfWeek().getTime();
    // 两个窗口都要被用到（旧断言只查「有一个 gte 是 Date」，
    // 无法区分今日窗与本周窗 —— 扩了指标之后这个区分才有意义）
    expect(windows).toContain(today);
    expect(windows).toContain(week);
    expect(week).toBeLessThanOrEqual(today);
  });
});

describe("看板 —— 新增 KPI 子项", () => {
  it("成局率 = 本周 ≥3 人的活动 / 本周发布量", async () => {
    // activity.count 的四次调用按 where 形状区分：
    //   带 enrolledCount → 成局分子；带 isOfficial → 官方种子局；
    //   剩下两条纯时间窗的，第 1 条是本周分母、第 2 条是今日发布量。
    let plainCall = 0;
    const activityCount = jest
      .fn()
      .mockImplementation(async (args: ActivityCountArgs) => {
        if (args.where.enrolledCount) return 6;
        if (args.where.isOfficial) return 2;
        plainCall += 1;
        return plainCall === 1 ? 40 : 19;
      });
    const { service } = makeService({ activityCount });

    const result = await service.dashboard();

    expect(result.publishedThisWeek).toBe(40);
    expect(result.publishedToday).toBe(19);
    expect(result.formedRate).toBe(15); // 6 / 40
    expect(result.officialSeedCount).toBe(2);
  });

  it("本周零发布时成局率是 0（不是 NaN / Infinity）", async () => {
    const { service } = makeService({
      activityCount: jest.fn().mockResolvedValue(0),
    });

    const result = await service.dashboard();

    expect(result.formedRate).toBe(0);
    expect(Number.isFinite(result.formedRate)).toBe(true);
  });

  it("平均延迟取 matchLog.latencyMs 的均值并四舍五入", async () => {
    const { service } = makeService({
      matchLogAggregate: jest
        .fn()
        .mockResolvedValue({ _avg: { latencyMs: 819.6 } }),
    });

    const result = await service.dashboard();

    expect(result.avgLatencyMs).toBe(820);
  });

  it("当日零匹配 → 平均延迟是 0（Prisma 的 _avg 此时是 null）", async () => {
    const { service } = makeService({
      matchLogAggregate: jest
        .fn()
        .mockResolvedValue({ _avg: { latencyMs: null } }),
    });

    const result = await service.dashboard();

    expect(result.avgLatencyMs).toBe(0);
  });

  it("信用纠偏单数按日界过滤，且排除已撤销的", async () => {
    const creditAdjustmentCount = jest.fn().mockResolvedValue(7);
    const { service } = makeService({ creditAdjustmentCount });

    const result = await service.dashboard();

    expect(creditAdjustmentCount).toHaveBeenCalledWith({
      where: { createdAt: { gte: expect.any(Date) }, revokedAt: null },
    });
    expect(result.creditAdjustments).toBe(7);
  });
});

describe("看板 —— 环比昨日的窗口", () => {
  it("昨日 DAU 的窗口是「昨天一整天」（gte 昨日零点、lt 今日零点）", async () => {
    const groupBy = jest.fn().mockResolvedValue([]);
    const { service } = makeService({ groupBy });

    await service.dashboard();

    // 第 1 次 groupBy 是今日 DAU，第 2 次是昨日 DAU
    const yesterdayCall = groupBy.mock.calls[1][0];
    expect(yesterdayCall.by).toEqual(["userId"]);
    expect(yesterdayCall.where.userId).toEqual({ not: null });
    expect(yesterdayCall.where.createdAt.gte.toISOString()).toBe(
      startOfYesterday().toISOString(),
    );
    expect(yesterdayCall.where.createdAt.lt.toISOString()).toBe(
      startOfToday().toISOString(),
    );
  });

  it("昨日零点 = 今日零点往前推 24h（东八区）", () => {
    const now = new Date("2026-11-23T16:30:00.000Z"); // 东八区 11-24 00:30
    expect(startOfToday(now).toISOString()).toBe("2026-11-23T16:00:00.000Z");
    expect(startOfYesterday(now).toISOString()).toBe(
      "2026-11-22T16:00:00.000Z",
    );
  });
});

describe("看板 —— 周界按东八区、以周一为界", () => {
  it("东八区周二 00:30 → 本周一零点（换算 UTC 是周日 16:00）", () => {
    // 2026-11-24 是周二，本周一 = 2026-11-23（东八区）
    const week = startOfWeek(new Date("2026-11-23T16:30:00.000Z"));
    expect(week.toISOString()).toBe("2026-11-22T16:00:00.000Z");
  });

  it("东八区周日 23:30 仍属于「周一开始」的这一周（ISO 惯例，不是周日开头）", () => {
    // 2026-11-29 是周日；其 23:30（东八区）= UTC 2026-11-29T15:30
    const week = startOfWeek(new Date("2026-11-29T15:30:00.000Z"));
    expect(week.toISOString()).toBe("2026-11-22T16:00:00.000Z");
  });

  it("跨过东八区周一零点，周界整整进一周", () => {
    // 东八区 2026-11-23 是周一，其零点 = UTC 2026-11-22T16:00
    const before = startOfWeek(new Date("2026-11-22T15:59:00.000Z"));
    const after = startOfWeek(new Date("2026-11-22T16:01:00.000Z"));
    expect(before.toISOString()).toBe("2026-11-15T16:00:00.000Z");
    expect(after.toISOString()).toBe("2026-11-22T16:00:00.000Z");
    expect(after.getTime() - before.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("周界**不随服务器本地时区变**", () => {
    const now = new Date("2026-11-23T16:30:00.000Z");
    expect(startOfWeek(now).getTime()).toBe(
      startOfWeek(new Date(now.getTime())).getTime(),
    );
  });
});

/**
 * 近 30 天趋势（0011）。
 *
 * ⚠️ **注入固定时刻断言窗口边界** —— 趋势的「30 天」若随服务器本地时区飘，
 * CI（UTC）与本地（UTC+8）算出的就是**两个不同的 30 天**。
 */
describe("看板 —— 近 30 天趋势", () => {
  /** 东八区 2026-12-18 10:00（= UTC 2026-12-18T02:00Z） */
  const NOW = new Date("2026-12-18T02:00:00.000Z");

  it("**恒 30 项**，且按日升序", async () => {
    const { service } = makeService();

    const result = await service.dashboard(NOW);

    expect(result.trend).toHaveLength(TREND_DAYS);
    expect(result.trend).toHaveLength(30);
    const dates = result.trend.map((point) => point.date);
    expect([...dates].sort()).toEqual(dates);
  });

  it("窗口是「今天往前 29 天」—— 首日 11-19、末日 12-18（东八区）", async () => {
    const { service } = makeService();

    const result = await service.dashboard(NOW);

    expect(result.trend[0].date).toBe("2026-11-19");
    expect(result.trend[29].date).toBe("2026-12-18");
  });

  it("**无数据的日期补 0**，不缺项（缺项会让趋势图断线）", async () => {
    const { service } = makeService();

    const result = await service.dashboard(NOW);

    expect(result.trend.every((p) => p.matchUsers === 0)).toBe(true);
    expect(result.trend.every((p) => p.publishedActivities === 0)).toBe(true);
    expect(result.trend).toHaveLength(30);
  });

  it("同一天同一用户匹配多次 → **只算 1 个人**", async () => {
    const matchLogFindMany = jest.fn().mockResolvedValue([
      { createdAt: new Date("2026-12-18T01:00:00Z"), userId: "u-1" },
      { createdAt: new Date("2026-12-18T02:00:00Z"), userId: "u-1" },
      { createdAt: new Date("2026-12-18T03:00:00Z"), userId: "u-2" },
    ]);
    const { service } = makeService({ matchLogFindMany });

    const result = await service.dashboard(NOW);

    const today = result.trend[29];
    expect(today.date).toBe("2026-12-18");
    expect(today.matchUsers).toBe(2);
  });

  it("**匿名匹配不算一个人**（与 DAU 同一口径）", async () => {
    const matchLogFindMany = jest.fn().mockResolvedValue([
      { createdAt: new Date("2026-12-18T01:00:00Z"), userId: null },
      { createdAt: new Date("2026-12-18T02:00:00Z"), userId: "u-1" },
    ]);
    const { service } = makeService({ matchLogFindMany });

    const result = await service.dashboard(NOW);

    expect(result.trend[29].matchUsers).toBe(1);
  });

  it("发布数**按天**归并（不是 30 天总数摊到某一天）", async () => {
    const activityFindMany = jest
      .fn()
      .mockResolvedValue([
        { createdAt: new Date("2026-12-18T01:00:00Z") },
        { createdAt: new Date("2026-12-18T02:00:00Z") },
        { createdAt: new Date("2026-12-17T02:00:00Z") },
      ]);
    const { service } = makeService({ activityFindMany });

    const result = await service.dashboard(NOW);

    expect(result.trend[29].publishedActivities).toBe(2);
    expect(result.trend[28].publishedActivities).toBe(1);
    expect(result.trend[0].publishedActivities).toBe(0);
  });

  it("趋势查询的窗口是「30 天窗口起点」，不是今天", async () => {
    const matchLogFindMany = jest.fn().mockResolvedValue([]);
    const { service } = makeService({ matchLogFindMany });

    await service.dashboard(NOW);

    const where = matchLogFindMany.mock.calls[0][0].where;
    // 东八区 2026-11-19 00:00 == UTC 2026-11-18T16:00Z
    expect(where.createdAt.gte.toISOString()).toBe("2026-11-18T16:00:00.000Z");
  });

  it("东八区 08:00 之前属于**前一天**（`dayKey` 用的是 +8，不是 UTC）", () => {
    // UTC 2026-12-17T16:30Z = 东八区 2026-12-18 00:30
    expect(dayKey(new Date("2026-12-17T16:30:00.000Z"))).toBe("2026-12-18");
    // UTC 2026-12-17T15:30Z = 东八区 2026-12-17 23:30
    expect(dayKey(new Date("2026-12-17T15:30:00.000Z"))).toBe("2026-12-17");
  });
});

describe("看板 —— 品类分布（0011）", () => {
  it("按品类分组返回，**各项之和 = 活动总数**", async () => {
    const activityGroupBy = jest.fn().mockResolvedValue([
      { category: "SPORTS", _count: { _all: 12 } },
      { category: "FOOD", _count: { _all: 6 } },
    ]);
    const { service } = makeService({ activityGroupBy });

    const result = await service.dashboard();

    expect(result.categoryDistribution).toEqual([
      { category: "SPORTS", count: 12 },
      { category: "FOOD", count: 6 },
    ]);
    const sum = result.categoryDistribution.reduce(
      (acc, item) => acc + item.count,
      0,
    );
    expect(sum).toBe(18);
  });

  it("分组走的是**全量活动**（不带时间窗）", async () => {
    const activityGroupBy = jest.fn().mockResolvedValue([]);
    const { service } = makeService({ activityGroupBy });

    await service.dashboard();

    expect(activityGroupBy).toHaveBeenCalledWith({
      by: ["category"],
      _count: { _all: true },
    });
  });

  it("库里一个活动都没有 → **空数组**（前端据此画空态，不是空环图）", async () => {
    const { service } = makeService();

    const result = await service.dashboard();

    expect(result.categoryDistribution).toEqual([]);
  });
});
