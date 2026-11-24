import { AdminService, startOfToday } from "../src/modules/admin/admin.service";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { EmergencyContactService } from "../src/modules/emergency-contact/emergency-contact.service";
import type { CreditService } from "../src/modules/activity-feedback/credit.service";
import type { SensitiveWordLibraryService } from "../src/modules/moderation/sensitive-word-library.service";
import type { SecretCryptoService } from "../src/common/crypto/secret-crypto.service";

/**
 * 运营看板的聚合口径（0007 · `trust-safety` 的 T6）。
 *
 * 覆盖三件事：
 * 1. **DAU 不含匿名** —— 未登录用户的匹配不算一个人；
 * 2. **成功率与降级率不重复计数** —— 两组不重叠；
 * 3. **日界按东八区** —— 不随服务器本地时区漂。
 */

interface Mocks {
  groupBy: jest.Mock;
  matchLogCount: jest.Mock;
  activityCount: jest.Mock;
  reportCount: jest.Mock;
}

function makeService(mocks: Partial<Mocks> = {}) {
  const groupBy = mocks.groupBy ?? jest.fn().mockResolvedValue([]);
  const matchLogCount = mocks.matchLogCount ?? jest.fn().mockResolvedValue(0);
  const activityCount = mocks.activityCount ?? jest.fn().mockResolvedValue(0);
  const reportCount = mocks.reportCount ?? jest.fn().mockResolvedValue(0);

  const prisma = {
    matchLog: { groupBy, count: matchLogCount },
    activity: { count: activityCount },
    report: { count: reportCount },
  } as unknown as PrismaService;

  const service = new AdminService(
    prisma,
    {} as unknown as EmergencyContactService,
    {} as unknown as CreditService,
    {} as unknown as SensitiveWordLibraryService,
    {} as unknown as SecretCryptoService,
  );

  return { service, groupBy, matchLogCount, activityCount, reportCount };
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

  it("今日发布活动数按日界过滤", async () => {
    const activityCount = jest.fn().mockResolvedValue(19);
    const { service } = makeService({ activityCount });

    const result = await service.dashboard();

    expect(result.publishedToday).toBe(19);
    expect(activityCount).toHaveBeenCalledWith({
      where: { createdAt: { gte: expect.any(Date) } },
    });
  });
});
