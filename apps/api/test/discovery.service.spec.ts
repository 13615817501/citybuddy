import { DiscoveryService } from "../src/modules/discovery/discovery.service";
import { DiscoveryRateLimiter } from "../src/modules/discovery/rate-limit.service";
import { RetrievalService } from "../src/modules/discovery/retrieval/retrieval.service";
import type { ActivityRow as RetrievalActivityRow } from "../src/modules/discovery/retrieval/retrieval.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { ConfigService } from "@nestjs/config";

/**
 * DiscoveryService 的单测。
 *
 * 覆盖三件事：
 *   · 4.6 冷启动排序（阈值可配）
 *   · 6.1 一级降级（embedding 不可用 → degraded=true）
 *   · 6.4 限流（超限 → 走条件筛选 + degraded=true，不调 AI）
 */

/** 检索层的轻量投影行 */
function retrievalRow(
  overrides: Partial<RetrievalActivityRow> & { id: string },
): RetrievalActivityRow {
  return {
    title: "活动",
    description: "",
    category: "SPORTS",
    tags: [],
    city: "上海",
    district: "浦东",
    cityCode: "310000",
    districtCode: "310115",
    feeCents: 0,
    capacity: 10,
    enrolledCount: 0,
    scheduledAt: new Date(Date.now() + 3 * 24 * 3600 * 1000),
    status: "OPEN",
    isOfficial: false,
    hostCreditScore: 60,
    ...overrides,
  };
}

/** 完整活动行（响应要的是这个形状） */
function fullRow(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    hostId: "host-1",
    host: { nickname: "团长", creditScore: 60 },
    isOfficial: false,
    title: `活动 ${id}`,
    coverUrl: null,
    description: "",
    category: "SPORTS",
    tags: [],
    city: "上海",
    district: "浦东",
    cityCode: "310000",
    districtCode: "310115",
    address: null,
    latitude: 31.23,
    longitude: 121.47,
    scheduledAt: new Date(Date.now() + 3 * 24 * 3600 * 1000),
    durationMinutes: 120,
    capacity: 10,
    enrolledCount: 0,
    feeMode: "FREE",
    feeCents: null,
    status: "OPEN",
    aiSummary: null,
    createdAt: new Date(),
    ...overrides,
  };
}

interface Harness {
  service: DiscoveryService;
  retrieve: jest.Mock;
  rateLimitCheck: jest.Mock;
  configGet: jest.Mock;
  findMany: jest.Mock;
  fetchMock: jest.Mock;
}

function makeService(options?: {
  coldStartThreshold?: number;
  activities?: RetrievalActivityRow[];
  limited?: boolean;
}): Harness {
  const retrieve = jest.fn().mockResolvedValue({
    channels: { sparse: [] },
    fused: [],
    activities: options?.activities ?? [],
    filteredOut: [],
  });
  const rateLimitCheck = jest.fn().mockReturnValue({
    limited: options?.limited ?? false,
    exempt: false,
    limit: 10,
    used: 0,
    remaining: 10,
    reason: "under-limit",
  });
  const configGet = jest.fn((key: string) => {
    if (key === "app.discoveryColdStartThreshold") {
      return options?.coldStartThreshold ?? 5;
    }
    if (key === "app.defaultCityCode") return "310000";
    if (key === "app.aiServiceUrl") return "http://localhost:8765";
    if (key === "app.aiServiceApiKey") return "";
    return undefined;
  });
  const findMany = jest.fn().mockResolvedValue([fullRow("a")]);

  const fetchMock = jest.fn(async (url: string) => {
    if (url.includes("/embedding")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ vectors: [[0.1, 0.2]], dim: 2, model: "test" }),
      };
    }
    if (url.includes("/discovery/intent")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          intent: {
            categories: [],
            category_mode: "all",
            district: null,
            budget_cents: null,
            earliest_hour: null,
            latest_hour: null,
          },
          source: "llm",
          degraded: false,
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        reasons: [],
        summary: "为你找到以下匹配的活动",
        degraded: false,
      }),
    };
  });
  (globalThis as { fetch?: unknown }).fetch = fetchMock;

  const service = new DiscoveryService(
    { get: configGet } as unknown as ConfigService,
    {
      activity: { findMany },
      matchLog: { create: jest.fn() },
    } as unknown as PrismaService,
    { retrieve } as unknown as RetrievalService,
    { check: rateLimitCheck } as unknown as DiscoveryRateLimiter,
  );

  return { service, retrieve, rateLimitCheck, configGet, findMany, fetchMock };
}

describe("DiscoveryService —— 冷启动排序（4.6）", () => {
  it("候选不足阈值时：官方活动排在前面，同组按信用分降序", async () => {
    const activities = [
      retrievalRow({ id: "normal", isOfficial: false, hostCreditScore: 90 }),
      retrievalRow({ id: "official", isOfficial: true, hostCreditScore: 50 }),
      retrievalRow({ id: "official2", isOfficial: true, hostCreditScore: 80 }),
    ];
    const h = makeService({ activities });
    h.findMany.mockImplementation(
      async (args: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in ?? [];
        return ids.map((id) => fullRow(id));
      },
    );

    const res = await h.service.discover("user-1", { query: "找局" } as never);

    expect(res.coldStart).toBe(true);
    expect(res.items.map((i) => i.id)).toEqual([
      "official2",
      "official",
      "normal",
    ]);
  });

  it("候选充足时保持原排序，不施加官方优先规则", async () => {
    const activities = Array.from({ length: 8 }, (_, i) =>
      retrievalRow({
        id: `a${i}`,
        isOfficial: i === 7, // 官方活动排在最后 —— 原排序不动
        hostCreditScore: 50,
      }),
    );
    const h = makeService({ activities });
    h.findMany.mockImplementation(
      async (args: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in ?? [];
        return ids.map((id) => fullRow(id));
      },
    );

    const res = await h.service.discover("user-1", { query: "找局" } as never);

    expect(res.coldStart).toBe(false);
    expect(res.items.map((i) => i.id)).toEqual(activities.map((a) => a.id));
  });

  it("阈值可配：配成 3 时，4 个候选不再进入冷启动排序", async () => {
    const activities = Array.from({ length: 4 }, (_, i) =>
      retrievalRow({ id: `a${i}`, isOfficial: i === 3, hostCreditScore: 50 }),
    );
    const h = makeService({ activities, coldStartThreshold: 3 });
    h.findMany.mockImplementation(
      async (args: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in ?? [];
        return ids.map((id) => fullRow(id));
      },
    );

    const res = await h.service.discover("user-1", { query: "找局" } as never);

    expect(res.coldStart).toBe(false);
    expect(res.items.map((i) => i.id)).toEqual(activities.map((a) => a.id));
  });
});

describe("DiscoveryService —— 一级降级（6.1）", () => {
  it("embedding 不可用时标记 degraded=true，且稠密通道拿不到向量", async () => {
    const h = makeService({ activities: [retrievalRow({ id: "a" })] });
    h.fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/embedding")) {
        return { ok: false, status: 500, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          intent: { categories: [], category_mode: "all" },
          reasons: { a: "理由" },
          summary: "",
          degraded: false,
        }),
      };
    });
    h.findMany.mockImplementation(
      async (args: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in ?? [];
        return ids.map((id) => fullRow(id));
      },
    );

    const res = await h.service.discover("user-1", { query: "找局" } as never);

    expect(res.degraded).toBe(true);
    // 稠密通道仍在通道列表里，但拿不到查询向量 —— 它只能空转
    const call = h.retrieve.mock.calls[0][2];
    expect(call.channels).toEqual(["sparse", "dense"]);
    expect(call.queryVector).toBeNull();
  });

  it("embedding 与 LLM 都正常时不标记降级", async () => {
    const h = makeService({ activities: [retrievalRow({ id: "a" })] });
    h.findMany.mockImplementation(
      async (args: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in ?? [];
        return ids.map((id) => fullRow(id));
      },
    );

    const res = await h.service.discover("user-1", { query: "找局" } as never);

    expect(res.degraded).toBe(false);
  });
});

describe("DiscoveryService —— 限流（6.4）", () => {
  it("超限时不调用 AI，只走条件筛选，并标记 degraded=true", async () => {
    const h = makeService({
      activities: [retrievalRow({ id: "a" })],
      limited: true,
    });
    h.findMany.mockImplementation(
      async (args: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in ?? [];
        return ids.map((id) => fullRow(id));
      },
    );

    const res = await h.service.discover("user-1", { query: "找局" } as never);

    expect(res.degraded).toBe(true);
    // 一次 AI 调用都没有
    expect(h.fetchMock).not.toHaveBeenCalled();
    // 只走结构通道
    const call = h.retrieve.mock.calls[0][2];
    expect(call.structuredOnly).toBe(true);
  });

  it("未超限时正常调用 AI", async () => {
    const h = makeService({ activities: [retrievalRow({ id: "a" })] });
    h.findMany.mockImplementation(
      async (args: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in ?? [];
        return ids.map((id) => fullRow(id));
      },
    );

    const res = await h.service.discover("user-1", { query: "找局" } as never);

    expect(res.degraded).toBe(false);
    expect(h.fetchMock).toHaveBeenCalled();
  });

  it("限流判定带上用户角色（运营号走白名单）", async () => {
    const h = makeService({ activities: [] });

    await h.service.discover("user-1", { query: "找局" } as never, [
      "operator",
    ]);

    expect(h.rateLimitCheck).toHaveBeenCalledWith("user-1", ["operator"]);
  });
});
