import { describe, expect, it } from "vitest";
import type { ActivityDto } from "@citybuddy/api-client";
import {
  activityEndsAt,
  activityJoinability,
  activityLocationText,
  activityRegionLabel,
  activityTypeLabel,
  emergencyContactMissingText,
  enrollmentBlocksRetry,
  enrollmentErrorMessage,
  feeModeLabel,
  formatClock,
  formatEndClock,
  hostCreditScoreText,
  hostRatingView,
  isListableActivity,
  participantTrustLabel,
  plazaRegionPill,
  seatPercent,
  seatsHeadline,
  ENROLLMENT_ERROR_FALLBACK,
  ENROLLMENT_ERROR_MESSAGES,
} from "@/utils/activity-view";
import { activityStatusLabel } from "@/constants/activity-status";

/** 造一个活动（字段与 `ActivityDto` 一致）。 */
function activity(partial: Partial<ActivityDto>): ActivityDto {
  return {
    id: "00000000-0000-4000-8000-000000000010",
    hostId: "00000000-0000-4000-8000-000000000020",
    hostNickname: "林小晨",
    hostCreditScore: 96,
    hostRatingAverage: 4.9,
    hostRatingCount: 12,
    isOfficial: false,
    title: "【周六晚·滨江】羽毛球4人新手快乐局",
    coverUrl: null,
    description: "重在流汗解压与快乐打球",
    category: "sports",
    tags: ["羽毛球"],
    city: "杭州",
    district: "滨江区",
    cityCode: "330100",
    districtCode: "330108",
    address: "江虹路江南体育中心3号场",
    latitude: 30.2,
    longitude: 120.2,
    // 2026-11-21（周六）19:00 本地时间
    scheduledAt: "2026-11-21T19:00:00.000Z",
    durationMinutes: 120,
    capacity: 4,
    enrolledCount: 3,
    feeMode: "aa",
    feeCents: 3800,
    status: "open",
    aiSummary: null,
    createdAt: "2026-11-18T00:00:00.000Z",
    ...partial,
  };
}

/** 2026-11-21T21:00:00Z —— 默认活动的结束时刻。 */
const AFTER_END = new Date("2026-11-21T21:00:00.000Z");
/** 2026-11-21T19:00:00Z —— 默认活动的开始时刻。 */
const AT_START = new Date("2026-11-21T19:00:00.000Z");

describe("结束时刻 = scheduledAt + durationMinutes", () => {
  it("与后端 ends_at 的算式一致", () => {
    const endsAt = activityEndsAt(
      activity({
        scheduledAt: "2026-11-21T19:00:00.000Z",
        durationMinutes: 120,
      }),
    );
    expect(endsAt?.toISOString()).toBe("2026-11-21T21:00:00.000Z");
  });

  it("时间不可解析时返回 null（不编一个结束时刻）", () => {
    expect(activityEndsAt(activity({ scheduledAt: "不是时间" }))).toBeNull();
  });
});

describe("广场列表的过滤守卫 —— 已下架 / 已取消 / 已结束的活动不显示", () => {
  it("状态是 open 的活动在列表里", () => {
    expect(isListableActivity(activity({ status: "open" }), AT_START)).toBe(
      true,
    );
  });

  it("状态是 full 的活动**仍然在列表里**（只是不能再报名）", () => {
    expect(isListableActivity(activity({ status: "full" }), AT_START)).toBe(
      true,
    );
  });

  it("**status === offline 的活动不在列表里**", () => {
    expect(isListableActivity(activity({ status: "offline" }), AT_START)).toBe(
      false,
    );
  });

  it("status === cancelled 的活动不在列表里", () => {
    expect(
      isListableActivity(activity({ status: "cancelled" }), AT_START),
    ).toBe(false);
  });

  it("status === completed 的活动不在列表里", () => {
    expect(
      isListableActivity(activity({ status: "completed" }), AT_START),
    ).toBe(false);
  });

  it("status === ongoing（进行中）不在列表里", () => {
    expect(isListableActivity(activity({ status: "ongoing" }), AT_START)).toBe(
      false,
    );
  });

  it("status === draft（草稿）不在列表里", () => {
    expect(isListableActivity(activity({ status: "draft" }), AT_START)).toBe(
      false,
    );
  });

  it("**状态还开着但结束时刻已过** —— 也不在列表里", () => {
    expect(isListableActivity(activity({ status: "open" }), AFTER_END)).toBe(
      false,
    );
  });
});

describe("报名资格 —— 每个状态都要有独立的话", () => {
  it("open 且没报满 → 可报名", () => {
    const result = activityJoinability(activity({ status: "open" }));
    expect(result.joinable).toBe(true);
    expect(result.reason).toBe("");
  });

  it("open 但名额已满 → 不可报名", () => {
    const result = activityJoinability(
      activity({ status: "open", enrolledCount: 4, capacity: 4 }),
    );
    expect(result.joinable).toBe(false);
    expect(result.reason).toBe("活动名额已满");
  });

  it("full → 活动名额已满", () => {
    const result = activityJoinability(activity({ status: "full" }));
    expect(result).toEqual({ joinable: false, reason: "活动名额已满" });
  });

  it("ongoing → 报名已截止", () => {
    const result = activityJoinability(activity({ status: "ongoing" }));
    expect(result).toEqual({ joinable: false, reason: "报名已截止" });
  });

  it("completed → 活动已结束", () => {
    const result = activityJoinability(activity({ status: "completed" }));
    expect(result).toEqual({ joinable: false, reason: "活动已结束" });
  });

  it("cancelled → 活动已取消", () => {
    const result = activityJoinability(activity({ status: "cancelled" }));
    expect(result).toEqual({ joinable: false, reason: "活动已取消" });
  });

  it("offline → 活动已被强制下架", () => {
    const result = activityJoinability(activity({ status: "offline" }));
    expect(result).toEqual({ joinable: false, reason: "活动已被强制下架" });
  });

  it("draft → 活动尚未发布", () => {
    const result = activityJoinability(activity({ status: "draft" }));
    expect(result).toEqual({ joinable: false, reason: "活动尚未发布" });
  });

  it("**认不出来的状态也不给报名**（不猜）", () => {
    const result = activityJoinability(
      activity({ status: "外星状态" as ActivityDto["status"] }),
    );
    expect(result.joinable).toBe(false);
    expect(result.reason).toBe("活动状态未知");
  });
});

describe("报名失败的 10 个错误码 —— 逐码一句，不得统一报「报名失败」", () => {
  const CASES: Array<[string, string]> = [
    ["AGREEMENT_REQUIRED", "需要先阅读并勾选《线下活动安全免责协议》"],
    ["EMERGENCY_CONTACT_REQUIRED", "需要填写紧急联系人姓名与电话"],
    ["ENROLLMENT_DUPLICATED", "你已报名过该活动"],
    ["ENROLLMENT_CLOSED", "报名已截止"],
    ["ACTIVITY_FULL", "活动名额已满"],
    ["ACTIVITY_CANCELLED", "活动已取消"],
    ["ACTIVITY_OFFLINE", "活动已被强制下架"],
    ["ACTIVITY_NOT_FOUND", "活动不存在或已下架"],
    ["UNAUTHORIZED", "登录已过期，请重新登录"],
    ["VALIDATION_ERROR", "提交内容不合法，请检查后重试"],
  ];

  for (const [code, expected] of CASES) {
    it(`${code} → 「${expected}」`, () => {
      expect(enrollmentErrorMessage(code)).toBe(expected);
    });
  }

  it("**十个码的映射表恰好是这十个**（不多不少）", () => {
    expect(Object.keys(ENROLLMENT_ERROR_MESSAGES).sort()).toEqual(
      CASES.map(([code]) => code).sort(),
    );
  });

  it("**每个已知码的话术都不等于兜底文案**", () => {
    for (const [code] of CASES) {
      expect(enrollmentErrorMessage(code)).not.toBe(ENROLLMENT_ERROR_FALLBACK);
    }
  });

  it("未知码落兜底（但也要说清楚，不是静默）", () => {
    expect(enrollmentErrorMessage("SOMETHING_NEW")).toBe(
      ENROLLMENT_ERROR_FALLBACK,
    );
    expect(enrollmentErrorMessage(undefined)).toBe(ENROLLMENT_ERROR_FALLBACK);
    expect(enrollmentErrorMessage(null)).toBe(ENROLLMENT_ERROR_FALLBACK);
  });
});

describe("哪些错误码之后不该再让用户重试报名", () => {
  const BLOCKING = [
    "ENROLLMENT_DUPLICATED",
    "ENROLLMENT_CLOSED",
    "ACTIVITY_FULL",
    "ACTIVITY_CANCELLED",
    "ACTIVITY_OFFLINE",
    "ACTIVITY_NOT_FOUND",
  ];

  for (const code of BLOCKING) {
    it(`${code} → 报名入口置灰`, () => {
      expect(enrollmentBlocksRetry(code)).toBe(true);
    });
  }

  it("**「填错了类」的码不改一下就能重试 → 不置灰**", () => {
    expect(enrollmentBlocksRetry("AGREEMENT_REQUIRED")).toBe(false);
    expect(enrollmentBlocksRetry("EMERGENCY_CONTACT_REQUIRED")).toBe(false);
    expect(enrollmentBlocksRetry("VALIDATION_ERROR")).toBe(false);
    expect(enrollmentBlocksRetry("UNAUTHORIZED")).toBe(false);
    expect(enrollmentBlocksRetry(undefined)).toBe(false);
  });
});

describe("紧急联系人缺了哪一项 —— 照后端的 details.missing 说", () => {
  it("两个都缺", () => {
    expect(
      emergencyContactMissingText([
        "emergencyContactName",
        "emergencyContactPhone",
      ]),
    ).toBe("紧急联系人姓名与电话");
  });

  it("只缺姓名", () => {
    expect(emergencyContactMissingText(["emergencyContactName"])).toBe(
      "紧急联系人姓名",
    );
  });

  it("只缺电话", () => {
    expect(emergencyContactMissingText(["emergencyContactPhone"])).toBe(
      "紧急联系人电话",
    );
  });

  it("后端没给 details 时不猜", () => {
    expect(emergencyContactMissingText(undefined)).toBeNull();
    expect(emergencyContactMissingText([])).toBeNull();
  });
});

describe("区域文案 —— 展示区域，不是距离", () => {
  it("有区就用区", () => {
    expect(
      activityRegionLabel({ city: "杭州", district: "滨江区", address: null }),
    ).toBe("杭州 · 滨江区");
  });

  it("没有区就退到地址", () => {
    expect(
      activityRegionLabel({
        city: "杭州",
        district: null,
        address: "江虹路 3 号场",
      }),
    ).toBe("杭州 · 江虹路 3 号场");
  });

  it("区与地址都没有就只给城市", () => {
    expect(
      activityRegionLabel({ city: "杭州", district: null, address: null }),
    ).toBe("杭州");
  });

  it("城市也没有就返回空串（页面据此不渲染这一行，不编地名）", () => {
    expect(
      activityRegionLabel({ city: "", district: null, address: null }),
    ).toBe("");
  });

  it("**文案里不含任何距离**", () => {
    const label = activityRegionLabel({
      city: "杭州",
      district: "滨江区",
      address: "江虹路 3 号场",
    });
    expect(label).not.toMatch(/km|公里|米|m\b/i);
  });
});

describe("团长信任卡的两格（信用分 + 团长评分）", () => {
  it("有评价时给出均分与**样本量**", () => {
    expect(
      hostRatingView({ hostRatingAverage: 4.9, hostRatingCount: 12 }),
    ).toEqual({ average: "4.9", count: 12, hint: "12 条评价" });
  });

  it("**没有评价时不显示评分**（null ≠ 0 分）", () => {
    expect(
      hostRatingView({ hostRatingAverage: null, hostRatingCount: 0 }),
    ).toEqual({ average: null, count: 0, hint: "" });
  });

  it("均分是 0 分时**照常显示 0.0**（0 是真实存在的均分）", () => {
    expect(
      hostRatingView({ hostRatingAverage: 0, hostRatingCount: 3 }).average,
    ).toBe("0.0");
  });

  it("信用分只有**数字**，不带档位形容词（后端没定义档位）", () => {
    const text = hostCreditScoreText({ hostCreditScore: 96 });
    expect(text).toBe("96");
    expect(text).not.toContain("履约");
    expect(text).not.toContain("极好");
  });
});

describe("状态中文名 —— 前端只有这一张表", () => {
  it("7 个状态各有中文名", () => {
    expect(activityStatusLabel("open")).toBe("报名中");
    expect(activityStatusLabel("full")).toBe("名额已满");
    expect(activityStatusLabel("ongoing")).toBe("进行中");
    expect(activityStatusLabel("completed")).toBe("已结束");
    expect(activityStatusLabel("cancelled")).toBe("已取消");
    expect(activityStatusLabel("offline")).toBe("已下架");
    expect(activityStatusLabel("draft")).toBe("尚未发布");
  });

  it("认不出来的状态不猜", () => {
    expect(activityStatusLabel("外星状态")).toBe("状态未知");
    expect(activityStatusLabel(undefined)).toBe("状态未知");
  });
});

describe("名额进度 —— 前端只按 enrolledCount / capacity 算", () => {
  it("百分比按 已报/名额 算", () => {
    expect(seatPercent(3, 4)).toBe(75);
    expect(seatPercent(2, 4)).toBe(50);
    expect(seatPercent(6, 8)).toBe(75);
  });

  it("**超编时封顶 100，负数归零**", () => {
    expect(seatPercent(9, 8)).toBe(100);
    expect(seatPercent(-1, 8)).toBe(0);
    expect(seatPercent(1, 0)).toBe(0);
  });
});

describe("席位标题行（设计稿：「已锁 3 / 4 席」+「剩余最后1席」）", () => {
  it("只剩 1 席时是告急", () => {
    expect(seatsHeadline(3, 4)).toEqual({
      locked: "已锁 3 / 4 席",
      remaining: "剩余最后1席",
      tight: true,
    });
  });

  it("还差多人时说出差几个", () => {
    expect(seatsHeadline(2, 4).remaining).toBe("还差 2 人成行");
  });

  it("满了就是满了", () => {
    expect(seatsHeadline(4, 4).remaining).toBe("名额已满");
  });
});

describe("费用模式的短标签 —— 不编金额", () => {
  it("三个模式各有说法", () => {
    expect(feeModeLabel("free")).toBe("无需费用");
    expect(feeModeLabel("aa")).toBe("线下自主AA");
    expect(feeModeLabel("fixed")).toBe("固定费用");
  });

  it("**标签里不含任何金额**", () => {
    expect(feeModeLabel("aa")).not.toMatch(/¥|元|\d/);
  });
});

describe("时间轴上的时刻 —— 都是真实的", () => {
  it("开始时刻取 HH:mm", () => {
    expect(formatClock("2026-11-21T01:00:00.000Z")).toMatch(/^\d{2}:\d{2}$/);
  });

  it("结束时刻 = 开始时刻 + 时长（与后端 ends_at 同一条算式）", () => {
    const start = new Date("2026-11-21T01:00:00.000Z");
    const end = new Date(start.getTime() + 120 * 60_000);
    const expected = `${String(end.getHours()).padStart(2, "0")}:${String(
      end.getMinutes(),
    ).padStart(2, "0")}`;
    expect(formatEndClock("2026-11-21T01:00:00.000Z", 120)).toBe(expected);
  });

  it("时间不可解析时返回空串（不编一个时刻）", () => {
    expect(formatClock("不是时间")).toBe("");
    expect(formatEndClock("不是时间", 120)).toBe("");
    expect(formatClock(undefined)).toBe("");
  });
});

describe("席位里那个人的信任文案 —— 设计稿：「信用94 · 新手友好」", () => {
  it("信用分 + 第一个偏好标签", () => {
    expect(
      participantTrustLabel({
        creditScore: 94,
        preferenceSubTags: ["新手友好", "羽毛球搭子"],
      }),
    ).toBe("信用分 94 · 新手友好");
  });

  it("没有偏好标签时只给信用分", () => {
    expect(
      participantTrustLabel({ creditScore: 96, preferenceSubTags: [] }),
    ).toBe("信用分 96");
  });

  it("**不编**没有的数据（信用分缺失时不显示 0）", () => {
    expect(participantTrustLabel({ creditScore: null })).toBe("");
  });
});

describe("详情页的位置文案 —— 设计稿给的是场地全名，不是光一个区", () => {
  it("区 + 场地都有 → 「区 · 场地」", () => {
    expect(
      activityLocationText({
        city: "上海",
        district: "徐汇",
        address: "龙腾大道 2555 号",
      }),
    ).toBe("徐汇 · 龙腾大道 2555 号");
  });

  it("只有场地 → 就是场地", () => {
    expect(
      activityLocationText({ city: "上海", district: null, address: "某处" }),
    ).toBe("某处");
  });

  it("只有区 → 就是区", () => {
    expect(
      activityLocationText({ city: "上海", district: "徐汇", address: null }),
    ).toBe("徐汇");
  });

  it("**不含距离**", () => {
    const text = activityLocationText({
      city: "上海",
      district: "徐汇",
      address: "龙腾大道 2555 号",
    });
    expect(text).not.toMatch(/km|公里/i);
  });
});

describe("活动类型胶囊 —— 设计稿是标签式文案，不是类目名", () => {
  it("有 tag 用**第一个** tag（设计稿：「羽毛球新手」「探店摄影」）", () => {
    expect(
      activityTypeLabel({
        category: "sports",
        tags: ["羽毛球", "新手", "周末"],
      }),
    ).toBe("羽毛球");
  });

  it("没有 tag 才退回类目名", () => {
    expect(activityTypeLabel({ category: "food", tags: [] })).toBe("美食");
    expect(activityTypeLabel({ category: "food", tags: [] })).not.toBe("food");
  });

  it("空 tag（只有空白符）当作没有", () => {
    expect(activityTypeLabel({ category: "sports", tags: ["  "] })).toBe(
      "运动",
    );
  });
});

describe("广场卡片封面左上那个 pill —— 区域，不是距离", () => {
  it("有区就用区", () => {
    expect(
      plazaRegionPill({ city: "上海", district: "浦东", address: "滨江大道" }),
    ).toBe("浦东");
  });

  it("没有区就退到地址", () => {
    expect(
      plazaRegionPill({ city: "上海", district: null, address: "滨江大道" }),
    ).toBe("滨江大道");
  });

  it("区与地址都没有就用城市", () => {
    expect(
      plazaRegionPill({ city: "上海", district: null, address: null }),
    ).toBe("上海");
  });

  it("**不含距离**", () => {
    const pill = plazaRegionPill({
      city: "上海",
      district: "浦东",
      address: "滨江大道",
    });
    expect(pill).not.toMatch(/km|公里|m\b/i);
  });
});
