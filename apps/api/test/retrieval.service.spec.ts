import { RetrievalService } from "../src/modules/discovery/retrieval/retrieval.service";
import type { Intent } from "../src/modules/discovery/retrieval/intent";
import type { ActivityRow } from "../src/modules/discovery/retrieval/retrieval.service";

/**
 * RetrievalService 的单测。
 *
 * 用 mock 的 PrismaService —— 单测不该连数据库。
 */

interface MockActivity {
  id: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
  city: string;
  district: string | null;
  /** 行政区划代码（GB/T 2260）—— 结构过滤比的是它，不是中文名 */
  cityCode: string | null;
  districtCode: string | null;
  feeCents: number | null;
  capacity: number;
  enrolledCount: number;
  scheduledAt: Date;
  status: string;
  isOfficial: boolean;
  host: { id: string; creditScore: number };
}

function activity(
  overrides: Partial<MockActivity> & { id: string },
): MockActivity {
  return {
    title: "活动",
    description: "",
    category: "SPORTS",
    tags: [],
    city: "上海",
    district: null,
    cityCode: "310000",
    districtCode: null,
    feeCents: 0,
    capacity: 10,
    enrolledCount: 0,
    scheduledAt: new Date(Date.now() + 3 * 24 * 3600 * 1000),
    status: "OPEN",
    isOfficial: false,
    host: { id: "host-1", creditScore: 60 },
    ...overrides,
  };
}

const FUTURE = new Date(Date.now() + 3 * 24 * 3600 * 1000);
const NIGHT = new Date(Date.now() + 3 * 24 * 3600 * 1000);
NIGHT.setHours(20, 0, 0, 0);
const MORNING = new Date(Date.now() + 3 * 24 * 3600 * 1000);
MORNING.setHours(9, 0, 0, 0);

function makeService(
  activities: MockActivity[],
  options: {
    /** 当前有效的人工纠偏（用户 id → 调整后的信用分） */
    creditOverrides?: Array<{
      userId: string;
      score: number;
      expiresAt: Date;
      revokedAt?: Date | null;
    }>;
  } = {},
): RetrievalService {
  const prisma = {
    activity: {
      findMany: jest.fn().mockResolvedValue(activities),
    },
    creditAdjustment: {
      findMany: jest.fn().mockResolvedValue(options.creditOverrides ?? []),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  return new RetrievalService(prisma as never);
}

const emptyIntent: Intent = { categories: [] };

describe("RetrievalService —— 结构过滤", () => {
  it("过滤掉已结束与已满员的活动", async () => {
    const service = makeService([
      activity({ id: "open", title: "开放的活动" }),
      activity({ id: "done", title: "结束的活动", status: "COMPLETED" }),
      activity({ id: "full", title: "满员的活动", status: "FULL" }),
      activity({ id: "offline", title: "下架的活动", status: "OFFLINE" }),
    ]);

    const res = await service.retrieve("活动", emptyIntent, {
      channels: ["sparse"],
      applyFilter: false,
    });
    const ids = res.activities.map((a) => a.id);

    expect(ids).toContain("open");
    expect(ids).not.toContain("done");
    expect(ids).not.toContain("offline");
  });

  it("预算过滤生效（硬上限）", async () => {
    const service = makeService([
      activity({ id: "cheap", title: "便宜的局", feeCents: 3000 }),
      activity({ id: "pricey", title: "贵的局", feeCents: 12800 }),
    ]);

    const res = await service.retrieve("局", {
      categories: [],
      budgetCents: 5000,
    });
    const ids = res.activities.map((a) => a.id);

    expect(ids).toContain("cheap");
    expect(ids).not.toContain("pricey");
  });

  it("过滤后为空时返回空集而非全量", async () => {
    const service = makeService([
      activity({ id: "a", title: "甲", feeCents: 9900 }),
      activity({ id: "b", title: "乙", feeCents: 9900 }),
    ]);

    const res = await service.retrieve("局", {
      categories: [],
      budgetCents: 100,
    });

    expect(res.activities).toHaveLength(0);
  });

  it("区域过滤生效（比的是行政区划编码，不是中文名）", async () => {
    const service = makeService([
      activity({
        id: "ja",
        title: "静安的局",
        district: "静安",
        districtCode: "310106",
      }),
      activity({
        id: "pd",
        title: "浦东的局",
        district: "浦东",
        districtCode: "310115",
      }),
    ]);

    const res = await service.retrieve("局", {
      categories: [],
      districtCode: "310106",
    });

    expect(res.activities.map((a) => a.id)).toEqual(["ja"]);
  });

  it("中文名写法不同但编码相同，仍然命中", async () => {
    // 这正是编码化的意义：「浦东新区」与「浦东」是同一个区，
    // 用自由文本比对就会漏配。
    const service = makeService([
      activity({
        id: "pd",
        title: "浦东的局",
        district: "浦东新区",
        districtCode: "310115",
      }),
    ]);

    const res = await service.retrieve("局", {
      categories: [],
      districtCode: "310115",
    });

    expect(res.activities.map((a) => a.id)).toEqual(["pd"]);
  });

  it("城市是必选维度：城市编码不同的活动被排除", async () => {
    const service = makeService([
      activity({ id: "sh", title: "上海的局", cityCode: "310000" }),
      activity({ id: "sz", title: "别的城市的局", cityCode: "320500" }),
    ]);

    // structuredOnly：只走结构过滤，直接验过滤本身
    const res = await service.retrieve(
      "局",
      { categories: [], cityCode: "310000" },
      { structuredOnly: true },
    );

    expect(res.activities.map((a) => a.id)).toEqual(["sh"]);
  });

  it("意图里没带城市时兜底到默认城市，而不是不过滤", async () => {
    const service = makeService([
      activity({ id: "sh", title: "上海的局", cityCode: "310000" }),
      activity({ id: "sz", title: "别的城市的局", cityCode: "320500" }),
    ]);

    const res = await service.retrieve(
      "局",
      { categories: [] },
      { structuredOnly: true },
    );

    expect(res.activities.map((a) => a.id)).toEqual(["sh"]);
  });

  it("类别是 AND 语义：需同时满足多个类别", async () => {
    const service = makeService([
      activity({ id: "food", title: "饭局", category: "FOOD" }),
      activity({
        id: "game",
        title: "剧本杀",
        category: "BOARDGAME",
        tags: ["桌游"],
      }),
    ]);

    const res = await service.retrieve("局", {
      categories: ["FOOD", "BOARDGAME"],
      categoryMode: "all",
    });

    expect(res.activities).toHaveLength(0);
  });

  it("类别是 OR 语义：任一满足即可", async () => {
    const service = makeService([
      activity({ id: "food", title: "饭局", category: "FOOD" }),
      activity({
        id: "game",
        title: "剧本杀",
        category: "BOARDGAME",
        tags: ["桌游"],
      }),
    ]);

    const res = await service.retrieve("局", {
      categories: ["FOOD", "BOARDGAME"],
      categoryMode: "any",
    });

    expect(res.activities.map((a) => a.id).sort()).toEqual(["food", "game"]);
  });

  it("tags 命中类别关键词也算满足该类别", async () => {
    const service = makeService([
      activity({
        id: "game",
        title: "静安剧本杀",
        category: "BOARDGAME",
        tags: ["剧本杀", "桌游"],
      }),
    ]);

    const res = await service.retrieve("局", {
      categories: ["BOARDGAME"],
      categoryMode: "all",
    });

    expect(res.activities.map((a) => a.id)).toEqual(["game"]);
  });

  it("时段过滤按一天中的小时比较，与具体日期无关", async () => {
    const service = makeService([
      activity({ id: "night", title: "夜场的局", scheduledAt: NIGHT }),
      activity({ id: "morning", title: "早场的局", scheduledAt: MORNING }),
    ]);

    const nightRes = await service.retrieve("局", {
      categories: [],
      earliestHour: 18,
    });
    expect(nightRes.activities.map((a) => a.id)).toEqual(["night"]);

    const dayRes = await service.retrieve("局", {
      categories: [],
      latestHour: 17,
    });
    expect(dayRes.activities.map((a) => a.id)).toEqual(["morning"]);
  });
});

describe("RetrievalService —— RRF 融合", () => {
  it("融合排序符合手算结果：score = Σ 1/(60 + rank)", async () => {
    // 构造两路排名互换的情形：
    //   a：稀疏第 1、稠密第 2  -> 1/61 + 1/62
    //   b：稀疏第 2、稠密第 1  -> 1/62 + 1/61
    // RRF 的性质：排名互换后两者分数相同 —— 这正是「只看排名不看分数」的体现。
    const service = makeService([
      activity({ id: "a", title: "羽毛球主题活动" }),
      activity({ id: "b", title: "羽毛球主题活动" }),
    ]);

    // 稠密通道：b 第 1、a 第 2
    (
      service as never as { prisma: { $queryRaw: jest.Mock } }
    ).prisma.$queryRaw = jest.fn().mockResolvedValue([
      { id: "b", distance: 0.1 },
      { id: "a", distance: 0.2 },
    ]);

    const res = await service.retrieve("羽毛球", emptyIntent, {
      channels: ["sparse", "dense"],
      queryVector: [0.1, 0.2, 0.3],
      applyFilter: false,
    });

    const byId = new Map(res.fused.map((f) => [f.id, f.rrfScore]));
    const expected = 1 / 61 + 1 / 62;
    expect(byId.get("a")).toBeCloseTo(expected, 10);
    expect(byId.get("b")).toBeCloseTo(expected, 10);
  });

  it("两路都命中的活动排在只被一路命中的前面", async () => {
    const service = makeService([
      activity({ id: "both", title: "羽毛球局" }),
      activity({ id: "sparseOnly", title: "羽毛球相关但不在稠密结果里" }),
    ]);

    (
      service as never as { prisma: { $queryRaw: jest.Mock } }
    ).prisma.$queryRaw = jest
      .fn()
      .mockResolvedValue([{ id: "both", distance: 0.1 }]);

    const res = await service.retrieve("羽毛球", emptyIntent, {
      channels: ["sparse", "dense"],
      queryVector: [0.1, 0.2, 0.3],
      applyFilter: false,
    });

    expect(res.fused[0].id).toBe("both");
  });

  it("没有向量时稠密通道为空，融合只靠稀疏通道", async () => {
    const service = makeService([activity({ id: "a", title: "羽毛球活动" })]);

    const res = await service.retrieve("羽毛球", emptyIntent, {
      channels: ["sparse", "dense"],
      queryVector: null,
      applyFilter: false,
    });

    expect(res.channels.dense).toEqual([]);
    expect(res.activities.map((a) => a.id)).toEqual(["a"]);
  });
});

describe("RetrievalService —— 兜底层", () => {
  it("过滤有区分度时，兜底层保留通过过滤但未被命中的活动", async () => {
    const service = makeService([
      activity({ id: "hit", title: "羽毛球局", category: "SPORTS" }),
      activity({ id: "miss", title: "篮球局", category: "SPORTS" }),
      activity({ id: "other", title: "饭局", category: "FOOD" }),
    ]);

    const res = await service.retrieve("羽毛球", {
      categories: ["SPORTS"],
      categoryMode: "all",
    });

    const ids = res.activities.map((a) => a.id);
    expect(ids).toContain("miss"); // 通过了结构过滤
    expect(ids).not.toContain("other"); // 没通过结构过滤
  });

  it("过滤无区分度时，不启用兜底层（避免无解 query 变成满屏结果）", async () => {
    const service = makeService([
      activity({ id: "a", title: "完全无关的活动" }),
      activity({ id: "b", title: "也不相关" }),
    ]);

    const res = await service.retrieve("想找人一起滑雪", emptyIntent);

    expect(res.activities).toHaveLength(0);
  });
});

describe("RetrievalService —— 纯结构对照组", () => {
  it("只返回通过过滤的活动", async () => {
    const later = new Date(Date.now() + 5 * 24 * 3600 * 1000);
    const service = makeService([
      activity({ id: "later", title: "晚的局", scheduledAt: later }),
      activity({ id: "sooner", title: "早的局", scheduledAt: FUTURE }),
    ]);

    const res = await service.retrieve(
      "局",
      { categories: ["SPORTS"] },
      {
        structuredOnly: true,
      },
    );

    expect(res.activities.map((a) => a.id)).toContain("sooner");
    expect(res.activities.map((a) => a.id)).toContain("later");
  });
});

describe("RetrievalService —— 稠密通道（4.1）", () => {
  it("按余弦相似度排序返回命中集合", async () => {
    const service = makeService([
      activity({ id: "near", title: "羽毛球局" }),
      activity({ id: "far", title: "羽毛球局" }),
    ]);

    // 余弦距离越小越相似
    (
      service as never as { prisma: { $queryRaw: jest.Mock } }
    ).prisma.$queryRaw = jest.fn().mockResolvedValue([
      { id: "far", distance: 0.4 },
      { id: "near", distance: 0.1 },
    ]);

    const res = await service.retrieve("羽毛球", emptyIntent, {
      channels: ["dense"],
      queryVector: [0.1, 0.2, 0.3],
      applyFilter: false,
    });

    expect(res.channels.dense.map((h) => h.id)).toEqual(["near", "far"]);
    expect(res.channels.dense[0].score).toBeCloseTo(0.9, 5);
    expect(res.channels.dense[1].score).toBeCloseTo(0.6, 5);
  });

  it("结构过滤的候选集之外的活动不进入稠密通道", async () => {
    const service = makeService([
      activity({ id: "in", title: "羽毛球局", category: "SPORTS" }),
      activity({ id: "out", title: "饭局", category: "FOOD" }),
    ]);

    (
      service as never as { prisma: { $queryRaw: jest.Mock } }
    ).prisma.$queryRaw = jest.fn().mockResolvedValue([
      { id: "in", distance: 0.2 },
      { id: "out", distance: 0.1 }, // 更相似，但被结构过滤排除
    ]);

    const res = await service.retrieve(
      "羽毛球",
      {
        categories: ["SPORTS"],
        categoryMode: "all",
      },
      {
        channels: ["dense"],
        queryVector: [0.1, 0.2, 0.3],
      },
    );

    expect(res.channels.dense.map((h) => h.id)).toEqual(["in"]);
  });

  it("没有查询向量时稠密通道为空（不是「弱」，是「没测」）", async () => {
    const service = makeService([activity({ id: "a", title: "羽毛球局" })]);

    const res = await service.retrieve("羽毛球", emptyIntent, {
      channels: ["dense"],
      queryVector: null,
      applyFilter: false,
    });

    expect(res.channels.dense).toEqual([]);
  });
});

describe("RetrievalService —— 同分重排（4.5）", () => {
  /**
   * 构造一个**同分**场景：
   *   x 只被稀疏通道命中，排名第 1 → 1/61
   *   y 只被稠密通道命中，排名第 1 → 1/61
   * 两者 RRF 分数完全相等，先后就由重排信号决定。
   */
  function tieSetup(options: {
    xEnrolled: number;
    yEnrolled: number;
    xCredit: number;
    yCredit: number;
  }) {
    const service = makeService([
      activity({
        id: "x",
        title: "羽毛球新手局",
        enrolledCount: options.xEnrolled,
        host: { id: "host-x", creditScore: options.xCredit },
      }),
      activity({
        id: "y",
        title: "咖啡品鉴局",
        enrolledCount: options.yEnrolled,
        host: { id: "host-y", creditScore: options.yCredit },
      }),
    ]);
    (
      service as never as { prisma: { $queryRaw: jest.Mock } }
    ).prisma.$queryRaw = jest
      .fn()
      .mockResolvedValue([{ id: "y", distance: 0.1 }]);
    return service;
  }

  it("同分时报名人数多的排前面", async () => {
    const service = tieSetup({
      xEnrolled: 3,
      yEnrolled: 9,
      xCredit: 90,
      yCredit: 50,
    });

    const res = await service.retrieve("羽毛球", emptyIntent, {
      channels: ["sparse", "dense"],
      queryVector: [0.1, 0.2, 0.3],
      applyFilter: false,
    });

    expect(res.fused[0].id).toBe("y");
  });

  it("同分且报名人数相同时，局长信用分高的排前面", async () => {
    const service = tieSetup({
      xEnrolled: 5,
      yEnrolled: 5,
      xCredit: 90,
      yCredit: 50,
    });

    const res = await service.retrieve("羽毛球", emptyIntent, {
      channels: ["sparse", "dense"],
      queryVector: [0.1, 0.2, 0.3],
      applyFilter: false,
    });

    expect(res.fused[0].id).toBe("x");
  });
});

describe("RetrievalService —— 结构通道内部排序（4.7）", () => {
  it("结构通道不再按插入顺序排 —— 报名人数多的排前面", async () => {
    const later = new Date(Date.now() + 5 * 24 * 3600 * 1000);
    const service = makeService([
      // 先插入的反而热度低 —— 插入顺序与排序无关
      activity({
        id: "cold",
        title: "冷清的局",
        enrolledCount: 1,
        scheduledAt: FUTURE,
      }),
      activity({
        id: "hot",
        title: "热门的局",
        enrolledCount: 9,
        scheduledAt: later,
      }),
    ]);

    const res = await service.retrieve(
      "局",
      { categories: ["SPORTS"] },
      { structuredOnly: true },
    );

    expect(res.activities.map((a) => a.id)).toEqual(["hot", "cold"]);
    expect(res.channels.structured?.map((h) => h.id)).toEqual(["hot", "cold"]);
  });

  it("热度相同时按局长信用分降序", async () => {
    const service = makeService([
      activity({
        id: "lowCredit",
        title: "低信用分的局",
        enrolledCount: 5,
        host: { id: "host-a", creditScore: 50 },
      }),
      activity({
        id: "highCredit",
        title: "高信用分的局",
        enrolledCount: 5,
        host: { id: "host-b", creditScore: 90 },
      }),
    ]);

    const res = await service.retrieve(
      "局",
      { categories: ["SPORTS"] },
      { structuredOnly: true },
    );

    expect(res.activities.map((a) => a.id)).toEqual([
      "highCredit",
      "lowCredit",
    ]);
  });

  it("**人工纠偏在有效期内也参与排序**（闭环：运营纠偏了，排序要知道）", async () => {
    const service = makeService(
      [
        activity({
          id: "plain",
          title: "没被调整过的局",
          enrolledCount: 5,
          host: { id: "host-plain", creditScore: 60 },
        }),
        activity({
          id: "adjusted",
          title: "被人工上调过的局",
          enrolledCount: 5,
          host: { id: "host-adjusted", creditScore: 60 },
        }),
      ],
      {
        creditOverrides: [
          {
            userId: "host-adjusted",
            score: 95,
            expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
          },
        ],
      },
    );

    const res = await service.retrieve(
      "局",
      { categories: ["SPORTS"] },
      { structuredOnly: true },
    );

    expect(res.activities.map((a) => a.id)).toEqual(["adjusted", "plain"]);
  });

  it("**人工纠偏已过期 → 排序回到自动算分**（不需要定时任务去撤销）", async () => {
    const service = makeService(
      [
        activity({
          id: "plain",
          title: "没被调整过的局",
          enrolledCount: 5,
          host: { id: "host-plain", creditScore: 60 },
        }),
        activity({
          id: "adjusted",
          title: "调整已过期的局",
          enrolledCount: 5,
          host: { id: "host-adjusted", creditScore: 60 },
        }),
      ],
      {
        creditOverrides: [
          {
            userId: "host-adjusted",
            score: 95,
            expiresAt: new Date(Date.now() - 24 * 3600 * 1000),
          },
        ],
      },
    );

    const res = await service.retrieve(
      "局",
      { categories: ["SPORTS"] },
      { structuredOnly: true },
    );

    // 两者自动分相同 → 靠稳定顺序（插入顺序）兜底，不再被过期调整影响
    expect(res.activities.map((a) => a.id)).toEqual(["plain", "adjusted"]);
  });
});

describe("RetrievalService —— 宽泛 query（规格「描述过于宽泛」）", () => {
  it("什么都没说的 query 返回候选活动，而不是空列表", async () => {
    const service = makeService([
      activity({ id: "a", title: "羽毛球局", enrolledCount: 3 }),
      activity({ id: "b", title: "咖啡局", enrolledCount: 8 }),
    ]);

    const res = await service.retrieve("想找人玩", emptyIntent);

    // 规格：系统仍返回若干候选活动，不因信息不足而报错
    expect(res.activities.length).toBeGreaterThan(0);
    expect(res.activities.map((x) => x.id)).toEqual(["b", "a"]);
  });

  it("点名了具体活动但库里没有的 query 仍返回空（无解判定不被宽泛规则破坏）", async () => {
    const service = makeService([
      activity({ id: "a", title: "羽毛球局" }),
      activity({ id: "b", title: "咖啡局" }),
    ]);

    // 「想找人教我游泳」—— 规则版提取不出类别，但用户点名了游泳
    const res = await service.retrieve("想找人教我游泳", emptyIntent);

    expect(res.activities).toHaveLength(0);
  });

  it("「想找人一起滑雪」同样是具体请求 → 空", async () => {
    const service = makeService([activity({ id: "a", title: "羽毛球局" })]);

    const res = await service.retrieve("想找人一起滑雪", emptyIntent);

    expect(res.activities).toHaveLength(0);
  });
});

describe("RetrievalService —— 排除原因旁路（0010a）", () => {
  /** 拿到私有方法做一致性对照（与上面拿 prisma 的手法相同）。必须绑定 `this`。 */
  function internals(service: RetrievalService) {
    const self = service as never as {
      isVisible: (a: unknown) => boolean;
      satisfiesIntent: (a: unknown, intent: Intent) => boolean;
    };
    return {
      isVisible: (a: unknown) => self.isVisible(a),
      satisfiesIntent: (a: unknown, intent: Intent) =>
        self.satisfiesIntent(a, intent),
    };
  }

  /** mock 行 → 检索层的行形状（补上 `hostCreditScore` 投影字段）。 */
  function row(overrides: Partial<MockActivity> & { id: string }): ActivityRow {
    const mock = activity(overrides);
    return {
      ...mock,
      hostCreditScore: mock.host.creditScore,
    };
  }

  /**
   * ⚠️ **旁路与主干的一致性** —— `exclusionReasons()` 是把主干判定再实现了一遍
   * （用户裁决：不动主干），所以两份实现可能漂移。这条用一批构造活动把两者逐条对上：
   * 「旁路说没被排除」必须恒等于「主干说通过」。
   */
  it("旁路为空 ≡ 主干判定通过（两份实现不漂移）", () => {
    const service = makeService([]);
    const { isVisible, satisfiesIntent } = internals(service);

    const rows = [
      row({ id: "open", title: "开放的局", feeCents: 3000 }),
      row({ id: "full", title: "满员的局", status: "FULL" }),
      row({ id: "done", title: "结束的局", status: "COMPLETED" }),
      row({
        id: "past",
        title: "过去的局",
        scheduledAt: new Date(Date.now() - 24 * 3600 * 1000),
      }),
      row({ id: "pricey", title: "贵的局", feeCents: 12800 }),
      row({
        id: "pd",
        title: "浦东的局",
        district: "浦东",
        districtCode: "310115",
      }),
      row({ id: "sz", title: "别的城市", cityCode: "320500" }),
      row({
        id: "game",
        title: "静安剧本杀",
        category: "BOARDGAME",
        tags: ["桌游"],
        scheduledAt: NIGHT,
      }),
      row({ id: "morning", title: "早场", scheduledAt: MORNING }),
    ];

    const intents: Intent[] = [
      { categories: [] },
      { categories: [], budgetCents: 5000 },
      { categories: ["SPORTS"], categoryMode: "all" },
      { categories: ["SPORTS", "BOARDGAME"], categoryMode: "any" },
      { categories: [], districtCode: "310106", district: "静安" },
      { categories: [], cityCode: "310000" },
      { categories: [], earliestHour: 18 },
      { categories: [], latestHour: 17 },
      { categories: [], dateFrom: "2000-01-01", dateTo: "2000-01-02" },
    ];

    for (const intent of intents) {
      for (const item of rows) {
        const mainline = isVisible(item) && satisfiesIntent(item, intent);
        const sideChannel = service.exclusionReasons(item, intent).length === 0;
        expect({ id: item.id, intent, sideChannel }).toEqual({
          id: item.id,
          intent,
          sideChannel: mainline,
        });
      }
    }
  });

  it("给出具体原因：满员 / 时间已过 / 超预算 / 区域不符 / 类别不符", () => {
    const service = makeService([]);
    const intent: Intent = {
      categories: ["SPORTS"],
      categoryMode: "all",
      districtCode: "310106",
      district: "静安",
      budgetCents: 5000,
    };

    expect(
      service.exclusionReasons(row({ id: "a", status: "FULL" }), intent),
    ).toContain("已满员");
    expect(
      service.exclusionReasons(
        row({
          id: "b",
          scheduledAt: new Date(Date.now() - 3600 * 1000),
        }),
        intent,
      ),
    ).toContain("时间已过");
    expect(
      service.exclusionReasons(
        row({ id: "c", feeCents: 12800, districtCode: "310106" }),
        intent,
      ),
    ).toContain("超出预算（人均 128 元 > 50 元）");
    expect(
      service.exclusionReasons(
        row({ id: "d", districtCode: "310115" }),
        intent,
      ),
    ).toContain("区域不符（需要 静安）");
    expect(
      service.exclusionReasons(
        row({ id: "e", category: "FOOD", districtCode: "310106" }),
        intent,
      ),
    ).toContain("类别不符（需要全部满足：SPORTS）");
  });

  it("不施加意图约束时只给可见性原因（评测对照组口径）", () => {
    const service = makeService([]);
    const reasons = service.exclusionReasons(
      row({ id: "a", feeCents: 12800, status: "FULL" }),
      { categories: [], budgetCents: 100 },
      { applyIntent: false },
    );
    expect(reasons).toEqual(["已满员"]);
  });
});

describe("RetrievalService —— explain 选项（0010a）", () => {
  it("缺省不返回 explain 字段（返回形状与开关存在之前一致）", async () => {
    const service = makeService([
      activity({ id: "a", title: "羽毛球局", category: "SPORTS" }),
      activity({ id: "b", title: "饭局", category: "FOOD" }),
    ]);

    const res = await service.retrieve("羽毛球", { categories: ["SPORTS"] });

    expect("excluded" in res).toBe(false);
    expect("fallback" in res).toBe(false);
    expect("rrfK" in res).toBe(false);
    expect(Object.keys(res).sort()).toEqual([
      "activities",
      "channels",
      "filteredOut",
      "fused",
    ]);
  });

  it("explain=true 返回被排除项及原因、兜底层与 rrfK", async () => {
    const service = makeService([
      activity({ id: "hit", title: "羽毛球局", category: "SPORTS" }),
      activity({ id: "miss", title: "篮球局", category: "SPORTS" }),
      activity({ id: "other", title: "饭局", category: "FOOD" }),
      activity({ id: "full", title: "满员的羽毛球局", status: "FULL" }),
    ]);

    const res = await service.retrieve(
      "羽毛球",
      { categories: ["SPORTS"], categoryMode: "all" },
      { explain: true },
    );

    expect(res.rrfK).toBe(60);
    expect(res.excluded?.map((e) => e.activity.id).sort()).toEqual([
      "full",
      "other",
    ]);
    expect(
      res.excluded?.find((e) => e.activity.id === "full")?.reasons,
    ).toContain("已满员");
    expect(
      res.excluded?.find((e) => e.activity.id === "other")?.reasons,
    ).toContain("类别不符（需要全部满足：SPORTS）");
    // 「篮球局」通过了结构过滤但没被任何通道命中 → 兜底层
    expect(res.fallback?.map((a) => a.id)).toEqual(["miss"]);
  });

  it("explain 不改变排序与候选集（只多给信息）", async () => {
    const rows = [
      activity({ id: "hit", title: "羽毛球局", category: "SPORTS" }),
      activity({ id: "miss", title: "篮球局", category: "SPORTS" }),
      activity({ id: "other", title: "饭局", category: "FOOD" }),
    ];
    const intent: Intent = { categories: ["SPORTS"], categoryMode: "all" };

    const plain = await makeService(rows).retrieve("羽毛球", intent);
    const explained = await makeService(rows).retrieve("羽毛球", intent, {
      explain: true,
    });

    expect(explained.activities.map((a) => a.id)).toEqual(
      plain.activities.map((a) => a.id),
    );
    expect(explained.fused).toEqual(plain.fused);
    expect(explained.channels).toEqual(plain.channels);
    expect(explained.filteredOut).toEqual(plain.filteredOut);
  });
});

describe("RetrievalService —— 满员活动不进推荐", () => {
  it("status=FULL 的活动被排除在推荐结果之外", async () => {
    const service = makeService([
      activity({ id: "open", title: "开放的活动" }),
      activity({ id: "full", title: "已满员的局", status: "FULL" }),
    ]);

    const res = await service.retrieve("活动", emptyIntent, {
      channels: ["sparse"],
      applyFilter: false,
    });
    const ids = res.activities.map((a) => a.id);

    expect(ids).toContain("open");
    expect(ids).not.toContain("full");
  });

  it("结构通道（降级路径）同样排除满员活动", async () => {
    const service = makeService([
      activity({ id: "open", title: "开放的活动" }),
      activity({ id: "full", title: "已满员的局", status: "FULL" }),
    ]);

    const res = await service.retrieve(
      "活动",
      { categories: ["SPORTS"] },
      { structuredOnly: true },
    );

    expect(res.activities.map((a) => a.id)).toEqual(["open"]);
  });
});
