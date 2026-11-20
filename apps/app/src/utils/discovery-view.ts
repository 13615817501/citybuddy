/**
 * 找局页的**展示层纯函数** —— 文案格式化与状态判定。
 *
 * 全部抽成纯函数是为了**能在 node 环境单测**（apps/app 的 vitest 是 node 环境，
 * 组件测不了，但「缺预算时显示什么」这种事必须钉住）。
 */
import type { ActivityDto } from "@citybuddy/api-client";

/** 页面处于哪种状态 —— **四态齐全，失败与空严格分开**，外加「还没搜」这一态。 */
export type ResultState = "idle" | "loading" | "error" | "empty" | "success";

/**
 * 由请求状态与结果算出页面状态。
 *
 * ⚠️ **失败与空必须分开**（`0008a-1` 的 D8 已经立过这条规矩）：
 * 把超时显示成「没有数据」是**骗用户**。
 *
 * ⚠️ **`idle`（还没搜过）不能显示成「空」** ——
 * 用户刚进页面还没点搜索，就说「没有符合条件的活动」是**假消息**。
 */
export function deriveResultState(input: {
  searched: boolean;
  loading: boolean;
  failed: boolean;
  itemCount: number;
}): ResultState {
  if (input.loading) return "loading";
  if (input.failed) return "error";
  if (!input.searched) return "idle";
  if (input.itemCount === 0) return "empty";
  return "success";
}

/** 费用模式。 */
export type FeeMode = "free" | "aa" | "fixed";

/**
 * 费用的展示文案。
 *
 * @returns 例如「AA制 ¥38/人」「免费」「¥50」「费用待定」
 */
export function formatFee(
  feeMode: FeeMode | undefined,
  feeCents: number | null | undefined,
): string {
  const mode = feeMode ?? "free";
  if (mode === "free") return "免费";
  if (feeCents === null || feeCents === undefined) return "费用待定";
  const amount = Math.round(feeCents / 100);
  return mode === "aa" ? `AA制 ¥${amount}/人` : `¥${amount}`;
}

/** 名额的展示文案。 */
export interface SeatsView {
  /** 「已报 3/4 人」 */
  enrolled: string;
  /** 剩余名额的提示；满了就没有这一项 */
  remaining: string | null;
  /** 剩余名额是不是「告急」（只剩 1 席）—— 决定用不用警示色 */
  tight: boolean;
}

/**
 * 名额的展示文案。
 *
 * ⚠️ 「已报 N/M 人」里的 N 是**报名条数**（含已取消的），
 * M 是**名额上限** —— 不是「成局了几场」（`0006c` 的「别把报名数写成报名条数」）。
 */
export function formatSeats(
  enrolledCount: number,
  capacity: number,
): SeatsView {
  const left = Math.max(0, capacity - enrolledCount);
  const enrolled = `已报 ${enrolledCount}/${capacity} 人`;
  if (left === 0) {
    return { enrolled, remaining: "已满", tight: false };
  }
  if (left === 1) {
    return { enrolled, remaining: "仅剩 1 席", tight: true };
  }
  return { enrolled, remaining: "尚有空位", tight: false };
}

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

/**
 * 活动时间的中文表述 —— 「周六 14:00」。
 *
 * ⚠️ **手写格式化，不用 `toLocaleString`** ——
 * 各端（尤其微信小程序）的 locale 输出不一致，还可能带一堆后缀。
 */
export function formatActivityTime(
  scheduledAt: string | undefined,
  durationMinutes?: number,
): string {
  if (!scheduledAt) return "时间待定";
  const date = new Date(scheduledAt);
  if (Number.isNaN(date.getTime())) return "时间待定";

  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  const day = `${WEEKDAYS[date.getDay()]} ${hour}:${minute}`;

  if (!durationMinutes || durationMinutes <= 0) return day;
  const end = new Date(date.getTime() + durationMinutes * 60_000);
  const endHour = String(end.getHours()).padStart(2, "0");
  const endMinute = String(end.getMinutes()).padStart(2, "0");
  return `${day}-${endHour}:${endMinute}`;
}

/**
 * 团长徽章上的字 —— 昵称的**首字**。
 *
 * ⚠️ 设计稿画的是团长的**头像照片**，但 `ActivityDto` 里**没有头像字段**
 * （只有 `hostNickname` / `hostCreditScore` / `hostRatingAverage`）。
 * → 用昵称首字做一个圆形徽章，**不假装那是照片**（design.md D2）。
 */
export function hostInitial(nickname: string | undefined | null): string {
  const name = (nickname ?? "").trim();
  if (!name) return "?";
  return name.slice(0, 1);
}

/**
 * 信用分的一句话描述。
 *
 * ⚠️ **只说信用分**，不说「履约率」「成局 N 次」——
 * `ActivityDto` 里没有那两个字段（design.md D2）。
 */
export function creditLabel(
  creditScore: number | undefined | null,
  ratingAverage: number | null | undefined,
  ratingCount: number | undefined | null,
): string {
  const score =
    typeof creditScore === "number" ? `信用分 ${creditScore}` : "信用分待定";
  if (typeof ratingAverage === "number" && (ratingCount ?? 0) > 0) {
    return `${score} · 评分 ${ratingAverage.toFixed(1)}`;
  }
  return score;
}

/** 活动列表（结果卡片数据源）。 */
export type DiscoveryItem = ActivityDto & {
  matchScore?: number;
  matchReason?: string;
  /**
   * **结构化**匹配理由（位置 / 费用 / 偏好）—— 每条都是真实字段的复述。
   * ⚠️ **不含距离** —— PRD 明写「理由中不出现公里数」。
   */
  matchReasons?: Array<{ type: string; text: string }>;
};

/**
 * 条件筛选的查询参数。
 *
 * ⚠️ **字段的值可以留空** —— 空字段在发请求前会被 `activityFilterParams` 剔掉。
 */
export interface ActivityFilterInput {
  category?: string;
  city?: string;
  date?: string;
  page?: number;
  pageSize?: number;
}

/**
 * 把筛选条件变成**能直接发出去**的查询参数。
 *
 * ⚠️ **必须把空值剔掉**（这是本模块踩到的一个真 bug）：
 * `uni.request` 会把值为 `undefined` 的参数序列化成字符串 **`"undefined"`**，
 * 而后端 `ActivityQueryDto.date` 有 `YYYY-MM-DD` 的正则校验 →
 * 后端返回 **422「请求参数不合法」**，筛选功能整个用不了。
 *
 * → 只放**真正有值**的参数。
 */
export function activityFilterParams(
  input: ActivityFilterInput,
): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined || value === null) continue;
    if (typeof value === "string" && value.trim() === "") continue;
    params[key] = value;
  }
  return params;
}
