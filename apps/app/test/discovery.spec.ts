import { describe, expect, it } from "vitest";
import type { DiscoveryIntentDto, UserProfileDto } from "@citybuddy/api-client";
import { buildInitialQuery } from "@/utils/initial-query";
import {
  budgetLabel,
  intentChips,
  periodLabel,
} from "@/utils/discovery-intent";
import {
  activityFilterParams,
  creditLabel,
  deriveResultState,
  formatActivityTime,
  formatFee,
  formatSeats,
  hostInitial,
} from "@/utils/discovery-view";

/** 造一个账号概要。 */
function profile(partial: Partial<UserProfileDto>): UserProfileDto {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    nickname: "阿泽",
    avatarUrl: null,
    creditScore: 96,
    status: "active",
    roles: ["member"],
    preferenceTags: [],
    preferenceSubTags: [],
    city: "上海",
    district: null,
    cityCode: "310000",
    districtCode: null,
    ...partial,
  };
}

describe("初始检索词 —— 只从服务端的细分标签来", () => {
  it("用已保存的细分标签 + 常住区拼出描述", () => {
    const query = buildInitialQuery(
      profile({
        preferenceSubTags: ["羽毛球搭子", "新手包容/友好"],
        district: "浦东",
      }),
    );
    expect(query).toContain("羽毛球搭子");
    expect(query).toContain("新手包容/友好");
    expect(query).toContain("浦东");
  });

  it("**绝不按类目反推细分标签**（点 1 个不能摊成 4 个）", () => {
    const query = buildInitialQuery(
      profile({
        // 类目是 sports（下面有 4 个细分标签），但用户只勾了 1 个
        preferenceTags: ["sports"],
        preferenceSubTags: ["羽毛球搭子"],
      }),
    );
    expect(query).toContain("羽毛球搭子");
    for (const other of ["网球双打", "夜跑小队", "极限飞盘"]) {
      expect(query).not.toContain(other);
    }
  });

  it("账号上没有偏好时返回空串（不编）", () => {
    expect(buildInitialQuery(profile({}))).toBe("");
    expect(buildInitialQuery(null)).toBe("");
    expect(buildInitialQuery(undefined)).toBe("");
  });

  it("只有常住区时也能拼出描述", () => {
    expect(buildInitialQuery(profile({ district: "徐汇" }))).toContain("徐汇");
  });
});

describe("意图回显 —— 只渲染后端给的那几个维度", () => {
  const intent: DiscoveryIntentDto = {
    categories: ["SPORTS"],
    categoryMode: "all",
    cityCode: "310000",
    district: "滨江",
    budgetCents: 5000,
    earliestHour: 18,
  };

  it("四个维度都翻译成中文", () => {
    const chips = intentChips(intent);
    expect(chips.map((chip) => chip.dimension)).toEqual([
      "类别",
      "时段",
      "地点",
      "预算",
    ]);
    expect(chips[0].value).toBe("运动");
    expect(chips[1].value).toBe("晚上");
    expect(chips[2].value).toBe("滨江");
    expect(chips[3].value).toBe("≤¥50");
  });

  it("类目是大写的也能查到中文名", () => {
    expect(intentChips({ categories: ["FOOD"] })[0].value).toBe("美食");
  });

  it("**缺失的维度不占位**（不显示「预算 ¥0」这种假标记）", () => {
    const chips = intentChips({ categories: [], district: undefined });
    expect(chips).toHaveLength(0);
  });

  it("**不渲染「难度」** —— 后端没有这个维度", () => {
    const chips = intentChips(intent);
    expect(chips.map((chip) => chip.dimension)).not.toContain("难度");
  });

  it("没有意图时返回空数组", () => {
    expect(intentChips(null)).toEqual([]);
    expect(intentChips(undefined)).toEqual([]);
  });

  it("时段：小时 → 词；两个边界同名时只留一个", () => {
    expect(periodLabel(undefined, 17)).toBe("下午");
    expect(periodLabel(18, undefined)).toBe("晚上");
    expect(periodLabel(14, 17)).toBe("下午");
    expect(periodLabel(14, 20)).toBe("下午到晚上");
    expect(periodLabel(undefined, undefined)).toBeNull();
  });

  it("预算：硬上限用「≤¥」，0 元显示免费", () => {
    expect(budgetLabel(5000)).toBe("≤¥50");
    expect(budgetLabel(0)).toBe("免费");
    expect(budgetLabel(undefined)).toBeNull();
  });
});

describe("结果卡片文案", () => {
  it("费用：AA 制按人均展示", () => {
    expect(formatFee("aa", 3800)).toBe("AA制 ¥38/人");
    expect(formatFee("free", null)).toBe("免费");
    expect(formatFee("fixed", 5000)).toBe("¥50");
    expect(formatFee("aa", null)).toBe("费用待定");
  });

  it("名额：只剩 1 席要标成告急", () => {
    expect(formatSeats(3, 4)).toEqual({
      enrolled: "已报 3/4 人",
      remaining: "仅剩 1 席",
      tight: true,
    });
    expect(formatSeats(2, 6).tight).toBe(false);
    expect(formatSeats(6, 6).remaining).toBe("已满");
  });

  it("时间：手写格式化（不靠 toLocaleString）", () => {
    const time = formatActivityTime("2026-11-21T14:00:00.000Z", 120);
    expect(time).toMatch(/^周. \d{2}:\d{2}-\d{2}:\d{2}$/);
    expect(formatActivityTime("")).toBe("时间待定");
  });

  it("团长徽章用昵称首字（没有头像字段）", () => {
    expect(hostInitial("阿泽")).toBe("阿");
    expect(hostInitial("")).toBe("?");
  });

  it("信用分文案里**没有**履约率与成局次数", () => {
    const label = creditLabel(96, 4.5, 12);
    expect(label).toBe("信用分 96 · 评分 4.5");
    expect(label).not.toContain("履约");
    expect(label).not.toContain("成局");
  });
});

describe("条件筛选的查询参数", () => {
  it("**空值必须剔掉** —— uni.request 会把 undefined 序列化成字符串", () => {
    // ⚠️ 少了这一步，后端 `date` 的正则校验会返回 422「请求参数不合法」
    const params = activityFilterParams({
      category: "sports",
      city: "上海",
      date: undefined,
      pageSize: 20,
    });
    expect(params).toEqual({ category: "sports", city: "上海", pageSize: 20 });
    expect("date" in params).toBe(false);
  });

  it("空串也剔掉", () => {
    expect(activityFilterParams({ category: "", city: "上海" })).toEqual({
      city: "上海",
    });
  });

  it("全是空值时发空对象（不是一串 undefined）", () => {
    expect(activityFilterParams({})).toEqual({});
  });
});

describe("页面四态 —— 失败与空严格分开", () => {
  it("加载中优先于其它状态", () => {
    expect(
      deriveResultState({
        searched: true,
        loading: true,
        failed: true,
        itemCount: 0,
      }),
    ).toBe("loading");
  });

  it("失败不是空", () => {
    expect(
      deriveResultState({
        searched: true,
        loading: false,
        failed: true,
        itemCount: 0,
      }),
    ).toBe("error");
  });

  it("空结果与成功分开", () => {
    expect(
      deriveResultState({
        searched: true,
        loading: false,
        failed: false,
        itemCount: 0,
      }),
    ).toBe("empty");
    expect(
      deriveResultState({
        searched: true,
        loading: false,
        failed: false,
        itemCount: 2,
      }),
    ).toBe("success");
  });

  it("**还没搜过不是「没有结果」**（进页面就显示空态是假消息）", () => {
    expect(
      deriveResultState({
        searched: false,
        loading: false,
        failed: false,
        itemCount: 0,
      }),
    ).toBe("idle");
  });
});
