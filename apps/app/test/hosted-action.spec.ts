import { describe, expect, it } from "vitest";
import { hostedActionOf } from "@/utils/hosted-action";

/**
 * 「我发起的」列表项**动作位**的单测（0019）。
 *
 * ⚠️ **这个规则最容易错在顺序上** ——
 * 一个**已取消**的局**也可能已经结束**（日期在过去），
 * 而「重新发起」必须**优先于**「导出报名表」
 * ⇒ 顺序错了，用户点到的就是另一个动作。
 */
const NOW = new Date(2026, 11, 27, 10, 0, 0, 0); // 2026-12-27（周日）

/** 造一个活动（只给这个规则要看的三个字段）。 */
function makeActivity(
  overrides: {
    status?: string;
    /** 相对 NOW 的天数（负数=过去） */
    daysFromNow?: number;
    hour?: number;
    durationMinutes?: number;
  } = {},
) {
  const start = new Date(NOW);
  start.setDate(start.getDate() + (overrides.daysFromNow ?? 3));
  start.setHours(overrides.hour ?? 19, 0, 0, 0);
  return {
    status: overrides.status ?? "open",
    scheduledAt: start.toISOString(),
    durationMinutes: overrides.durationMinutes ?? 120,
  };
}

describe("hostedActionOf —— 动作位三选一", () => {
  it("**已取消 ⇒ 重新发起**", () => {
    expect(hostedActionOf(makeActivity({ status: "cancelled" }), NOW)).toBe(
      "recreate",
    );
  });

  it("⚠️ **已取消**优先于「已结束」—— 取消过的局日期也可能在过去", () => {
    // ⚠️ **这条是顺序的红线** —— 已取消 + 已结束 ⇒ 仍是「重新发起」
    const activity = makeActivity({
      status: "cancelled",
      daysFromNow: -30,
      hour: 9,
    });
    expect(hostedActionOf(activity, NOW)).toBe("recreate");
  });

  it("**已结束 ⇒ 导出报名表**", () => {
    // 开始于 3 天前、时长 2 小时 ⇒ 早已结束
    const activity = makeActivity({ daysFromNow: -3, hour: 9 });
    expect(hostedActionOf(activity, NOW)).toBe("export");
  });

  it("**未开始、未取消 ⇒ 取消活动**", () => {
    expect(hostedActionOf(makeActivity({ daysFromNow: 3 }), NOW)).toBe(
      "cancel",
    );
  });

  it("**已下架 ⇒ 什么都不给**", () => {
    expect(hostedActionOf(makeActivity({ status: "offline" }), NOW)).toBe(
      "none",
    );
  });

  it("⚠️ **「已开始但未结束」仍然给「取消活动」** —— 点它会明确告诉用户", () => {
    // 开始于 1 小时前、时长 2 小时 ⇒ 开始了但还没结束
    const start = new Date(NOW);
    start.setHours(NOW.getHours() - 1);
    const activity = {
      status: "ongoing",
      scheduledAt: start.toISOString(),
      durationMinutes: 120,
    };
    // ⚠️ 这一档**故意保留**「取消活动」按钮 ——
    // 点它时前端会明确说明「活动已开始，无法取消」，
    // 而不是让按钮凭空消失（用户会以为是 bug）。
    expect(hostedActionOf(activity, NOW)).toBe("cancel");
  });

  it("**恰好在结束时刻**算已结束（与后端同一条边界）", () => {
    const start = new Date(NOW);
    start.setHours(NOW.getHours() - 2);
    const activity = {
      status: "open",
      scheduledAt: start.toISOString(),
      durationMinutes: 120,
    };
    expect(hostedActionOf(activity, NOW)).toBe("export");
  });
});
