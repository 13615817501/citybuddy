/**
 * 「我参与的活动」列表的展示层映射（0015）。
 *
 * ## 为什么单独抽出来
 *
 * 个人中心那一栏的展示规则有**三处**容易踩：
 * ① 标题**不是**活动 id 前 8 位（那正是本轮要修的毛刺）；
 * ② 活动被删时标题为 `null` ⇒ 显示**占位文案**，**不编造**；
 * ③ 报名状态是**英文枚举**，界面上要中文。
 *
 * 抽成纯函数 ⇒ **能单测**（页面里内联的话，「活动被删」那一态很难被测到）。
 */
import type { MyEnrollmentDto } from "@citybuddy/api-client";
import { enrollmentStatusLabel } from "@/constants/enrollment-status";

/**
 * 活动已被删除时的占位文案。
 *
 * ⚠️ **不许回退到「活动 id 前 8 位」** —— 那是 0015 修掉的那个毛刺：
 * 用户看不懂那串字符，而且它**假装**自己知道是哪个活动。
 */
export const MY_ENROLLMENT_PLACEHOLDER = "该活动已下架或不存在";

/** 列表里的一行（已经能直接渲染）。 */
export interface MyEnrollmentViewItem {
  /** 活动 id —— 点击时用它跳详情页 */
  activityId: string;
  /** 活动标题；活动被删时是占位文案 */
  title: string;
  /** 活动开始时间；活动被删时是空串（**不编造**） */
  startsAtText: string;
  /** 报名状态的中文名 */
  statusText: string;
  /**
   * 这一条**能不能取消**（0020）——
   * 只有 true 时才渲染「取消报名」入口。
   */
  canCancel: boolean;
}

/**
 * 这一条报名**能不能取消**（0020）。
 *
 * ⚠️ 规则与服务端**同源**（`scheduledAt > now`）：
 *
 * - 状态必须是 **pending / confirmed**
 *   （已取消的本来就不在列表里；`attended` = 已参加，不该再取消）；
 * - 活动**还没开始**（含**恰好等于开始时刻**就算不可取消）；
 * - 活动被删了（`activityStartsAt === null`）⇒ **不可取消** ——
 *   活动都不在了，取消只会换来一个 404。
 */
export function canCancelMyEnrollment(row: MyEnrollmentDto): boolean {
  if (row.status !== "pending" && row.status !== "confirmed") return false;
  if (!row.activityStartsAt) return false;
  const startsAt = new Date(row.activityStartsAt).getTime();
  if (Number.isNaN(startsAt)) return false;
  return startsAt > Date.now();
}

/**
 * 「我参与的活动」⇒ 可渲染的列表项。
 *
 * ⚠️ **已取消的报名不展示** —— 那一栏是「我**参与**的活动」，
 * 不是报名历史（`c-end-profile` 的规格如此）。
 */
export function toMyEnrollmentViewItems(
  rows: readonly MyEnrollmentDto[],
): MyEnrollmentViewItem[] {
  return rows
    .filter((row) => row.status !== "cancelled")
    .map((row) => ({
      activityId: row.activityId,
      title: row.activityTitle ?? MY_ENROLLMENT_PLACEHOLDER,
      startsAtText: row.activityStartsAt
        ? formatActivityTime(row.activityStartsAt)
        : "",
      statusText: enrollmentStatusLabel(row.status),
      canCancel: canCancelMyEnrollment(row),
    }));
}

/**
 * 活动时间 → 「2026/12/1 09:00」这样的本地文案。
 *
 * ⚠️ **用本地时区** —— 活动时间是「用户当地的几点」，
 * 转成 UTC 反而会串日期。
 */
function formatActivityTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}
