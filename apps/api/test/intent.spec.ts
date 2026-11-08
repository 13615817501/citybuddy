import { extractIntentByRules } from "../src/modules/discovery/retrieval/intent";

const DISTRICTS = ["静安", "浦东", "徐汇", "黄浦", "长宁", "虹口", "杨浦"];

describe("extractIntentByRules —— 类别", () => {
  it("识别字面类别词", () => {
    const intent = extractIntentByRules("周末羽毛球", DISTRICTS);
    expect(intent.categories).toEqual(["SPORTS"]);
  });

  it("「运动」是类别同义词", () => {
    const intent = extractIntentByRules("有没有运动活动", DISTRICTS);
    expect(intent.categories).toEqual(["SPORTS"]);
  });

  it("多个类别同时出现时全部收集", () => {
    const intent = extractIntentByRules("既能吃饭又能玩桌游", DISTRICTS);
    expect(intent.categories).toEqual(["FOOD", "BOARDGAME"]);
  });

  it("「或者」标记为 any 语义", () => {
    const intent = extractIntentByRules("吃饭或者喝咖啡", DISTRICTS);
    expect(intent.categoryMode).toBe("any");
  });

  it("默认是 all 语义", () => {
    const intent = extractIntentByRules("周末羽毛球", DISTRICTS);
    expect(intent.categoryMode).toBe("all");
  });

  it("识别不出类别时为空数组（= 不按类别过滤）", () => {
    const intent = extractIntentByRules("想找人一起玩", DISTRICTS);
    expect(intent.categories).toEqual([]);
  });
});

describe("extractIntentByRules —— 区域", () => {
  it("匹配库中已知的区域名", () => {
    const intent = extractIntentByRules("静安寺附近喝咖啡", DISTRICTS);
    expect(intent.district).toBe("静安");
  });

  it("区域不在白名单时不设限", () => {
    const intent = extractIntentByRules(" somewhere else 喝咖啡", DISTRICTS);
    expect(intent.district).toBeUndefined();
  });
});

describe("extractIntentByRules —— 预算", () => {
  it("阿拉伯数字 + 以内 = 硬上限", () => {
    const intent = extractIntentByRules("50元以内的羽毛球", DISTRICTS);
    expect(intent.budgetCents).toBe(5000);
  });

  it("中文数字 + 不超过 = 硬上限", () => {
    const intent = extractIntentByRules("人均不超过三十", DISTRICTS);
    expect(intent.budgetCents).toBe(3000);
  });

  it("中文数字 + 以内 = 硬上限", () => {
    const intent = extractIntentByRules("一百块以内的饭局", DISTRICTS);
    expect(intent.budgetCents).toBe(10000);
  });

  it("模糊量词「左右」不构成硬上限", () => {
    const intent = extractIntentByRules("人均一百左右", DISTRICTS);
    expect(intent.budgetCents).toBeUndefined();
  });

  it("纯模糊「便宜点」不猜数字", () => {
    const intent = extractIntentByRules("有没有便宜点的活动", DISTRICTS);
    expect(intent.budgetCents).toBeUndefined();
  });
});

describe("extractIntentByRules —— 时段", () => {
  it("「晚上」= 不早于 18 点", () => {
    const intent = extractIntentByRules("晚上想跑步", DISTRICTS);
    expect(intent.earliestHour).toBe(18);
  });

  it("「白天」= 不晚于 17 点", () => {
    const intent = extractIntentByRules(
      "周末白天能去外面跑跑跳跳的",
      DISTRICTS,
    );
    expect(intent.latestHour).toBe(17);
  });

  it("「周末」不转成硬日期区间（需要日历推理，交给语义通道）", () => {
    const intent = extractIntentByRules("周末看展", DISTRICTS);
    expect(intent.dateFrom).toBeUndefined();
    expect(intent.dateTo).toBeUndefined();
  });

  it("「国庆」同样不转硬日期区间", () => {
    const intent = extractIntentByRules("国庆去露营", DISTRICTS);
    expect(intent.dateFrom).toBeUndefined();
    expect(intent.dateTo).toBeUndefined();
  });
});
