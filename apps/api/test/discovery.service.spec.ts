import { DiscoveryService } from "../src/modules/discovery/discovery.service";
import { DiscoveryRateLimiter } from "../src/modules/discovery/rate-limit.service";
import { RetrievalService } from "../src/modules/discovery/retrieval/retrieval.service";
import type { ActivityRow as RetrievalActivityRow } from "../src/modules/discovery/retrieval/retrieval.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { StorageService } from "../src/modules/storage/storage.service";
import { AiServiceClient } from "../src/common/ai/ai-service.client";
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
    coverKey: null,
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
    endsAt: new Date(Date.now() + 3 * 24 * 3600 * 1000 + 120 * 60_000),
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
  userFindUnique: jest.Mock;
  fetchMock: jest.Mock;
  matchLogCreate: jest.Mock;
}

function makeService(options?: {
  coldStartThreshold?: number;
  activities?: RetrievalActivityRow[];
  limited?: boolean;
  /** 产品默认城市（回落用） */
  defaultCityCode?: string;
  /** 用户常住城市（null = 用户没填） */
  homeCityCode?: string | null;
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
    if (key === "app.defaultCityCode")
      return options?.defaultCityCode ?? "310000";
    if (key === "app.aiServiceUrl") return "http://localhost:8765";
    if (key === "app.aiServiceApiKey") return "";
    return undefined;
  });
  const findMany = jest.fn().mockResolvedValue([fullRow("a")]);

  const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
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
    // 理由端点：像真的 AI 服务那样，**每个候选都给一条理由**
    const body = JSON.parse(String(init?.body ?? "{}"));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        reasons: (body.candidates ?? []).map((c: { activity_id: string }) => ({
          activity_id: c.activity_id,
          reason: "理由",
        })),
        summary: "为你找到以下匹配的活动",
        degraded: false,
      }),
    };
  });
  (globalThis as { fetch?: unknown }).fetch = fetchMock;

  const matchLogCreate = jest.fn();
  // 用户常住城市（0004a 落地的 User.homeCityCode）—— 默认 null = 回落产品默认城市
  const userFindUnique = jest
    .fn()
    .mockResolvedValue({ homeCityCode: options?.homeCityCode ?? null });
  const service = new DiscoveryService(
    { get: configGet } as unknown as ConfigService,
    {
      activity: { findMany },
      matchLog: { create: matchLogCreate },
      user: { findUnique: userFindUnique },
    } as unknown as PrismaService,
    { retrieve } as unknown as RetrievalService,
    { check: rateLimitCheck } as unknown as DiscoveryRateLimiter,
    // 封面图公开地址前缀（匹配结果里的封面图地址由它 + 对象 key 现算）
    {
      publicBaseUrl: "http://localhost:9000/citybuddy",
    } as unknown as StorageService,
    // AI 服务客户端（与合规判定、帮写共用同一个 HTTP 客户端）
    new AiServiceClient({ get: configGet } as unknown as ConfigService),
  );

  return {
    service,
    retrieve,
    rateLimitCheck,
    configGet,
    findMany,
    fetchMock,
    matchLogCreate,
    userFindUnique,
  };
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

describe("DiscoveryService —— 请求级 AI 预算（QA 复检）", () => {
  it("预算耗尽后不再发起新的 AI 调用，并标记降级", async () => {
    // 规格「AI 响应超时」：系统在 5 秒后返回降级结果，而不是一直等待。
    // 之前 5 秒是**每次调用**各自的超时，而一次匹配要调三次 AI
    //（意图 → 向量化 → 理由）→ 上游挂死时总耗时 15 秒（实测 latencyMs=15069）。
    const h = makeService({ activities: [retrievalRow({ id: "a" })] });
    h.findMany.mockImplementation(
      async (args: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in ?? [];
        return ids.map((id) => fullRow(id));
      },
    );

    // 用可控时钟模拟「第一次调用就把预算耗光」
    let clock = Date.now();
    jest.spyOn(Date, "now").mockImplementation(() => clock);
    h.fetchMock.mockImplementation(async (url: string) => {
      clock += 6000; // 这一次调用花掉了 6 秒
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
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const res = await h.service.discover("user-1", { query: "找局" } as never);
    jest.restoreAllMocks();

    // 只调了一次 AI（意图提取）；向量化与理由生成都因预算耗尽被跳过
    expect(h.fetchMock).toHaveBeenCalledTimes(1);
    expect(res.degraded).toBe(true);
    // 理由仍然有 —— 走的是规则文案兜底
    expect(res.items[0].matchReason).toBeTruthy();
  });
});

describe("DiscoveryService —— 匹配日志（6.3）", () => {
  it("写入查询词、意图、三路排名、融合结果、降级标记与耗时", async () => {
    const h = makeService({ activities: [retrievalRow({ id: "a" })] });
    h.findMany.mockImplementation(
      async (args: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in ?? [];
        return ids.map((id) => fullRow(id));
      },
    );
    h.retrieve.mockResolvedValue({
      channels: { sparse: [{ id: "a", rank: 1, score: 1.2 }] },
      fused: [{ id: "a", rrfScore: 0.0163 }],
      activities: [retrievalRow({ id: "a" })],
      filteredOut: [],
    });

    await h.service.discover("user-1", { query: "找局" } as never);

    expect(h.matchLogCreate).toHaveBeenCalledTimes(1);
    const log = h.matchLogCreate.mock.calls[0][0].data;
    expect(log.query).toBe("找局");
    expect(log.userId).toBe("user-1");
    expect(log.intent).toMatchObject({ cityCode: "310000" });
    expect(log.recalls.channels.sparse[0]).toMatchObject({ id: "a", rank: 1 });
    expect(log.recalls.fused[0]).toMatchObject({ id: "a" });
    expect(typeof log.degraded).toBe("boolean");
    expect(typeof log.latencyMs).toBe("number");
  });
});

describe("DiscoveryService —— 理由白名单（5.2）", () => {
  it("模型给的全是候选外的 id 时，用规则文案补上，不留空理由", async () => {
    const h = makeService({ activities: [retrievalRow({ id: "a" })] });
    h.findMany.mockImplementation(
      async (args: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in ?? [];
        return ids.map((id) => fullRow(id));
      },
    );
    // 模型返回了候选外的 id —— 白名单会全部丢掉
    h.fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/discovery/reason")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            reasons: [{ activity_id: "ghost-id", reason: "编造的理由" }],
            summary: "",
            degraded: false,
          }),
        };
      }
      if (url.includes("/embedding")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ vectors: [[0.1]], dim: 1, model: "test" }),
        };
      }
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
    });

    const res = await h.service.discover("user-1", { query: "找局" } as never);

    expect(res.items[0].matchReason).toBeTruthy();
    expect(res.items[0].matchReason).not.toContain("编造的理由");
    // 理由走了规则文案 = 降级
    expect(res.degraded).toBe(true);
  });
});

describe("DiscoveryService —— 行政区划取值非法（规格「区域取值非法」）", () => {
  it("丢弃该区约束、只按城市过滤", async () => {
    const h = makeService({ activities: [retrievalRow({ id: "a" })] });
    h.findMany.mockImplementation(
      async (args: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in ?? [];
        return ids.map((id) => fullRow(id));
      },
    );
    // 模型给了一个不在行政区划字典里的区
    h.fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/discovery/intent")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            intent: {
              categories: [],
              category_mode: "all",
              district: "不存在区",
              budget_cents: null,
              earliest_hour: null,
              latest_hour: null,
            },
            source: "llm",
            degraded: false,
          }),
        };
      }
      if (url.includes("/embedding")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ vectors: [[0.1]], dim: 1, model: "test" }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ reasons: [], summary: "", degraded: false }),
      };
    });

    const res = await h.service.discover("user-1", {
      query: "不存在区的羽毛球",
    } as never);

    // 该区约束被丢弃（不拿自由文本去比对库里）
    expect(res.intent.districtCode).toBeUndefined();
    expect(res.intent.district).toBeUndefined();
    // 城市维度仍在
    expect(res.intent.cityCode).toBe("310000");
  });
});

describe("DiscoveryService —— 用户常住城市（0004a）", () => {
  it("用户有常住城市 → 结构过滤按常住城市收窄", async () => {
    const h = makeService({
      defaultCityCode: "310100",
      homeCityCode: "310000",
    });
    const result = await h.service.discover("user-1", { query: "想找人玩" });
    expect(result.intent.cityCode).toBe("310000");
  });

  it("用户没填常住城市 → 回落产品默认城市", async () => {
    const h = makeService({
      defaultCityCode: "310100",
      homeCityCode: null,
    });
    const result = await h.service.discover("user-1", { query: "想找人玩" });
    expect(result.intent.cityCode).toBe("310100");
  });

  it("意图识别不到城市时 → 用用户的常住城市（本期字典里只有上海）", async () => {
    const h = makeService({
      defaultCityCode: "310100",
      homeCityCode: "310000",
    });
    const result = await h.service.discover("user-1", { query: "杭州的饭局" });
    expect(result.intent.cityCode).toBe("310000");
  });

  it("匿名调用（没有 userId）→ 回落产品默认城市，不查库", async () => {
    const h = makeService({ defaultCityCode: "310100" });
    const result = await h.service.discover(undefined, { query: "想找人玩" });
    expect(result.intent.cityCode).toBe("310100");
    expect(h.userFindUnique).not.toHaveBeenCalled();
  });

  it("查用户失败不影响匹配（回落默认城市）", async () => {
    const h = makeService({ defaultCityCode: "310100" });
    h.userFindUnique.mockRejectedValue(new Error("db 挂了"));
    const result = await h.service.discover("user-1", { query: "想找人玩" });
    expect(result.intent.cityCode).toBe("310100");
  });
});

describe("DiscoveryService —— ⚠️ 区名白名单按城市取（0012）", () => {
  /** 让 `knownDistricts` 的查询按 `where.cityCode` 返回对应城市的区名。 */
  function districtsByCity(h: Harness, byCity: Record<string, string[]>) {
    h.findMany.mockImplementation(
      async (args: {
        where?: { cityCode?: string; id?: { in?: string[] } };
      }) => {
        // 检索后按 id 取活动 —— 与区划白名单无关
        if (args?.where?.id?.in) {
          return args.where.id.in.map((id) => fullRow(id));
        }
        const cityCode = args?.where?.cityCode ?? "";
        return (byCity[cityCode] ?? []).map((district) => ({ district }));
      },
    );
  }

  it("发给 AI 的 known_districts 只含用户所在城市的区名", async () => {
    const h = makeService({ homeCityCode: "310000" });
    districtsByCity(h, {
      "310000": ["浦东", "静安"],
      "330100": ["滨江", "西湖"],
    });

    await h.service.discover("user-1", { query: "找局" });

    // ⚠️ **白名单里不能有杭州的区名** —— 否则 AI 可能返回「滨江」，
    // 而用户的 cityCode 是上海 ⇒ 上海的活动被全滤掉。
    const intentCall = h.fetchMock.mock.calls.find((c) =>
      String(c[0]).includes("/discovery/intent"),
    );
    expect(intentCall).toBeDefined();
    const body = JSON.parse(String(intentCall?.[1]?.body ?? "{}"));
    expect(body.known_districts).toEqual(["浦东", "静安"]);
  });

  it("杭州用户的白名单里是杭州的区名", async () => {
    const h = makeService({ homeCityCode: "330100" });
    districtsByCity(h, {
      "310000": ["浦东", "静安"],
      "330100": ["滨江", "西湖"],
    });

    await h.service.discover("user-1", { query: "找局" });

    const intentCall = h.fetchMock.mock.calls.find((c) =>
      String(c[0]).includes("/discovery/intent"),
    );
    const body = JSON.parse(String(intentCall?.[1]?.body ?? "{}"));
    expect(body.known_districts).toEqual(["滨江", "西湖"]);
  });

  it("白名单查询本身按 cityCode 过滤（不把两座城的区混在一起查）", async () => {
    const h = makeService({ homeCityCode: "310000" });
    districtsByCity(h, { "310000": ["浦东"] });

    await h.service.discover("user-1", { query: "找局" });

    const whitelistCall = h.findMany.mock.calls.find(
      (c) => (c[0] as { where?: { cityCode?: string } })?.where?.cityCode,
    );
    expect(whitelistCall?.[0]).toMatchObject({ where: { cityCode: "310000" } });
  });
});

describe("DiscoveryService —— 调试台试跑（0010a）", () => {
  /** 一次「两路都有命中 + 有一条被排除 + 有一条走兜底」的检索结果（带 explain）。 */
  function explainable(h: Harness) {
    h.findMany.mockImplementation(
      async (args: { where?: { id?: { in?: string[] } } }) => {
        const ids = args?.where?.id?.in ?? [];
        return ids.map((id) => fullRow(id));
      },
    );
    h.retrieve.mockResolvedValue({
      channels: {
        sparse: [
          { id: "a", rank: 1, score: 3.2 },
          { id: "b", rank: 2, score: 1.1 },
        ],
        dense: [{ id: "b", rank: 1, score: 0.91 }],
      },
      fused: [
        { id: "b", rrfScore: 1 / 62 + 1 / 61 },
        { id: "a", rrfScore: 1 / 61 },
      ],
      activities: [retrievalRow({ id: "b" }), retrievalRow({ id: "a" })],
      filteredOut: [retrievalRow({ id: "x" })],
      excluded: [
        {
          activity: retrievalRow({
            id: "x",
            title: "超预算的局",
            feeCents: 12800,
          }),
          reasons: ["超出预算（人均 128 元 > 50 元）"],
        },
      ],
      fallback: [retrievalRow({ id: "c", title: "兜底的局" })],
      rrfK: 60,
      candidateCount: 3,
    });
  }

  it("试跑不写匹配日志、不调限流闸、不取用户上下文", async () => {
    const h = makeService({ limited: true, homeCityCode: "310100" });
    explainable(h);

    await h.service.debugRun("周末羽毛球", 10);

    expect(h.matchLogCreate).not.toHaveBeenCalled();
    expect(h.rateLimitCheck).not.toHaveBeenCalled();
    expect(h.userFindUnique).not.toHaveBeenCalled();
  });

  it("连续试跑不被限流拦成降级（限流额度是 C 端的，与调试台无关）", async () => {
    const h = makeService({ limited: true });
    explainable(h);

    const first = await h.service.debugRun("周末羽毛球", 10);
    const second = await h.service.debugRun("周末羽毛球", 10);

    expect(first.degradeReasons).not.toContain("intent");
    expect(second.degradeReasons).not.toContain("intent");
    expect(h.rateLimitCheck).not.toHaveBeenCalled();
  });

  it("返回可解释明细：各路命中与排名、融合分分解、被排除项及原因、兜底层、实际配置", async () => {
    const h = makeService();
    explainable(h);

    const res = await h.service.debugRun("周末羽毛球", 10);

    expect(res.query).toBe("周末羽毛球");
    expect(res.recall.candidateCount).toBe(3);
    expect(res.recall.channels.map((c) => c.channel)).toEqual([
      "sparse",
      "dense",
    ]);
    expect(res.recall.channels[0].hits[0]).toMatchObject({
      activityId: "a",
      rank: 1,
      score: 3.2,
    });
    expect(res.recall.excluded).toEqual([
      {
        activityId: "x",
        title: "超预算的局",
        reasons: ["超出预算（人均 128 元 > 50 元）"],
      },
    ]);
    expect(res.recall.fallback).toEqual([
      { activityId: "c", title: "兜底的局" },
    ]);
    expect(res.config).toEqual({ rrfK: 60, embeddingModel: "test" });

    // 融合分可由各路排名复算
    const b = res.fused.find((f) => f.activityId === "b");
    expect(b?.channelRanks).toEqual({ sparse: 2, dense: 1 });
    const sum = (b?.contributions ?? []).reduce((acc, c) => acc + c.term, 0);
    expect(sum).toBeCloseTo(b?.rrfScore ?? 0, 10);
    expect(res.fused.every((f) => f.fromFallback === false)).toBe(true);
  });

  it("检索层收到 explain=true（调试台要可解释信息）", async () => {
    const h = makeService();
    explainable(h);

    await h.service.debugRun("周末羽毛球", 10);

    expect(h.retrieve.mock.calls[0][2]).toMatchObject({ explain: true });
  });

  it("理由来源：AI 正常 → llm；AI 批内降级 → unknown；AI 不可用 → rules", async () => {
    // ① 正常
    const ok = makeService();
    explainable(ok);
    const okRes = await ok.service.debugRun("周末羽毛球", 10);
    expect(okRes.fused.map((f) => f.reasonSource)).toEqual(["llm", "llm"]);
    expect(okRes.degradeReasons).toEqual([]);

    // ② AI 服务说这一批降级了（它内部可能已逐条回退，API 层分不出来）
    const degraded = makeService();
    explainable(degraded);
    degraded.fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/discovery/reason")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            reasons: [
              { activity_id: "b", reason: "理由 b" },
              { activity_id: "a", reason: "理由 a" },
            ],
            summary: "",
            degraded: true,
          }),
        };
      }
      if (url.includes("/embedding")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ vectors: [[0.1]], dim: 1, model: "test" }),
        };
      }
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
    });
    const degradedRes = await degraded.service.debugRun("周末羽毛球", 10);
    expect(degradedRes.fused.map((f) => f.reasonSource)).toEqual([
      "unknown",
      "unknown",
    ]);
    expect(degradedRes.degradeReasons).toContain("reason");

    // ③ 理由端点直接挂 → API 侧规则文案
    const down = makeService();
    explainable(down);
    down.fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/discovery/reason")) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      if (url.includes("/embedding")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ vectors: [[0.1]], dim: 1, model: "test" }),
        };
      }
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
    });
    const downRes = await down.service.debugRun("周末羽毛球", 10);
    expect(downRes.fused.map((f) => f.reasonSource)).toEqual([
      "rules",
      "rules",
    ]);
    expect(downRes.degraded).toBe(true);
    expect(downRes.degradeReasons).toContain("reason");
  });

  it("向量化失败 → 稠密通道标为缺席并给出原因，整体标降级", async () => {
    const h = makeService();
    explainable(h);
    h.fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/embedding")) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      if (url.includes("/discovery/reason")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            reasons: [
              { activity_id: "b", reason: "理由 b" },
              { activity_id: "a", reason: "理由 a" },
            ],
            summary: "",
            degraded: false,
          }),
        };
      }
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
    });

    const res = await h.service.debugRun("周末羽毛球", 10);

    expect(res.degraded).toBe(true);
    expect(res.degradeReasons).toContain("embedding");
    const dense = res.recall.channels.find((c) => c.channel === "dense");
    expect(dense?.available).toBe(false);
    expect(dense?.unavailableReason).toBeTruthy();
    expect(res.config.embeddingModel).toBeNull();
  });

  it("没有满足条件的活动 → 空结果，仍然不写日志", async () => {
    const h = makeService();
    h.retrieve.mockResolvedValue({
      channels: { sparse: [], dense: [] },
      fused: [],
      activities: [],
      filteredOut: [],
      excluded: [],
      fallback: [],
      rrfK: 60,
      candidateCount: 0,
    });

    const res = await h.service.debugRun("想找人教我游泳", 10);

    expect(res.fused).toEqual([]);
    expect(res.recall.candidateCount).toBe(0);
    expect(h.matchLogCreate).not.toHaveBeenCalled();
  });
});
