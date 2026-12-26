import {
  endsAtOf,
  nextSaturday,
  scheduledAtOf,
  seedAnchor,
  type SeedActivityTiming,
} from "../prisma/seed-anchor";

/**
 * 种子活动的**时间锚点**的单测（2026-12-26 随 CI 事故补上）。
 *
 * ## 为什么值得有这条
 *
 * 2026-12-26 的 CI 挂在 `c07` 的「已报名者看联系方式」上：
 * 那条用例**要先报名成功**才搭得出前置条件，而它报名的种子活动
 * **那天上午已经开始了** ⇒ 报不了名 ⇒ 前置条件搭不出来。
 *
 * 根因在种子数据的时间锚点：`nextSaturday()` 在「今天是周六」时返回**今天**，
 * 于是 day-0 的活动（今早 09:00 那批）**当天上午就开始了**。
 * ⇒ 「在广场列表里」（`endsAt > now`）≠「**还能报名**」（`scheduledAt > now`）。
 *
 * ⚠️ 这段逻辑以前**只在 `seed.ts` 里**（顶层会 `main()` ⇒ import 就连库）
 * ⇒ **没法单测** ⇒ 只能靠人肉在真实 CI 上撞见。
 * ⇒ 现在抽成纯模块（`now` 由调用方传）⇒ **每个时间窗都能断言**。
 */

/** day-0 的那批种子活动（与 `seed.ts` 里的真实数据同形状）。 */
const DAY_0: SeedActivityTiming[] = [
  // 「周六滨江羽毛球新手局」—— c07 用它测「已报名者看联系方式」
  { daysFromSaturday: 0, hour: 9, durationMinutes: 120 },
  { daysFromSaturday: 0, hour: 9, durationMinutes: 120 },
  { daysFromSaturday: 0, hour: 14, durationMinutes: 150 },
];

/** 2026-12-26 是**周六**（e2e 依赖「最近的周六」这个语义）。 */
function saturdayAt(hour: number, minute = 0): Date {
  const d = new Date(2026, 11, 26, hour, minute, 0, 0);
  // ⚠️ 断言前置：这段测试只在「2026-12-26 确实是周六」时成立
  expect(d.getDay()).toBe(6);
  return d;
}

describe("seedAnchor —— day-0 的活动必须**还能报名**", () => {
  it("周六**一大早**跑（day-0 活动还没开始）⇒ 锚点就是当天", () => {
    const now = saturdayAt(7, 0);
    const anchor = seedAnchor(DAY_0, now);

    expect(anchor.getDate()).toBe(26);
    expect(anchor.getMonth()).toBe(11);
    // day-0 的活动在锚点上还没开始 ⇒ **能报名**
    expect(scheduledAtOf(anchor, DAY_0[0]).getTime()).toBeGreaterThan(
      now.getTime(),
    );
  });

  it("⚠️ 周六**上午**跑（day-0 活动**已开始**）⇒ 锚点顺延一周", () => {
    /**
     * ⚠️ **这就是 2026-12-26 CI 挂掉的那个窗口** ——
     * seed 跑在 10:55，day-0 的活动 09:00 就开始了。
     *
     * 原来的判据是「**还没结束**」⇒ 11:00 > 10:55 ⇒ **不顺延**
     * ⇒ 活动停在当天 09:00 ⇒ **已经开始、报不了名**
     * ⇒ 依赖「先报名」的 e2e 搭不出前置条件 ⇒ 挂。
     *
     * 现在的判据是「**还没开始**」⇒ 09:00 ≤ 10:55 ⇒ **顺延一周**
     * ⇒ day-0 的活动回到下一个周六的 09:00 ⇒ **又能报名了**。
     */
    const now = saturdayAt(10, 55);
    const anchor = seedAnchor(DAY_0, now);

    expect(anchor.getDate()).toBe(2); // 下个月 2 号 = 下一个周六
    expect(anchor.getMonth()).toBe(0);
    expect(scheduledAtOf(anchor, DAY_0[0]).getTime()).toBeGreaterThan(
      now.getTime(),
    );
  });

  it("周六**下午**跑（day-0 活动已结束）⇒ 锚点顺延一周（原来就有这条）", () => {
    const now = saturdayAt(12, 0);
    const anchor = seedAnchor(DAY_0, now);

    expect(anchor.getDate()).toBe(2);
    expect(endsAtOf(anchor, DAY_0[0]).getTime()).toBeGreaterThan(now.getTime());
  });

  it("**不是周六**跑 ⇒ 锚点是「本周六」（day-0 活动还远着，不顺延）", () => {
    // 2026-12-23 是周三
    const now = new Date(2026, 11, 23, 10, 0, 0, 0);
    expect(now.getDay()).toBe(3);

    const anchor = seedAnchor(DAY_0, now);

    expect(anchor.getDay()).toBe(6);
    expect(anchor.getDate()).toBe(26);
  });

  it("**不变量**：任何时刻跑，day-0 的活动都**还没开始**（⇒ 一定还能报名）", () => {
    // ⚠️ 逐**小时**扫一整天 —— 边界在哪一小时不重要，
    // 重要的是**任何时刻**跑都不该出现「已开始却报不了名」。
    for (let hour = 0; hour < 24; hour += 1) {
      const now = saturdayAt(hour, 30);
      const anchor = seedAnchor(DAY_0, now);
      for (const activity of DAY_0) {
        // ⚠️ 失败时把时刻打出来（jest 的 toBeGreaterThan 不接受自定义消息）
        expect(scheduledAtOf(anchor, activity).getTime()).toBeGreaterThan(
          now.getTime(),
        );
        expect(endsAtOf(anchor, activity).getTime()).toBeGreaterThan(
          now.getTime(),
        );
      }
    }
  });
});

describe("nextSaturday", () => {
  it("今天就是周六 ⇒ 返回今天", () => {
    const saturday = nextSaturday(saturdayAt(7));
    expect(saturday.getDate()).toBe(26);
    expect(saturday.getHours()).toBe(0);
  });

  it("周三 ⇒ 返回**本周**六", () => {
    const saturday = nextSaturday(new Date(2026, 11, 23, 10));
    expect(saturday.getDate()).toBe(26);
  });
});
