import { buildMatchReasons } from "../src/modules/discovery/retrieval/match-reasons";

/**
 * **结构化匹配理由**的护栏。
 *
 * ⚠️ **三条红线**（这里全钉住）：
 *   1. **理由里不出现公里数** —— PRD 明写「理由中不出现公里数」，
 *      设计稿 C03 那条「距离您仅 1.5km」**违反 PRD**，不能照抄；
 *   2. **每个数值都能在候选数据里找到** —— 费用来自 `feeCents`，预算来自意图；
 *   3. **没有对应数据的行就不给** —— 不编。
 *
 * ⚠️ **「偏好吻合」只说能精确判定的**：
 * 用户的偏好细分标签是**固定的 13 个**（`新手包容/友好`），
 * 活动的 `tags` 是**用户自由填的**（`新手`）→ 两边做字符串精确相等几乎永远落空。
 */
describe("buildMatchReasons —— 结构化匹配理由", () => {
  const activity = {
    city: "上海",
    district: "浦东",
    address: "滨江大道 100 号 3 号场",
    category: "sports",
    description: "新手友好，包场地，装备可租。",
    feeMode: "AA",
    feeCents: 3800,
    tags: ["羽毛球", "新手", "周末"],
  };

  it("位置：同区就说同区", () => {
    const reasons = buildMatchReasons({
      activity,
      intent: { district: "浦东" },
    });
    expect(reasons[0]).toEqual({ type: "location", text: "浦东 · 同区" });
  });

  it("位置：跟用户关注的区不同 → 另一个区", () => {
    const reasons = buildMatchReasons({
      activity,
      intent: { district: "徐汇" },
    });
    expect(reasons[0]).toEqual({ type: "location", text: "浦东 · 另一个区" });
  });

  it("位置：意图里没有区域 → 只给区名", () => {
    const reasons = buildMatchReasons({ activity });
    expect(reasons[0]).toEqual({ type: "location", text: "浦东" });
  });

  it("位置：没有区 → 退到场地 → 再退到城市", () => {
    expect(
      buildMatchReasons({
        activity: { ...activity, district: null },
      })[0],
    ).toEqual({ type: "location", text: "滨江大道 100 号 3 号场" });
    expect(
      buildMatchReasons({
        activity: { ...activity, district: null, address: null },
      })[0],
    ).toEqual({ type: "location", text: "上海" });
  });

  it("费用：金额 + 与预算的比较", () => {
    const reasons = buildMatchReasons({
      activity,
      intent: { budgetCents: 5000 },
    });
    expect(reasons.find((r) => r.type === "cost")?.text).toBe(
      "人均约 ¥38，在你的 ¥50 预算内",
    );
  });

  it("费用：高于预算时明说", () => {
    const reasons = buildMatchReasons({
      activity,
      intent: { budgetCents: 3000 },
    });
    expect(reasons.find((r) => r.type === "cost")?.text).toBe(
      "人均约 ¥38，高于你设的 ¥30 预算",
    );
  });

  it("费用：没有预算 → 只给金额", () => {
    const reasons = buildMatchReasons({ activity });
    expect(reasons.find((r) => r.type === "cost")?.text).toBe("人均约 ¥38");
  });

  it("费用：免费的活动", () => {
    const reasons = buildMatchReasons({
      activity: { ...activity, feeMode: "FREE", feeCents: 0 },
    });
    expect(reasons.find((r) => r.type === "cost")?.text).toBe("免费");
  });

  it("偏好：「新手包容/友好」× 活动里有「新手」→ 对新手友好", () => {
    const reasons = buildMatchReasons({
      activity,
      preferenceSubTags: ["新手包容/友好"],
    });
    expect(reasons.find((r) => r.type === "preference")?.text).toBe(
      "对新手友好",
    );
  });

  it("偏好：活动说明里写了「新手」也算", () => {
    const reasons = buildMatchReasons({
      activity: { ...activity, tags: ["羽毛球"], description: "对新手很友好" },
      preferenceSubTags: ["新手包容/友好"],
    });
    expect(reasons.find((r) => r.type === "preference")?.text).toBe(
      "对新手友好",
    );
  });

  it("偏好：「AA制透明」× 活动是 AA 制 → AA制，费用透明", () => {
    const reasons = buildMatchReasons({
      activity,
      preferenceSubTags: ["AA制透明"],
    });
    expect(reasons.find((r) => r.type === "preference")?.text).toBe(
      "AA制，费用透明",
    );
  });

  it("偏好：类目吻合 → 这类活动你常找（**不带类目名** —— 映射表在前端）", () => {
    const reasons = buildMatchReasons({
      activity,
      preferenceTags: ["sports"],
    });
    const text = reasons.find((r) => r.type === "preference")?.text;
    expect(text).toBe("这类活动你常找");
    expect(text).not.toContain("运动");
  });

  it("偏好：都不吻合 → 只列活动标签", () => {
    const reasons = buildMatchReasons({
      activity,
      preferenceSubTags: ["工作日下班后"],
      preferenceTags: ["food"],
    });
    expect(reasons.find((r) => r.type === "preference")?.text).toBe(
      "活动标签：羽毛球 · 新手 · 周末",
    );
  });

  it("偏好：账号上没有偏好 → 只列活动标签", () => {
    const reasons = buildMatchReasons({ activity, preferenceSubTags: [] });
    expect(reasons.find((r) => r.type === "preference")?.text).toBe(
      "活动标签：羽毛球 · 新手 · 周末",
    );
  });

  it("**没有数据的行就不给**（不编）", () => {
    const reasons = buildMatchReasons({
      activity: {
        city: "",
        district: null,
        address: null,
        category: "other",
        description: "",
        feeMode: "FREE",
        feeCents: null,
        tags: [],
      },
    });
    // 位置没数据 → 不给；免费也是信息 → 给费用行；没标签 → 不给偏好行
    expect(reasons.map((r) => r.type)).toEqual(["cost"]);
  });

  it("**理由里不出现公里数**（PRD：理由中不出现公里数）", () => {
    const reasons = buildMatchReasons({
      activity,
      intent: { district: "浦东", budgetCents: 5000 },
      preferenceSubTags: ["新手包容/友好"],
    });
    for (const reason of reasons) {
      expect(reason.text).not.toMatch(/km|公里|米|m\b/i);
    }
  });

  it("每条 ≤ 40 字（与 AI 理由的约束一致）", () => {
    const reasons = buildMatchReasons({
      activity: {
        ...activity,
        tags: ["非常非常长的标签名字非常非常长", "另一个非常长的标签名字也长"],
      },
      intent: { district: "浦东", budgetCents: 5000 },
      preferenceSubTags: ["非常非常长的标签名字非常非常长"],
    });
    for (const reason of reasons) {
      expect(reason.text.length).toBeLessThanOrEqual(40);
    }
  });
});
