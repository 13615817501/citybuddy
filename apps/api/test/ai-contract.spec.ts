/**
 * AI 服务间契约的解析与映射。
 *
 * 这里测的是**契约本身**：AI 服务返回什么形状、API 怎么落到内部形状。
 *
 * 重点覆盖两类事故：
 * 1. 形状漂移（camelCase / 缺字段）必须**抛错**，不能静默丢约束；
 * 2. 理由是数组不是 map —— 之前按 map 解析，结果 `Object.entries` 拿到的是
 *    数组下标，所有理由全部丢失，而且没有任何报错。
 */

import {
  parseAiEmbeddingResponse,
  parseAiIntentResponse,
  parseAiReasonResponse,
  toIntent,
  toReasonMap,
} from "../src/modules/discovery/ai-contract";

/** AI 服务实际返回的意图响应（实测形状）。 */
const INTENT_RESPONSE = {
  intent: {
    categories: ["sports"],
    category_mode: "all",
    district: "浦东",
    budget_cents: 5000,
    earliest_hour: 18,
    latest_hour: null,
  },
  source: "llm",
  degraded: false,
};

describe("parseAiIntentResponse", () => {
  it("解析 snake_case 的意图响应", () => {
    const parsed = parseAiIntentResponse(INTENT_RESPONSE);

    expect(parsed.intent.categories).toEqual(["sports"]);
    expect(parsed.intent.category_mode).toBe("all");
    expect(parsed.intent.district).toBe("浦东");
    expect(parsed.intent.budget_cents).toBe(5000);
    expect(parsed.intent.earliest_hour).toBe(18);
    expect(parsed.intent.latest_hour).toBeNull();
    expect(parsed.source).toBe("llm");
    expect(parsed.degraded).toBe(false);
  });

  it("缺少约束字段时抛错，而不是当成空值", () => {
    const drifted = {
      ...INTENT_RESPONSE,
      intent: { ...INTENT_RESPONSE.intent, budget_cents: undefined },
    };
    delete (drifted.intent as Record<string, unknown>).budget_cents;

    expect(() => parseAiIntentResponse(drifted)).toThrow(/budget_cents/);
  });

  it("camelCase 的旧形状会被识别为契约漂移", () => {
    // 这正是之前线上静默失效的形状：字段名对不上，预算与时段全丢
    const legacy = {
      intent: {
        categories: ["sports"],
        district: "浦东",
        budgetCents: 5000,
        earliestHour: 18,
      },
      source: "llm",
      degraded: false,
    };

    expect(() => parseAiIntentResponse(legacy)).toThrow();
  });

  it("非对象响应抛错", () => {
    expect(() => parseAiIntentResponse(null)).toThrow();
    expect(() => parseAiIntentResponse("boom")).toThrow();
  });
});

describe("toIntent", () => {
  it("类别转大写（库里是大写枚举）", () => {
    const parsed = parseAiIntentResponse({
      ...INTENT_RESPONSE,
      intent: { ...INTENT_RESPONSE.intent, categories: ["sports", "food"] },
    });

    const intent = toIntent(parsed.intent);

    expect(intent.categories).toEqual(["SPORTS", "FOOD"]);
    expect(intent.categoryMode).toBe("all");
    expect(intent.district).toBe("浦东");
    expect(intent.budgetCents).toBe(5000);
    expect(intent.earliestHour).toBe(18);
    expect(intent.latestHour).toBeUndefined();
  });

  it("null 约束不落到 Intent 上（不是 0 也不是 undefined 值）", () => {
    const parsed = parseAiIntentResponse({
      ...INTENT_RESPONSE,
      intent: {
        ...INTENT_RESPONSE.intent,
        district: null,
        budget_cents: null,
        earliest_hour: null,
      },
    });

    const intent = toIntent(parsed.intent);

    expect(intent.district).toBeUndefined();
    expect(intent.budgetCents).toBeUndefined();
    expect(intent.earliestHour).toBeUndefined();
  });

  it("预算是 0（免费）时保留，不当成没识别到", () => {
    const parsed = parseAiIntentResponse({
      ...INTENT_RESPONSE,
      intent: { ...INTENT_RESPONSE.intent, budget_cents: 0 },
    });

    expect(toIntent(parsed.intent).budgetCents).toBe(0);
  });

  it("category_mode=any 被保留", () => {
    const parsed = parseAiIntentResponse({
      ...INTENT_RESPONSE,
      intent: { ...INTENT_RESPONSE.intent, category_mode: "any" },
    });

    expect(toIntent(parsed.intent).categoryMode).toBe("any");
  });

  it("⚠️ 区名只在给定城市内解析（0012）—— 与规则路径同一个函数", () => {
    const parsed = parseAiIntentResponse({
      ...INTENT_RESPONSE,
      intent: { ...INTENT_RESPONSE.intent, district: "滨江" },
    });

    // 杭州用户 → 解析成杭州滨江
    expect(toIntent(parsed.intent, "330100").districtCode).toBe("330108");
    // ⚠️ **上海用户 → 解析不到**（上海没有「滨江」这个行政区）：
    // 若这里解析成 330108 而 cityCode 是 310000，
    // 结构过滤「城市 + 区域」同时生效 ⇒ **上海的活动被全部滤掉**。
    const shanghai = toIntent(parsed.intent, "310000");
    expect(shanghai.districtCode).toBeUndefined();
    expect(shanghai.district).toBeUndefined();
    // 城市维度不受影响 —— 仍然只按上海过滤
    expect(shanghai.cityCode).toBe("310000");
  });
});

describe("parseAiReasonResponse", () => {
  it("解析数组形状的理由", () => {
    const parsed = parseAiReasonResponse({
      reasons: [
        { activity_id: "a1", reason: "浦东的周六滨江羽毛球新手局" },
        { activity_id: "a2", reason: "静安的周日下午徒步" },
      ],
      summary: "为你找到 2 个匹配的活动",
      degraded: false,
    });

    expect(parsed.reasons).toHaveLength(2);
    expect(parsed.reasons[0].activity_id).toBe("a1");
    expect(parsed.summary).toBe("为你找到 2 个匹配的活动");
  });

  it("单条理由字段不对只跳过那一条", () => {
    const parsed = parseAiReasonResponse({
      reasons: [
        { activity_id: "a1", reason: "正常理由" },
        { activity_id: "a2" },
        { reason: "没有 id" },
        "垃圾数据",
      ],
      summary: "",
      degraded: false,
    });

    expect(parsed.reasons).toEqual([{ activity_id: "a1", reason: "正常理由" }]);
  });

  it("reasons 不是数组时降级为空列表，不抛错", () => {
    const parsed = parseAiReasonResponse({
      reasons: { a1: "旧形状的 map" },
      summary: "",
      degraded: false,
    });

    expect(parsed.reasons).toEqual([]);
  });
});

describe("toReasonMap", () => {
  it("数组转成 activityId -> 理由 的 map", () => {
    const { reasons, unknownIds } = toReasonMap(
      [
        { activity_id: "a1", reason: "理由一" },
        { activity_id: "a2", reason: "理由二" },
      ],
      new Set(["a1", "a2"]),
    );

    expect(reasons).toEqual({ a1: "理由一", a2: "理由二" });
    expect(unknownIds).toEqual([]);
  });

  it("候选外的理由被丢弃并被报出来", () => {
    const { reasons, unknownIds } = toReasonMap(
      [
        { activity_id: "a1", reason: "合法理由" },
        { activity_id: "ghost", reason: "臆造的活动" },
      ],
      new Set(["a1"]),
    );

    expect(reasons).toEqual({ a1: "合法理由" });
    expect(unknownIds).toEqual(["ghost"]);
  });
});

describe("parseAiEmbeddingResponse", () => {
  it("解析向量", () => {
    const parsed = parseAiEmbeddingResponse({
      vectors: [
        [0.1, 0.2],
        [0.3, 0.4],
      ],
      dim: 2,
      model: "text-embedding-v3",
    });

    expect(parsed.vectors).toEqual([
      [0.1, 0.2],
      [0.3, 0.4],
    ]);
    expect(parsed.dim).toBe(2);
    expect(parsed.model).toBe("text-embedding-v3");
  });

  it("缺字段抛错", () => {
    expect(() => parseAiEmbeddingResponse({ vectors: [[0.1]] })).toThrow();
  });
});
