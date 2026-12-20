import { describe, expect, it } from "vitest";
import { PhoneSchema } from "../src/contracts/common";
import { WechatLoginRequestSchema } from "../src/contracts/auth";
import {
  CreateActivitySchema,
  ActivitySchema,
} from "../src/contracts/activity";
import { CreateReportSchema } from "../src/contracts/trust";

/** 一份合法的发局请求（后面按用例覆盖某个字段）。 */
function createPayload(overrides: Record<string, unknown> = {}) {
  return {
    title: "周六羽毛球局",
    category: "sports",
    city: "上海",
    // ⚠️ **活动区域与团长联系方式是发局必填**（0013）——
    // 缺了它们，下面「省略坐标也能通过」那条用例会因为**别的**字段失败而变成假绿。
    district: "浦东",
    hostContactPhone: "13800138000",
    latitude: 31.226,
    longitude: 121.501,
    scheduledAt: "2026-12-05T09:00:00.000Z",
    capacity: 8,
    ...overrides,
  };
}

describe("PhoneSchema", () => {
  it("接受合法的大陆手机号", () => {
    expect(PhoneSchema.safeParse("13800138000").success).toBe(true);
    expect(PhoneSchema.safeParse("19912345678").success).toBe(true);
  });

  it("拒绝格式不合法的手机号", () => {
    for (const bad of [
      "12345678901", // 第二位是 0
      "1380013800", // 10 位
      "138001380000", // 12 位
      "1380013800a", // 带字母
      " 13800138000", // 带空格
      "",
    ]) {
      expect(PhoneSchema.safeParse(bad).success, `不该通过：${bad}`).toBe(
        false,
      );
    }
  });

  /**
   * 登录手机号与 `PhoneSchema` 必须是**同一套判定标准** ——
   * 否则会出现「前端校验过了、后端校验不过」这种以最难查的形式出现的不一致。
   */
  it("登录手机号与 PhoneSchema 的判定结果一致", () => {
    const samples = [
      "13800138000",
      "19912345678",
      "12345678901",
      "1380013800",
      "1380013800a",
      "",
    ];
    for (const sample of samples) {
      const bySchema = PhoneSchema.safeParse(sample).success;
      const byLogin = WechatLoginRequestSchema.safeParse({
        code: "x",
        phone: sample,
      }).success;
      expect(byLogin, `与 PhoneSchema 不一致：${sample}`).toBe(bySchema);
    }
  });
});

describe("CreateActivitySchema 的团长联系方式", () => {
  it("接受合法手机号", () => {
    const result = CreateActivitySchema.safeParse(
      createPayload({ hostContactPhone: "13800138000" }),
    );
    expect(result.success).toBe(true);
  });

  it("拒绝非法手机号", () => {
    const result = CreateActivitySchema.safeParse(
      createPayload({ hostContactPhone: "12345" }),
    );
    expect(result.success).toBe(false);
  });

  it("**不能**省略团长联系方式（0013 起为发局必填）", () => {
    const payload = createPayload();
    delete (payload as Record<string, unknown>).hostContactPhone;
    expect(CreateActivitySchema.safeParse(payload).success).toBe(false);
  });

  it("**不能**省略活动区域（0013 起为发局必填）", () => {
    const payload = createPayload();
    delete (payload as Record<string, unknown>).district;
    expect(CreateActivitySchema.safeParse(payload).success).toBe(false);
  });
});

describe("CreateActivitySchema 的坐标", () => {
  it("省略坐标也能通过", () => {
    const payload = createPayload();
    delete (payload as Record<string, unknown>).latitude;
    delete (payload as Record<string, unknown>).longitude;
    expect(CreateActivitySchema.safeParse(payload).success).toBe(true);
  });

  it("ActivitySchema 的坐标可以是 null", () => {
    const result = ActivitySchema.safeParse({
      id: "00000000-0000-4000-8000-000000000001",
      hostId: "00000000-0000-4000-8000-000000000002",
      hostNickname: "团长",
      hostCreditScore: 80,
      title: "标题",
      category: "sports",
      city: "上海",
      latitude: null,
      longitude: null,
      scheduledAt: "2026-12-05T09:00:00.000Z",
      capacity: 8,
      createdAt: "2026-11-23T00:00:00.000Z",
    });
    expect(result.success).toBe(true);
  });
});

describe("CreateReportSchema", () => {
  it("接受活动与用户两种举报对象", () => {
    for (const targetType of ["activity", "user"] as const) {
      const result = CreateReportSchema.safeParse({
        targetType,
        targetId: "00000000-0000-4000-8000-000000000003",
        reason: "联系方式被滥用",
      });
      expect(result.success, `不该失败：${targetType}`).toBe(true);
    }
  });

  it("举报原因不能为空", () => {
    expect(
      CreateReportSchema.safeParse({
        targetType: "activity",
        targetId: "00000000-0000-4000-8000-000000000003",
        reason: "",
      }).success,
    ).toBe(false);
  });

  it("举报原因超过 500 字不通过", () => {
    expect(
      CreateReportSchema.safeParse({
        targetType: "activity",
        targetId: "00000000-0000-4000-8000-000000000003",
        reason: "啊".repeat(501),
      }).success,
    ).toBe(false);
  });
});
