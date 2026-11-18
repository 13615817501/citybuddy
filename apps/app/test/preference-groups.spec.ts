import { describe, expect, it } from "vitest";
import {
  C01_NON_CATEGORY_TAGS,
  C01_PREFERENCE_TAG_MAP,
} from "@citybuddy/shared";
import {
  allTagLabels,
  buildPreferenceGroups,
  resolveSelectedSubTags,
  splitLabels,
  toPreferenceTags,
  toTagLabels,
} from "@/constants/preference-groups";

describe("偏好分组 —— 分组与映射都来自 shared", () => {
  it("渲染出的选项集合恰好等于 shared 的映射表键集 + 非类别清单", () => {
    const groups = buildPreferenceGroups();
    const labels = allTagLabels(groups);

    const expected = [
      ...Object.keys(C01_PREFERENCE_TAG_MAP),
      ...C01_NON_CATEGORY_TAGS,
    ];
    expect([...labels].sort()).toEqual([...expected].sort());
    expect(labels).toHaveLength(13);
  });

  it("分组标题与设计稿一致（运动活力 / 探店体验 / 时间与准则）", () => {
    const groups = buildPreferenceGroups();
    expect(groups.map((group) => group.title)).toEqual([
      "运动活力",
      "探店体验",
      "时间与准则",
    ]);
  });

  it("一个标签只进一个组（徒步骑行 同时是 outdoor 与 walking）", () => {
    const labels = allTagLabels(buildPreferenceGroups());
    expect(labels.filter((label) => label === "徒步骑行")).toHaveLength(1);
  });

  it("运动活力组含 5 项、探店体验组含 4 项、时间与准则组含 4 项", () => {
    const [sports, leisure, rules] = buildPreferenceGroups();
    expect(sports.options.map((o) => o.label)).toEqual([
      "羽毛球搭子",
      "网球双打",
      "夜跑小队",
      "极限飞盘",
      "徒步骑行",
    ]);
    expect(leisure.options.map((o) => o.label)).toEqual([
      "周末早午餐",
      "咖啡特调品鉴",
      "剧本杀/重策桌游",
      "精酿特调微醺",
    ]);
    expect(rules.options.map((o) => o.label)).toEqual([
      "AA制透明",
      "工作日下班后",
      "周末全天可约",
      "新手包容/友好",
    ]);
  });
});

describe("提交时只提交类目值", () => {
  it("徒步骑行 → outdoor + walking（一条细分标签可映射多个类目）", () => {
    expect(toPreferenceTags(["徒步骑行"])).toEqual(["outdoor", "walking"]);
  });

  it("多个标签的类目去重", () => {
    expect(toPreferenceTags(["羽毛球搭子", "网球双打", "夜跑小队"])).toEqual([
      "sports",
    ]);
  });

  it("时间与准则那 4 个标签**不产出任何类目**（不污染画像语义）", () => {
    expect(toPreferenceTags([...C01_NON_CATEGORY_TAGS])).toEqual([]);
  });

  it("类目值都在契约集合内", () => {
    const tags = toPreferenceTags(Object.keys(C01_PREFERENCE_TAG_MAP));
    for (const tag of tags) {
      expect([
        "sports",
        "food",
        "outdoor",
        "culture",
        "boardgame",
        "study",
        "walking",
        "music",
      ]).toContain(tag);
    }
  });
});

describe("拆分与回填", () => {
  it("splitLabels 把类目标签与非类别标签分开", () => {
    const { categoryLabels, nonCategoryLabels } = splitLabels([
      "羽毛球搭子",
      "新手包容/友好",
      "AA制透明",
    ]);
    expect(categoryLabels).toEqual(["羽毛球搭子"]);
    expect(nonCategoryLabels).toEqual(["新手包容/友好", "AA制透明"]);
  });

  it("回填：类目 → 细分标签（一个类目对应多个细分标签）", () => {
    expect(toTagLabels(["sports"])).toEqual([
      "羽毛球搭子",
      "网球双打",
      "夜跑小队",
      "极限飞盘",
    ]);
  });

  it("回填 + 拆分是闭环：sports → 细分标签 → 类目，还是 sports", () => {
    const labels = toTagLabels(["sports"]);
    expect(toPreferenceTags(labels)).toEqual(["sports"]);
  });
});

describe("回填勾选 —— 优先细分标签，为空才按类目摊开", () => {
  it("有细分标签时**原样**用它（点 1 个不会摊成 4 个）", () => {
    expect(
      resolveSelectedSubTags({
        preferenceTags: ["sports"],
        preferenceSubTags: ["羽毛球搭子"],
      }),
    ).toEqual(["羽毛球搭子"]);
  });

  it("细分标签为空时按类目摊开（老数据 / 冷启动的兜底）", () => {
    expect(
      resolveSelectedSubTags({
        preferenceTags: ["sports"],
        preferenceSubTags: [],
      }),
    ).toEqual(["羽毛球搭子", "网球双打", "夜跑小队", "极限飞盘"]);
  });

  it("两处都没有时是空数组（不编）", () => {
    expect(
      resolveSelectedSubTags({
        preferenceTags: [],
        preferenceSubTags: [],
      }),
    ).toEqual([]);
  });

  it("非法细分标签被剔掉（不把脏值塞进界面）", () => {
    expect(
      resolveSelectedSubTags({
        preferenceTags: [],
        preferenceSubTags: ["羽毛球搭子", "不存在的标签"],
      }),
    ).toEqual(["羽毛球搭子"]);
  });
});
