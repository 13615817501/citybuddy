/**
 * 种子活动的**时间锚点** —— 纯函数，**不碰数据库**。
 *
 * ## 为什么单独抽出来
 *
 * 这段逻辑曾经**只在 `seed.ts` 里**，于是：
 * ① 没法写单测（`seed.ts` 顶层会 `main()` ⇒ import 就会连库）；
 * ② 于是它的边界**只能靠人肉发现** —— 2026-12-26 CI 就撞上了：
 * 「周六上午跑 seed ⇒ day-0 活动**已开始**（还能在广场里看到，但**报不了名**）
 * ⇒ 依赖「报名后才看得到联系方式」的 e2e **搭不出前置条件** ⇒ 挂。
 *
 * ⇒ 抽成纯模块 ⇒ `now` 由调用方传 ⇒ **每个时间窗都能单测**。
 */

/** 种子活动里与时间有关的字段（本模块只需要这几个）。 */
export interface SeedActivityTiming {
  /** 相对「锚点周六」的天数偏移（0=周六 1=周日 …，负数=上周）。 */
  daysFromSaturday: number;
  /** 当天的开始时刻（小时）。 */
  hour: number;
  /** 时长（分钟）。 */
  durationMinutes: number;
}

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

/**
 * 最近的周六（今天若是周六则取今天）。
 *
 * ⚠️ **「今天若是周六」有个坑**：`daysFromSaturday: 0` 的活动（今早 09:00 那批）
 * 在**当天上午**就结束了，而广场列表按 `endsAt > now` 过滤
 * （`activity.repository.ts` + 前端 `isListableActivity` 两道）
 * → 它们**当天就查不到**，连官方种子活动也会消失。
 * → `seedAnchor()` 会在这种情况下把锚点顺延一周。
 */
export function nextSaturday(now: Date): Date {
  const saturday = new Date(now);
  saturday.setDate(now.getDate() + ((6 - now.getDay() + 7) % 7));
  saturday.setHours(0, 0, 0, 0);
  return saturday;
}

/** 某个活动在锚点上的**开始时刻**。 */
export function scheduledAtOf(anchor: Date, a: SeedActivityTiming): Date {
  const scheduledAt = new Date(anchor.getTime() + a.daysFromSaturday * DAY);
  scheduledAt.setHours(a.hour, 0, 0, 0);
  return scheduledAt;
}

/** 某个活动在锚点上的**结束时刻**（= 开始 + 时长，与后端同一条算式）。 */
export function endsAtOf(anchor: Date, a: SeedActivityTiming): Date {
  return new Date(
    scheduledAtOf(anchor, a).getTime() + a.durationMinutes * 60_000,
  );
}

/**
 * 种子活动的锚点 —— 「最近的周六」，**但 day-0 的活动必须还能报名**。
 *
 * ## 为什么判据是「**还没开始**」而不是「还没结束」
 *
 * 广场列表按 `endsAt > now` 过滤 ⇒ day-0 的活动**结束前一直都在列表里**。
 * ⚠️ **但「在列表里」≠「能报名」** ——
 * 活动**开始**之后就不能报名了（CTA 禁用、后端也拒）。
 *
 * 而 e2e 里有**依赖「能报名」**的用例
 * （`c07` 的「已报名者看联系方式」要先报名成功才搭得出前置条件）。
 * ⇒ day-0 的活动在锚点上必须**还没开始**，
 * 否则「周六上午跑完 seed、下午跑 e2e」就会挂
 * （2026-12-26 的 CI 就是这么挂的：seed 跑在 10:55、day-0 活动 09:00 就开始了）。
 *
 * ⚠️ **这个判据比原来的「还没结束」更强**（开始 ≤ 结束 ⇒
 * 「已开始」必然也满足「已结束」的判据）⇒ 原来那种情形**仍然被覆盖**。
 *
 * 顺延**不改变星期几**，所以「周末 / 晚上 / 白天」这类时间约束仍可复现。
 */
export function seedAnchor(
  activities: readonly SeedActivityTiming[],
  now: Date,
): Date {
  const saturday = nextSaturday(now);

  // day-0 活动里**最早开始**的那个 —— 锚点必须让它还能报名
  // ⚠️ 用**毫秒数**累加，别用 `new Date(Infinity)` 当初值 ——
  // 那是 Invalid Date（getTime() 返回 NaN），任何比较都是 false，
  // 「顺延一周」的分支就永远不会触发（踩过）。
  const day0 = activities.filter((a) => a.daysFromSaturday === 0);
  const earliestDay0Start = day0.reduce((min, a) => {
    const start = scheduledAtOf(saturday, a).getTime();
    return start < min ? start : min;
  }, Number.POSITIVE_INFINITY);

  if (earliestDay0Start <= now.getTime()) {
    saturday.setDate(saturday.getDate() + 7);
  }
  return saturday;
}
