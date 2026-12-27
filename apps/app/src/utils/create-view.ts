/**
 * 发起活动页的**展示层**格式化（2026-12-19 随 UI 对齐抽出）。
 *
 * ## 为什么抽出来
 *
 * 这两个函数**纯计算、无副作用**，但原先塞在 `.vue` 里 ⇒ 只能靠 e2e 间接覆盖。
 * 而它们恰恰是**最容易算错**的：
 * - 星期几（`getDay()`）与「跨年要不要带年份」的边界；
 * - `new Date("2026-10-28")` 会按 **UTC** 解析 ⇒ 本地会**差一天**
 *   （2026-11-15 的评测报告记过同一个坑：`toISOString().slice(0,10)` 当日历日是错的）。
 *
 * ⇒ 抽成纯函数，**直接单测**，不靠「肉眼看界面对不对」。
 */

/** 团长手机号格式（与后端 `PhoneSchema` 同一条）。 */
const PHONE_PATTERN = /^1[3-9]\d{9}$/;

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

/**
 * 友好日期（展示层）——「12月26日 周六」「2027年1月2日 周六」。
 *
 * ⚠️ **只给绝对日期，不给「本周六」「下周」这种相对表述**：
 * 相对表述会随「今天」漂移 —— 用户周三填周六，看到「本周六」，
 * 到了周六就变成「本周六」（同一天两种说法）或「下周六」（已经过了）。
 * 绝对日期永远指同一天。
 *
 * ⚠️ **必须按真实日期算**：设计稿画的是「10月28日」—— 那只是**稿子截图那天**的日期，
 * 写死的话每个用户看到的都是同一个过期日期。
 *
 * ⚠️ **跨年要带年份**：12 月填 1 月的日期时，「1月2日 周六」看不出是哪一年
 * ⇒ 年份不同就补上「2027年」。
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
  const weekday = WEEKDAY_NAMES[parsed.getDay()];
  // ⚠️ **跨年带年份** —— 「1月2日」看不出是哪一年
  if (parsed.getFullYear() !== now.getFullYear()) {
    return `${parsed.getFullYear()}年${md} ${weekday}`;
  }
  return `${md} ${weekday}`;
}

/**
 * 发局页的**开始时间能否提交**（纯函数，好单测）—— 「重新发起」的强制重选校验。
 *
 * ⚠️ **满足两件事才算可提交**：
 * - **必填**：日期与起止时刻**都非空**（`YYYY-MM-DD` + `HH:mm` + `HH:mm`）；
 * - **不早于当前**：`日期 + 开始时刻` 组成的**开始时刻**必须**晚于**此刻 ——
 *   否则就是「已经开始/已过去」的活动，后端会拒（也不能发一个刚开过的局）。
 *
 * @param date `YYYY-MM-DD`（发局页的 `date`）
 * @param startClock `HH:mm`（开始时刻）
 * @param endClock   `HH:mm`（结束时刻；要求**非空**但不参与「晚于当前」判定）
 * @param now        「现在」，默认取系统当前时间（**测试时显式传入**）
 */
export function startTimeInFuture(
  date: string,
  startClock: string,
  endClock: string,
  now: Date = new Date(),
): boolean {
  if (!date || !startClock || !endClock) return false;
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = startClock.split(":").map(Number);
  if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) return false;
  const at = new Date(y, m - 1, d, hh, mm, 0, 0);
  if (Number.isNaN(at.getTime())) return false;
  return at.getTime() > now.getTime();
}

/**
 * 团长联系方式的校验结果（null = 合法）。
 *
 * ⚠️ **区分「没填」与「格式不对」**（0013 起它是发局必填项）——
 * 两者都要拦，但给用户看的红字不一样。
 *
 * ⚠️ 格式口径与后端的 `PhoneSchema` **完全一致**（`1[3-9]\\d{9}`）——
 * 两边不一致就会出现「前端过了、后端拒」这种最难查的不一致。
 */
export function phoneErrorText(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "团长联系方式为必填项";
  if (!PHONE_PATTERN.test(trimmed)) {
    // ⚠️ **只说结论，不说规则**（2026-12-21 修）：
    // 原文案「手机号格式不对（11 位，以 1 开头，第二位 3–9）」把规则塞进了红字里 ——
    // 它既长（撑成两行 ⇒ 输入框与下方内容被顶动）又啰嗦（规则该写在 label 上，不是报错里）。
    return "请输入正确的11位手机号";
  }
  return null;
}

/**
 * 「采用 AI 文案」时**该写回什么**（纯函数，好单测）。
 *
 * ⚠️ **标题不能被静默覆盖**（2026-12-22 修）：
 * 用户自己写的标题是**他们的输入**，AI 只该**建议**。
 * 原实现点一次「采用此文案」就把 `title` 和 `description` **一起**换掉 ——
 * 用户填的标题**无声无息**被改掉了（而他点的按钮字面上只说「采用此文案」）。
 *
 * 规则：
 * - 标题**本来就是空的** ⇒ 可以直接回填 AI 标题（**没什么可覆盖的**）；
 * - 标题**已有内容** ⇒ 一律保留；要换成 AI 标题得**明确点「采用标题」**。
 *
 * @param current  用户当前填的标题与正文
 * @param preview  AI 的预览结果
 * @returns 写回后的标题与正文 + 「标题是否被 AI 顶替」（用于给不同的反馈）
 */
export function adoptAiCopywriting(
  current: { title: string; description: string },
  preview: { title: string; description: string },
): { title: string; description: string; titleAdopted: boolean } {
  const titleWasEmpty = current.title.trim() === "";
  return {
    title: titleWasEmpty ? preview.title : current.title,
    description: preview.description,
    titleAdopted: titleWasEmpty,
  };
}
