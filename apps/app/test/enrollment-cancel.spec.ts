/**
 * 取消报名（0020）的展示层单测。
 *
 * 钉住两条：
 *  · 「取消报名」入口的**可见性**与服务端判定同源（开始前才显示）；
 *  · 取消失败的**逐码话术**（不与报名的话术混用）。
 */
import { describe, expect, it, vi, afterEach } from "vitest";
import type { ActivityDto } from "@citybuddy/api-client";
import {
  enrollmentCancelErrorMessage,
  enrollmentCancelVisible,
  ENROLLMENT_CANCEL_ERROR_FALLBACK,
  ENROLLMENT_CANCEL_ERROR_MESSAGES,
} from "@/utils/activity-view";

const HOUR = 3600_000;

function activity(partial: Partial<ActivityDto>): ActivityDto {
  return {
    id: "00000000-0000-4000-8000-000000000020",
    hostId: "00000000-0000-4000-8000-000000000001",
    hostNickname: "搭子",
    hostAvatarUrl: null,
    hostCreditScore: 90,
    hostRatingAverage: 4.5,
    hostRatingCount: 12,
    category: "sports",
    title: "羽毛球新手局",
    description: "",
    city: "杭州",
    district: "西湖区",
    address: "浙大紫金港",
    venueNotes: "",
    equipmentNotes: "",
    meetingFeature: "",
    scheduledAt: new Date(Date.now() + HOUR).toISOString(),
    durationMinutes: 120,
    feeMode: "free",
    feeCents: null,
    capacity: 5,
    enrolledCount: 3,
    status: "open",
    coverUrl: null,
    coverKey: null,
    createdAt: new Date().toISOString(),
    ...partial,
  };
}

describe("enrollmentCancelVisible —— 取消报名入口的可见性", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("已报名 + 活动开始前 ⇒ **显示**", () => {
    expect(enrollmentCancelVisible(activity({}), true, false)).toBe(true);
  });

  it("没报名 ⇒ 不显示", () => {
    expect(enrollmentCancelVisible(activity({}), false, false)).toBe(false);
  });

  it("发起人 ⇒ 不显示（发起人本来就不能报名）", () => {
    expect(enrollmentCancelVisible(activity({}), true, true)).toBe(false);
  });

  it("活动已开始 ⇒ 不显示", () => {
    const started = activity({
      scheduledAt: new Date(Date.now() - HOUR).toISOString(),
    });
    expect(enrollmentCancelVisible(started, true, false)).toBe(false);
  });

  it("**恰好等于开始时刻** ⇒ 不显示（与服务端同口径）", () => {
    const scheduledAt = new Date("2026-12-01T09:00:00Z");
    vi.spyOn(Date, "now").mockReturnValue(scheduledAt.getTime());
    const a = activity({ scheduledAt: scheduledAt.toISOString() });
    expect(enrollmentCancelVisible(a, true, false)).toBe(false);
  });

  it("活动已取消 ⇒ 不显示", () => {
    expect(
      enrollmentCancelVisible(activity({ status: "cancelled" }), true, false),
    ).toBe(false);
  });

  it("活动已下架 ⇒ 不显示", () => {
    expect(
      enrollmentCancelVisible(activity({ status: "offline" }), true, false),
    ).toBe(false);
  });
});

describe("enrollmentCancelErrorMessage —— 取消失败的话术", () => {
  it("逐码给独立话术", () => {
    expect(enrollmentCancelErrorMessage("ENROLLMENT_CANCEL_CLOSED")).toBe(
      "活动已开始，不能取消报名",
    );
    expect(enrollmentCancelErrorMessage("ENROLLMENT_CANCELLED")).toBe(
      "报名已经取消过了",
    );
    expect(enrollmentCancelErrorMessage("ENROLLMENT_NOT_FOUND")).toBe(
      "你未报名该活动",
    );
  });

  it("**不与报名的话术混用** —— 「报名已截止」不是取消失败该说的话", () => {
    expect(enrollmentCancelErrorMessage("ENROLLMENT_CANCEL_CLOSED")).not.toBe(
      "报名已截止",
    );
  });

  it("未知码 / 没有码 ⇒ 兜底话术（不静默）", () => {
    expect(enrollmentCancelErrorMessage("WHATEVER")).toBe(
      ENROLLMENT_CANCEL_ERROR_FALLBACK,
    );
    expect(enrollmentCancelErrorMessage(undefined)).toBe(
      ENROLLMENT_CANCEL_ERROR_FALLBACK,
    );
  });

  it("表里的每个码都有话术（不漏）", () => {
    for (const code of Object.keys(ENROLLMENT_CANCEL_ERROR_MESSAGES)) {
      expect(enrollmentCancelErrorMessage(code)).toBeTruthy();
    }
  });
});
