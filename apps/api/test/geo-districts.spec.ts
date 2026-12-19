import {
  ALL_DIVISIONS,
  CITIES,
  cityCodeOf,
  cityCodeOfDistrict,
  districtCodeOf,
  districtCodeOfInCity,
  districtNameOfInCity,
  divisionsOfCity,
} from "../src/common/geo/districts";

/**
 * 多城市区划字典与**按城市解析区名**（0012）。
 *
 * 覆盖的**不变量**：
 *   · 字典是**表驱动**的 —— 受支持的城市与区都在 `CITIES` 里；
 *   · 对外仍是**扁平数组、城市在前**（前端 `district-sheet.vue` 的分组逻辑依赖这个形状）；
 *   · **区 → 城市**的反查对别名区也对（「临港」是浦东的别名）；
 *   · ⚠️ **区名只在给定城市内解析** —— 这是多城市下最容易踩的坑：
 *     上海有「浦东滨江」「徐汇滨江」（**地名**），杭州有**行政区「滨江」（330108）**。
 *     全局解析会让上海用户说「滨江」时命中杭州滨江，
 *     而 `cityCode` 仍是上海 ⇒ 结构过滤「城市 + 区域」同时生效
 *     ⇒ **上海的活动被全部滤掉**。
 */

describe("区划字典 —— 多城市（0012）", () => {
  it("受支持的城市：上海与杭州", () => {
    expect(CITIES.map((c) => c.division.code)).toEqual(["310000", "330100"]);
  });

  it("上海 16 区、杭州 13 区", () => {
    expect(CITIES[0].districts).toHaveLength(16);
    expect(CITIES[1].districts).toHaveLength(13);
  });

  it("对外仍是扁平数组、城市在前", () => {
    // ⚠️ 这个形状前端依赖：`filter(d => !d.cityCode)` 取城市、
    // `filter(d => d.cityCode === city.code)` 取辖区。改了这里前端要跟着改。
    const cityIndices = ALL_DIVISIONS.map((d, i) =>
      d.cityCode ? null : i,
    ).filter((i): i is number => i !== null);
    expect(cityIndices).toEqual([0, 17]); // 上海在头、杭州在 17（上海 17 项之后）
    // 每座城自己的区都紧跟在这座城后面
    expect(ALL_DIVISIONS[1].cityCode).toBe("310000");
    expect(ALL_DIVISIONS[18].cityCode).toBe("330100");
  });

  it("杭州 13 区的编码与 GB/T 2260 一致", () => {
    const hz = divisionsOfCity("330100").slice(1);
    expect(hz.map((d) => [d.code, d.name])).toEqual([
      ["330102", "上城"],
      ["330105", "拱墅"],
      ["330106", "西湖"],
      ["330108", "滨江"],
      ["330109", "萧山"],
      ["330110", "余杭"],
      ["330113", "临平"],
      ["330114", "钱塘"],
      ["330111", "富阳"],
      ["330112", "临安"],
      ["330122", "桐庐"],
      ["330127", "淳安"],
      ["330182", "建德"],
    ]);
  });

  it("按城市取子集：城市 + 它的区", () => {
    expect(divisionsOfCity("330100")).toHaveLength(14);
    expect(divisionsOfCity("310000")).toHaveLength(17);
    // 未受支持的城市 → 空数组（不是「全部」，那会漏配）
    expect(divisionsOfCity("999999")).toEqual([]);
  });
});

describe("区 → 城市 反查（0012）", () => {
  it("区的编码反查得到所属城市", () => {
    expect(cityCodeOfDistrict("310115")).toBe("310000");
    expect(cityCodeOfDistrict("330108")).toBe("330100");
    expect(cityCodeOfDistrict("330110")).toBe("330100");
  });

  it("城市自身的编码反查得到自己", () => {
    expect(cityCodeOfDistrict("310000")).toBe("310000");
    expect(cityCodeOfDistrict("330100")).toBe("330100");
  });

  it("查不到 → null（不是默认城市 —— 那是另一个函数的事）", () => {
    expect(cityCodeOfDistrict("999999")).toBeNull();
    expect(cityCodeOfDistrict(null)).toBeNull();
  });
});

describe("⚠️ 按城市解析区名（0012 的核心）", () => {
  it("同名区不跨城命中：杭州的「滨江」在上海解析不到", () => {
    expect(districtCodeOfInCity("滨江", "330100")).toBe("330108");
    // ⚠️ **上海没有「滨江」这个行政区**（「浦东滨江」「徐汇滨江」是地名，不是行政区）
    // ⇒ 上海用户说「滨江」时区约束被丢弃，只按城市过滤。
    expect(districtCodeOfInCity("滨江", "310000")).toBeNull();
  });

  it("上海自己的区在上海解析得到", () => {
    expect(districtCodeOfInCity("浦东", "310000")).toBe("310115");
    expect(districtCodeOfInCity("静安", "310000")).toBe("310106");
  });

  it("杭州的区在上海解析不到（跨城）", () => {
    expect(districtCodeOfInCity("西湖", "310000")).toBeNull();
    expect(districtCodeOfInCity("余杭", "310000")).toBeNull();
  });

  it("别名区在所属城市内解析得到（「临港」归浦东）", () => {
    expect(districtCodeOfInCity("临港", "310000")).toBe("310115");
    expect(districtCodeOfInCity("临港新片区", "310000")).toBe("310115");
  });

  it("正式名也能解析（「滨江区」→「滨江」）", () => {
    expect(districtCodeOfInCity("滨江区", "330100")).toBe("330108");
  });

  it("区名归一化也在城市内进行", () => {
    expect(districtNameOfInCity("浦东新区", "310000")).toBe("浦东");
    expect(districtNameOfInCity("临港", "310000")).toBe("浦东");
  });

  it("城市或区名为空 → null", () => {
    expect(districtCodeOfInCity(null, "310000")).toBeNull();
    expect(districtCodeOfInCity("浦东", null)).toBeNull();
    expect(districtCodeOfInCity("", "310000")).toBeNull();
  });

  it("平台不支持的城市 → null（而不是「不限制」）", () => {
    expect(districtCodeOfInCity("滨江", "999999")).toBeNull();
  });
});

describe("全局解析函数仍可用，但语义明确（0012）", () => {
  it("districtCodeOf 不区分城市 —— 「滨江」解析成杭州的那个", () => {
    // ⚠️ 这个函数**不该**用于解析意图里的区名（见 intent.ts 的注释），
    // 但它仍是「按名字查它属于哪座城」这类场景的正确入口。
    expect(districtCodeOf("滨江")).toBe("330108");
    expect(districtCodeOf("临港")).toBe("310115");
  });

  it("cityCodeOf 传区名时取它所属城市", () => {
    expect(cityCodeOf("滨江")).toBe("330100");
    expect(cityCodeOf("浦东")).toBe("310000");
    expect(cityCodeOf("上海")).toBe("310000");
    expect(cityCodeOf("杭州")).toBe("330100");
  });
});
