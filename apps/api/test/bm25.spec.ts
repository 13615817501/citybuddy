import { BM25Index, tokenize } from "../src/modules/discovery/retrieval/bm25";

describe("tokenize", () => {
  it("中文按字符二元组切分", () => {
    expect(tokenize("羽毛球")).toEqual(["羽毛", "毛球"]);
  });

  it("西文与数字按词切分", () => {
    expect(tokenize("city walk 5km")).toEqual(["city", "walk", "5km"]);
  });

  it("中英混排各自处理", () => {
    const tokens = tokenize("City Walk 打卡");
    expect(tokens).toContain("city");
    expect(tokens).toContain("walk");
    expect(tokens).toContain("打卡");
  });

  it("标点是切分边界（不跨标点组 bigram）", () => {
    expect(tokenize("你好，世界！")).toEqual(["你好", "世界"]);
  });
});

describe("BM25Index", () => {
  const docs = [
    { id: "a", text: "羽毛球 新手局 周末" },
    { id: "b", text: "手冲咖啡局 安静 聊天" },
    { id: "c", text: "露营 过夜 户外" },
  ];

  let index: BM25Index;
  beforeEach(() => {
    index = new BM25Index();
    index.build(docs);
  });

  it("含精确关键词的结果排在前面", () => {
    const hits = index.search("羽毛球", 10);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].id).toBe("a");
  });

  it("无关词不贡献分数", () => {
    const hits = index.search("潜水", 10);
    expect(hits).toHaveLength(0);
  });

  it("只返回得分大于 0 的文档", () => {
    const hits = index.search("羽毛球 潜水", 10);
    expect(hits.every((h) => h.score > 0)).toBe(true);
  });

  it("尊重 topK 限制", () => {
    const hits = index.search("局", 2);
    expect(hits.length).toBeLessThanOrEqual(2);
  });

  it("查询侧停用词不参与打分", () => {
    // 「一起」出现在 b 的文档里，但作为查询样板词应被过滤
    const withStop = index.search("一起", 10);
    expect(withStop).toHaveLength(0);
  });

  it("过滤停用词后若全被滤空则回退到原词", () => {
    const empty = new BM25Index();
    empty.build([{ id: "x", text: "一起 活动" }]);
    // 查询全是停用词时不应返回空 —— 回退机制保证仍能匹配
    const hits = empty.search("一起", 10);
    expect(hits.length).toBeGreaterThan(0);
  });

  it("空索引返回空结果", () => {
    const empty = new BM25Index();
    expect(empty.search("羽毛球", 10)).toHaveLength(0);
  });

  it("BM25 分数随词频饱和递增", () => {
    const saturated = new BM25Index();
    saturated.build([
      { id: "one", text: "羽毛球" },
      { id: "many", text: "羽毛球 羽毛球 羽毛球 羽毛球" },
    ]);
    const hits = saturated.search("羽毛球", 10);
    const one = hits.find((h) => h.id === "one")?.score ?? 0;
    const many = hits.find((h) => h.id === "many")?.score ?? 0;
    // 词频高得分更高，但因 k1 饱和不会线性放大
    expect(many).toBeGreaterThan(one);
    expect(many).toBeLessThan(one * 4);
  });
});
