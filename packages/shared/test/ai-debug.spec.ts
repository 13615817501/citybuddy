import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AiDebugChannelSchema,
  AiDebugEvalSnapshotSchema,
  AiDebugExcludedSchema,
  AiDebugFusedItemSchema,
  AiDebugIntentSchema,
  AiDebugRunRequestSchema,
  AiDebugRunResponseSchema,
} from "../src/contracts/ai-debug";

/**
 * 设计稿 B06 画了、但检索链路里**不存在**的维度。
 *
 * 这份名单是「不显示」红线的机械守卫：契约里没有这些字段，
 * 前端就没有「必须编一个数字填上去」的压力。
 *
 * 匹配方式是对**键名**做大小写不敏感的子串匹配 —— 将来有人加字段时，
 * 哪怕换了写法（`distanceKm` / `geoAnchor` / `confidence`）也会被这条挡住。
 */
const DESIGN_ONLY_KEY_PATTERNS = [
  /confidence/i, // 意图置信度 0.994
  /subcategory/i, // 细分类目
  /tagid/i, // 「映射库标签 #108」
  /geoanchor/i, // 地标坐标 / 半径
  /coords?$/i,
  /radius/i,
  /distance/i, // 距离 km
  /vibes?/i, // 社交氛围倾向
  /creditchannel/i, // 独立的信用加权通道
  /tagmatch/i, // 标签命中 3/3
  /moderation/i, // 敏感词拦截率 / 合规校验
  /sensitive/i,
  /hnsw/i, // 向量库索引类型
  /index(type)?$/i,
  /p99/i, // 链路 P99 耗时
  /qps/i, // 并行吞吐量
  /prompttokens/i,
  /outputtokens/i,
];

/**
 * 递归收集一个 Zod 形状里的全部键名。
 *
 * 必须下钻进**数组元素**（`fused` / `channels` / `strategies` 的每一项都是对象）
 * 与**包装层**（`nullable` / `optional` / `default`），否则守卫会漏掉
 * `channelRanks` 这类藏在数组项里的键 —— 下面那条「防空转」断言就是为这个存在的。
 */
function collectKeys(schema: unknown): string[] {
  if (schema instanceof z.ZodObject) return collectKeys(schema.shape);
  if (schema instanceof z.ZodArray) return collectKeys(schema.element);
  if (schema instanceof z.ZodNullable || schema instanceof z.ZodOptional) {
    return collectKeys(schema.unwrap());
  }
  if (schema instanceof z.ZodDefault) {
    return collectKeys(schema.removeDefault());
  }
  if (schema && typeof schema === "object" && !Array.isArray(schema)) {
    return Object.entries(schema as Record<string, unknown>).flatMap(
      ([key, value]) => [key, ...collectKeys(value)],
    );
  }
  return [];
}

const baseIntent = {
  categories: ["SPORTS"],
  categoryMode: "all" as const,
  cityCode: "310000",
  district: "徐汇",
  districtCode: "310104",
  budgetCents: 5000,
  earliestHour: null,
  latestHour: null,
  source: "llm" as const,
};

const baseFusedItem = {
  activityId: "00000000-0000-4000-8000-000000000004",
  title: "【滨江周六】新手友好羽毛球2小时",
  category: "SPORTS",
  district: "徐汇",
  feeCents: 4500,
  scheduledAt: "2030-05-17T10:00:00.000Z",
  capacity: 6,
  enrolledCount: 3,
  isOfficial: false,
  hostCreditScore: 96,
  channelRanks: { sparse: 1, dense: 2 },
  rrfScore: 1 / 61 + 1 / 62,
  contributions: [
    { channel: "sparse" as const, rank: 1, term: 1 / 61 },
    { channel: "dense" as const, rank: 2, term: 1 / 62 },
  ],
  tieBreak: { applied: false, enrolledCount: 3, hostCreditScore: 96 },
  matchScore: 100,
  reason: "人均 45 元，在预算内",
  reasonSource: "llm" as const,
  fromFallback: false,
};

const baseResponse = {
  query: "周末滨江羽毛球，50元以内",
  intent: baseIntent,
  recall: {
    channels: [
      {
        channel: "sparse" as const,
        available: true,
        unavailableReason: null,
        hits: [
          {
            activityId: "00000000-0000-4000-8000-000000000004",
            title: "【滨江周六】新手友好羽毛球2小时",
            rank: 1,
            score: 3.21,
          },
        ],
      },
      {
        channel: "dense" as const,
        available: false,
        unavailableReason: "查询向量化失败",
        hits: [],
      },
    ],
    candidateCount: 4,
    excluded: [
      {
        activityId: "00000000-0000-4000-8000-000000000009",
        title: "滨江绿地周末网球",
        reasons: ["超出预算（人均 75 元 > 50 元）"],
      },
    ],
    fallback: [],
  },
  fused: [baseFusedItem],
  degraded: true,
  degradeReasons: ["embedding" as const],
  coldStart: false,
  latencyMs: 812,
  config: { rrfK: 60, embeddingModel: null },
};

describe("AiDebugRunRequestSchema", () => {
  it("limit 缺省时是 10", () => {
    expect(AiDebugRunRequestSchema.parse({ query: "周末羽毛球" }).limit).toBe(
      10,
    );
  });

  it("拒绝空 query 与超过 200 字的 query（与 C 端 /discovery 同口径）", () => {
    expect(() => AiDebugRunRequestSchema.parse({ query: "" })).toThrow();
    expect(() =>
      AiDebugRunRequestSchema.parse({ query: "长".repeat(201) }),
    ).toThrow();
    expect(
      AiDebugRunRequestSchema.parse({ query: "长".repeat(200) }).query.length,
    ).toBe(200);
  });

  it("limit 只接受 1–50 的整数", () => {
    expect(() =>
      AiDebugRunRequestSchema.parse({ query: "x", limit: 0 }),
    ).toThrow();
    expect(() =>
      AiDebugRunRequestSchema.parse({ query: "x", limit: 51 }),
    ).toThrow();
    expect(() =>
      AiDebugRunRequestSchema.parse({ query: "x", limit: 2.5 }),
    ).toThrow();
  });
});

describe("AiDebugRunResponseSchema", () => {
  it("接受一份完整的试跑响应", () => {
    const parsed = AiDebugRunResponseSchema.parse(baseResponse);
    expect(parsed.intent.budgetCents).toBe(5000);
    expect(parsed.recall.channels).toHaveLength(2);
    expect(parsed.fused[0].reasonSource).toBe("llm");
    expect(parsed.config.rrfK).toBe(60);
  });

  it("没有任何满足条件的活动是合法状态（fused 为空数组）", () => {
    const parsed = AiDebugRunResponseSchema.parse({
      ...baseResponse,
      fused: [],
    });
    expect(parsed.fused).toEqual([]);
  });

  it("未识别到的意图维度是 null（字段恒定存在，前端据此不渲染）", () => {
    const parsed = AiDebugIntentSchema.parse({
      ...baseIntent,
      district: null,
      districtCode: null,
      budgetCents: null,
      earliestHour: null,
      latestHour: null,
      categories: [],
    });
    expect(parsed.budgetCents).toBeNull();
    expect(parsed.district).toBeNull();
  });

  it("必填字段缺失时 parse 失败（不是静默补默认值）", () => {
    const { intent: _intent, ...withoutIntent } = baseResponse;
    expect(() => AiDebugRunResponseSchema.parse(withoutIntent)).toThrow();

    const { rrfScore: _rrfScore, ...withoutScore } = baseFusedItem;
    expect(() => AiDebugFusedItemSchema.parse(withoutScore)).toThrow();

    const { reasons: _reasons, ...withoutReasons } =
      baseResponse.recall.excluded[0];
    expect(() => AiDebugExcludedSchema.parse(withoutReasons)).toThrow();
  });

  it("被排除的候选必须带至少一条原因", () => {
    expect(() =>
      AiDebugExcludedSchema.parse({
        activityId: "x",
        title: "y",
        reasons: [],
      }),
    ).toThrow();
  });

  it("通道缺席时 hits 恒为空、且带原因", () => {
    const parsed = AiDebugChannelSchema.parse({
      channel: "dense",
      available: false,
      unavailableReason: "查询向量化失败",
      hits: [],
    });
    expect(parsed.available).toBe(false);
    expect(parsed.hits).toEqual([]);
  });

  it("降级原因只接受三个已定义的枚举值", () => {
    expect(() =>
      AiDebugRunResponseSchema.parse({
        ...baseResponse,
        degradeReasons: ["rate_limit"],
      }),
    ).toThrow();
  });

  it("理由来源只接受 llm / rules / unknown（unknown = AI 服务该批已降级、逐条不可分）", () => {
    expect(
      AiDebugFusedItemSchema.parse({
        ...baseFusedItem,
        reasonSource: "unknown",
      }).reasonSource,
    ).toBe("unknown");
    expect(() =>
      AiDebugFusedItemSchema.parse({ ...baseFusedItem, reasonSource: "ai" }),
    ).toThrow();
  });

  it("匹配度限定在 0–100", () => {
    expect(() =>
      AiDebugFusedItemSchema.parse({ ...baseFusedItem, matchScore: 101 }),
    ).toThrow();
  });

  /**
   * ⚠️ 「不显示」红线的正向用法：契约里**不存在**设计稿独有的维度。
   *
   * 与 `official-activity.spec.ts` 里「契约里只存在算得出来的统计项」同一手法。
   */
  it("契约里不存在设计稿画了但链路里没有的维度", () => {
    const keys = [
      ...collectKeys(AiDebugRunResponseSchema),
      ...collectKeys(AiDebugEvalSnapshotSchema),
    ];
    const offenders = keys.filter((key) =>
      DESIGN_ONLY_KEY_PATTERNS.some((pattern) => pattern.test(key)),
    );
    expect(offenders).toEqual([]);

    // 防止上面那条**空转通过**（收集不到键时 offenders 恒为空）：
    // 先证明递归确实收集到了嵌套键，再谈「里面没有禁项」。
    expect(keys).toContain("budgetCents");
    expect(keys).toContain("rrfK");
    expect(keys).toContain("channelRanks");
    expect(keys).toContain("noMatchFalsePositive");
  });

  it("响应顶层只有这些键（多出来的键会被剥掉，不会透传给前端）", () => {
    const parsed = AiDebugRunResponseSchema.parse({
      ...baseResponse,
      confidence: 0.994,
      distanceKm: 2.1,
      p99LatencyMs: 512,
    }) as Record<string, unknown>;
    expect("confidence" in parsed).toBe(false);
    expect("distanceKm" in parsed).toBe(false);
    expect("p99LatencyMs" in parsed).toBe(false);
  });
});

describe("AiDebugEvalSnapshotSchema", () => {
  const snapshot = {
    date: "2026-11-15",
    intentMode: "llm" as const,
    sampleSize: 25,
    file: "2026-11-15-retrieval-llm-intent.json",
    strategies: [
      {
        strategy: "hybrid-all",
        avgRecall: 0.76,
        avgMrr: 0.643,
        avgNdcg: 0.708,
        noMatchFalsePositive: 10,
        totalFalsePositives: 47,
      },
    ],
  };

  it("接受一份评测快照", () => {
    expect(AiDebugEvalSnapshotSchema.parse(snapshot).sampleSize).toBe(25);
  });

  it("意图口径只接受 rules / llm（口径不明的快照不许进契约）", () => {
    expect(() =>
      AiDebugEvalSnapshotSchema.parse({ ...snapshot, intentMode: "unknown" }),
    ).toThrow();
  });

  it("缺日期或口径时 parse 失败（过期快照必须带日期展示）", () => {
    const { date: _date, ...withoutDate } = snapshot;
    expect(() => AiDebugEvalSnapshotSchema.parse(withoutDate)).toThrow();
  });
});
