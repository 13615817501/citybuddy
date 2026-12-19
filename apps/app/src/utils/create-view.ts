/**
 * 发起活动页的**展示层**格式化（2026-12-19 随 UI 对齐抽出）。
 *
 * ## 为什么抽出来
 *
 * 这两个函数**纯计算、无副作用**，但原先塞在 `.vue` 里 ⇒ 只能靠 e2e 间接覆盖。
 * 而它们恰恰是**最容易算错**的：
 * - 「本周六」跨周、跨月、跨年时的边界；
 * - `new Date("2026-10-28")` 会按 **UTC** 解析 ⇒ 本地会**差一天**
 *   （2026-11-15 的评测报告记过同一个坑：`toISOString().slice(0,10)` 当日历日是错的）。
 *
 * ⇒ 抽成纯函数，**直接单测**，不靠「肉眼看界面对不对」。
 */

/** 星期名（索引 = `Date.getDay()`，0 = 周日）。 */
export const WEEKDAY_NAMES = [
  "周日",
  "周一",
  "周二",
  "周三",
  "周四",
  "周五",
  "周六",
] as const;

/**
 * `YYYY-MM-DD` → **本地** Date。
 *
 * ⚠️ **不能用 `new Date(str)`** —— 那样按 UTC 解析，
 * 在东八区会变成**前一天**（UTC 00:00 → 本地 08:00 是同一天，
 * 但 UTC 解析 `2026-10-28` 得到的是 UTC 的 10-28，本地显示 10-28 08:00 ——
 * 更糟的是**负时区**会差一天）。本地构造没有这个问题。
 *
 * ⚠️ 格式不合法返回 `null`（不抛错）—— 调用方据此退回朴素日期显示。
 */
export function parseYmd(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [, y, m, d] = match;
  const parsed = new Date(Number(y), Number(m) - 1, Number(d));
  if (Number.isNaN(parsed.getTime())) return null;
  // ⚠️ **回校**：`2026-02-31` 会被 Date 滚成 3 月 3 日 ⇒ 那不是合法日期
  if (
    parsed.getFullYear() !== Number(y) ||
    parsed.getMonth() !== Number(m) - 1 ||
    parsed.getDate() !== Number(d)
  ) {
    return null;
  }
  return parsed;
}

/** 本周一 00:00（本地）—— 「本周」的基准。 */
export function startOfWeek(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const offset = (x.getDay() + 6) % 7; // 周一 = 0
  x.setDate(x.getDate() - offset);
  return x;
}

/** 本地零点（用来算「今天」的日期差）。 */
function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * 友好日期（展示层）——「今天 10月28日」「本周六 11月4日」「下周三 12月2日」。
 *
 * ⚠️ **必须按真实日期算**：设计稿画的是「10月28日」—— 那只是**稿子截图那天**的日期，
 * 写死的话每个用户看到的都是同一个过期日期。
 *
 * ⚠️ **跨月/跨年是对的**：「M月D日」取自**目标日期**，不是今天 + 天数。
 *
 * ⚠️ **算不出来就退回 `YYYY-MM-DD`** —— 显示一个朴素但正确的日期，
 * 永远好过显示一个错的。
 *
 * @param value `YYYY-MM-DD` 字符串（发局页的 `date` 字段）
 * @param now   「现在」，默认取系统当前时间（**测试时显式传入**）
 */
export function friendlyDate(value: string, now: Date = new Date()): string {
  const parsed = parseYmd(value);
  if (!parsed) return value || "选择日期";

  const md = `${parsed.getMonth() + 1}月${parsed.getDate()}日`;
  const today = startOfDay(now);
  const dayDiff = Math.round(
    (startOfDay(parsed).getTime() - today.getTime()) / 86400000,
  );
  if (dayDiff === 0) return `今天 ${md}`;
  if (dayDiff === 1) return `明天 ${md}`;

  const weekDiff = Math.round(
    (startOfWeek(parsed).getTime() - startOfWeek(today).getTime()) /
      (7 * 86400000),
  );
  // ⚠️ 去掉星期名里的「周」字：`WEEKDAY_NAMES` 是「周六」，拼接是「本周周六」，
  // 重复了一个「周」。设计稿是「本周六 / 下周六」→ 只留最后那个字。
  const day = WEEKDAY_NAMES[parsed.getDay()].replace("周", "");
  if (weekDiff === 0) return `本周${day} ${md}`;
  if (weekDiff === 1) return `下周${day} ${md}`;
  // ⚠️ 更远 ⇒ 只给「M月D日」（不说「第几周」—— 超出两周时「下下周」也不够用）
  return md;
}
