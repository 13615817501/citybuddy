import { describe, expect, it, vi, afterEach } from "vitest";
import type { MyEnrollmentDto } from "@citybuddy/api-client";
import {
  MY_ENROLLMENT_PLACEHOLDER,
  canCancelMyEnrollment,
  toMyEnrollmentViewItems,
} from "@/utils/enrollment-view";
import { enrollmentStatusLabel } from "@/constants/enrollment-status";

/**
 * 「我参与的活动」展示层的单测（0015）。
 *
 * ⚠️ **这三条是本轮的核心不变量**：
 * ① 标题是**活动标题**，**不是** id 前 8 位（那是要修掉的毛刺）；
 * ② 活动被删（标题 `null`）⇒ 显示占位文案，**不编造、不用 id 前 8 位**；
 * ③ 报名状态显示**中文**，不是英文枚举直出。
 */

/** 造一条「我的报名」记录（字段按 `MyEnrollmentDto` 的形状）。 */
function makeRow(overrides: Partial<MyEnrollmentDto> = {}): MyEnrollmentDto {
  return {
    id: "e-1",
    activityId: "728185bc-1111-4111-8111-111111111111",
    userId: "u-1",
    userNickname: "搭子",
    status: "confirmed",
    activityTitle: "周六羽毛球新手局",
    activityStartsAt: "2026-12-26T09:00:00.000Z",
    emergencyContactName: "张三",
    emergencyContactPhone: "******",
    agreementAcceptedAt: "2026-11-01T09:00:00.000Z",
    createdAt: "2026-11-01T09:00:00.000Z",
    ...overrides,
  };
}

describe("toMyEnrollmentViewItems", () => {
  it("标题显示**活动标题**，不是 id 前 8 位", () => {
    const [item] = toMyEnrollmentViewItems([makeRow()]);

    expect(item.title).toBe("周六羽毛球新手局");
    // ⚠️ 0015 修的就是这个：页面曾经把 `activityId.slice(0, 8)` 当标题
    expect(item.title).not.toContain("728185bc");
  });

  it("活动已被删除（标题为 null）⇒ 显示占位文案，**不编造、不用 id 前 8 位**", () => {
    const [item] = toMyEnrollmentViewItems([
      makeRow({ activityTitle: null, activityStartsAt: null }),
    ]);

    expect(item.title).toBe(MY_ENROLLMENT_PLACEHOLDER);
    expect(item.title).toBe("该活动已下架或不存在");
    expect(item.title).not.toContain("728185bc");
    // ⚠️ 活动被删 ⇒ **没有时间**（不编一个）
    expect(item.startsAtText).toBe("");
  });

  it("报名状态显示**中文**，不是英文枚举直出", () => {
    // ⚠️ **只列会出现在这一栏里的状态** ——
    // `cancelled` 会被过滤掉（见下一条），它到不了这里。
    const cases: Array<[MyEnrollmentDto["status"], string]> = [
      ["pending", "待确认"],
      ["confirmed", "已确认"],
      ["attended", "已参加"],
    ];

    for (const [status, expected] of cases) {
      const [item] = toMyEnrollmentViewItems([makeRow({ status })]);
      expect(item.statusText).toBe(expected);
      // ⚠️ 不许把英文枚举直出
      expect(item.statusText).not.toBe(status);
    }
  });

  it("「已取消」这个文案在映射表里也有（列表虽然过滤掉它）", () => {
    expect(enrollmentStatusLabel("cancelled")).toBe("已取消");
  });

  it("**已取消的报名不展示**（那一栏是「我参与的活动」，不是报名历史）", () => {
    const items = toMyEnrollmentViewItems([
      makeRow({ id: "e-1", status: "cancelled" }),
      makeRow({ id: "e-2", status: "confirmed" }),
    ]);

    expect(items).toHaveLength(1);
    expect(items[0].activityId).toBe(makeRow().activityId);
  });

  it("活动 id 保留下来（点击时用它跳详情页）", () => {
    const [item] = toMyEnrollmentViewItems([makeRow()]);

    expect(item.activityId).toBe("728185bc-1111-4111-8111-111111111111");
  });

  it("活动时间按**本地时区**渲染（不转 UTC 串日期）", () => {
    // 2026-12-26T09:00:00Z = 本地 17:00（东八区）⇒ 日期仍是 12-26
    const [item] = toMyEnrollmentViewItems([makeRow()]);

    expect(item.startsAtText).toMatch(/^2026\/12\/26 \d{2}:\d{2}$/);
  });
});

/**
 * 「取消报名」入口的可见性（0020）。
 *
 * ⚠️ **时间一律相对「现在」** —— 写死的日期会过期，
 * 到那天这些用例就全变成「活动已结束 ⇒ 不显示」，看着像功能坏了。
 */
describe("canCancelMyEnrollment —— 「我参与的」列表里的取消入口", () => {
  const HOUR = 3600_000;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** 未开始 / 已开始 的活动时间（相对现在）。 */
  function startsAt(offsetMs: number): string {
    return new Date(Date.now() + offsetMs).toISOString();
  }

  it("未开始 + pending / confirmed ⇒ **可以取消**", () => {
    for (const status of ["pending", "confirmed"] as const) {
      expect(
        canCancelMyEnrollment(
          makeRow({ status, activityStartsAt: startsAt(HOUR) }),
        ),
      ).toBe(true);
    }
  });

  it("**活动已开始** ⇒ 不显示入口（点了必定被拒）", () => {
    expect(
      canCancelMyEnrollment(
        makeRow({ status: "confirmed", activityStartsAt: startsAt(-HOUR) }),
      ),
    ).toBe(false);
  });

  it("**恰好等于开始时刻** ⇒ 不显示（与服务端同口径）", () => {
    const at = new Date("2026-12-01T09:00:00Z");
    vi.spyOn(Date, "now").mockReturnValue(at.getTime());
    expect(
      canCancelMyEnrollment(
        makeRow({ status: "confirmed", activityStartsAt: at.toISOString() }),
      ),
    ).toBe(false);
  });

  it("状态是 **attended**（已参加）⇒ 不显示", () => {
    expect(
      canCancelMyEnrollment(
        makeRow({ status: "attended", activityStartsAt: startsAt(HOUR) }),
      ),
    ).toBe(false);
  });

  it("**活动已被删除**（没有开始时间）⇒ 不显示（取消只会换来 404）", () => {
    expect(
      canCancelMyEnrollment(
        makeRow({ status: "confirmed", activityStartsAt: null }),
      ),
    ).toBe(false);
  });

  it("列表项把「能不能取消」带出来（页面据此渲染入口）", () => {
    const [cancellable] = toMyEnrollmentViewItems([
      makeRow({
        id: "e-1",
        status: "confirmed",
        activityStartsAt: startsAt(HOUR),
      }),
    ]);
    const [started] = toMyEnrollmentViewItems([
      makeRow({
        id: "e-2",
        status: "confirmed",
        activityStartsAt: startsAt(-HOUR),
      }),
    ]);

    expect(cancellable.canCancel).toBe(true);
    expect(started.canCancel).toBe(false);
  });
});
