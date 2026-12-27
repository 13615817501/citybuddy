import { Test } from "@nestjs/testing";
import { ActivityRepository } from "../src/modules/activity/activity.repository";
import { PrismaService } from "../src/prisma/prisma.service";

/**
 * Repository 层的单测。
 *
 * 关注两件在 Service 层看不见的事：
 *   1. 广场列表的 where 里**真的带了结束时刻过滤**（已结束的活动不进列表）；
 *   2. 创建活动时**真的写了 ends_at**（状态不落库，但时刻要落库）。
 */
describe("ActivityRepository", () => {
  let repository: ActivityRepository;

  const findMany = jest.fn();
  const count = jest.fn();
  const create = jest.fn();

  const prisma = {
    activity: { findMany, count, create },
    // 列表与总数在同一个事务里查 —— 这里只关心传进去的查询条件
    $transaction: jest.fn((queries: unknown[]) => Promise.all(queries)),
  } as unknown as PrismaService;

  beforeEach(async () => {
    jest.resetAllMocks();
    // resetAllMocks 会把 jest.fn 的实现一起清掉 —— 这里重新装回去
    (prisma.$transaction as unknown as jest.Mock).mockImplementation(
      (queries: unknown[]) => Promise.all(queries),
    );
    findMany.mockResolvedValue([]);
    count.mockResolvedValue(0);
    create.mockResolvedValue({ id: "activity-1" });

    const moduleRef = await Test.createTestingModule({
      providers: [
        ActivityRepository,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    repository = moduleRef.get(ActivityRepository);
  });

  it("广场列表按结束时刻过滤：where 里要带 endsAt > now", async () => {
    await repository.findMany({ page: 1, pageSize: 20 });

    const args = findMany.mock.calls[0][0] as {
      where: { endsAt?: { gt: Date }; status?: { in: string[] } };
    };
    expect(args.where.endsAt).toBeDefined();
    expect(args.where.endsAt?.gt).toBeInstanceOf(Date);
    // 只留「可报名」的状态：OPEN / FULL
    expect(args.where.status?.in).toEqual(["OPEN", "FULL"]);
  });

  it("创建活动时写入 ends_at = scheduled_at + duration_minutes", async () => {
    const scheduledAt = new Date("2026-12-01T09:00:00Z");

    await repository.create(
      "host-1",
      {
        title: "周末爬山",
        category: "outdoor" as never,
        city: "上海",
        // ⚠️ 活动区域与团长联系方式是发局必填（0013）
        district: "浦东",
        hostContactPhone: "13800138000",
        latitude: 31.23,
        longitude: 121.47,
        scheduledAt: scheduledAt.toISOString(),
        durationMinutes: 120,
        capacity: 8,
      },
      { key: null, url: null },
    );

    const args = create.mock.calls[0][0] as {
      data: { endsAt: Date; scheduledAt: Date; durationMinutes: number };
    };
    expect(args.data.endsAt.getTime()).toBe(
      args.data.scheduledAt.getTime() + 120 * 60_000,
    );
  });

  it("创建活动时写入 cover_key 与派生的 cover_url", async () => {
    const coverKey =
      "activities/2026/11/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed.jpg";

    await repository.create(
      "host-1",
      {
        title: "周末爬山",
        category: "outdoor" as never,
        city: "上海",
        // ⚠️ 活动区域与团长联系方式是发局必填（0013）
        district: "浦东",
        hostContactPhone: "13800138000",
        latitude: 31.23,
        longitude: 121.47,
        scheduledAt: new Date("2026-12-01T09:00:00Z").toISOString(),
        durationMinutes: 120,
        capacity: 8,
      },
      {
        key: coverKey,
        url: `http://localhost:9000/citybuddy/${coverKey}`,
      },
    );

    const args = create.mock.calls[0][0] as {
      data: { coverKey: string | null; coverUrl: string | null };
    };
    expect(args.data.coverKey).toBe(coverKey);
    expect(args.data.coverUrl).toBe(
      `http://localhost:9000/citybuddy/${coverKey}`,
    );
  });

  it("「我发起的」**含已取消的活动** —— where 里**不再**排除 CANCELLED", async () => {
    /**
     * ⚠️ **2026-12-27 改（0019）** ——
     * 之前这里带 `status: { not: "CANCELLED" }` ⇒
     * 用户取消后**刷新一次**，那一行就**凭空消失**（像被系统删了）。
     * ⇒ 现在保留它，让列表显示「已取消」+ 给一条「重新发起」的出路。
     *
     * ⚠️ **口径核对**：`hostedCount`（成局次数）**自己**带
     * `status != 'CANCELLED'`（在 `user.service.ts` 里）⇒ **不受影响**。
     */
    await repository.findHostedByMe("host-1");

    const args = findMany.mock.calls[0][0] as {
      where: { hostId?: string; status?: unknown };
    };
    expect(args.where.hostId).toBe("host-1");
    // ⚠️ **不再有 status 过滤** ⇒ 已取消的会出现在列表里
    expect(args.where.status).toBeUndefined();
  });
});
