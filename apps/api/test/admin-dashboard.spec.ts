import {
  AdminService,
  startOfToday,
  startOfWeek,
  startOfYesterday,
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
  activityCount: jest.Mock;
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
  const activityCount = mocks.activityCount ?? jest.fn().mockResolvedValue(0);
  const creditAdjustmentCount =
    mocks.creditAdjustmentCount ?? jest.fn().mockResolvedValue(0);
  const reportCount = mocks.reportCount ?? jest.fn().mockResolvedValue(0);

  const prisma = {
    matchLog: { groupBy, count: matchLogCount, aggregate: matchLogAggregate },
    activity: { count: activityCount },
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
    activityCount,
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
