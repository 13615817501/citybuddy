/**
 * 活动详情页、广场页与**发局页**的展示层纯函数 —— 文案格式化与状态判定。
 *
 * 全部抽成纯函数是为了**能在 node 环境单测**（`apps/app` 的 vitest 是 node 环境、
 * **没有 `uni` mock**，组件测不了，但「已下架的活动能不能报名」这种事必须钉住）。
 *
 * ⚠️ **一条贯穿全篇的原则**：这里产出的每个数值都来自后端返回的数据。
 * 契约里没有的维度（距离、履约率、成局次数、日程、团长头像）**一律不显示** ——
 * 处置清单见 `design.md` D2。
 */
import type { ActivityDto } from "@citybuddy/api-client";
import { activityStatusLabel } from "@/constants/activity-status";
import { categoryLabel } from "@/constants/activity-categories";

/**
 * 活动的**结束时刻**。
 *
 * ⚠️ **`ActivityDto` 里没有 `endsAt`** —— 后端把它落库了（`ends_at`）却不返回，
 * 返回的是 `scheduledAt` + `durationMinutes`。这里的算式与后端
 * `activity.repository.ts` 的 `ends_at = scheduled_at + duration_minutes` **同一条**。
 *
 * ⚠️ **为什么还要自己算**：广场列表的过滤口径是「还没结束」，
 * 后端已经过滤了，但**前端要有一道看得见的守卫**（design.md D4.3）——
 * 这道守卫不能依赖「后端一定会过滤」。
 */
export function activityEndsAt(
  activity: Pick<ActivityDto, "scheduledAt" | "durationMinutes">,
): Date | null {
  if (!activity.scheduledAt) return null;
  const start = new Date(activity.scheduledAt);
  if (Number.isNaN(start.getTime())) return null;
  const minutes = activity.durationMinutes ?? 0;
  return new Date(start.getTime() + minutes * 60_000);
}

/** 能不能报名，以及不能报名时的原因。 */
export interface Joinability {
  /** 能不能报名 */
  joinable: boolean;
  /** 不能报名时的说明（能报名时是空串） */
  reason: string;
}

/**
 * 报名资格的判定 —— **详情页与广场页共用的唯一口径**。
 *
 * ⚠️ **不能报名时的说明是给用户看的**，不是给开发看的：
 * 「活动名额已满」和「活动已被强制下架」对用户是两件事。
 *
 * ⚠️ **`ongoing` / `completed` 是后端在读取时算出来的**
 * （`deriveActivityStatus`：开始时刻到了就是 `ongoing`，结束时刻到了就是 `completed`），
 * **库里永远不会有这两个值** → 前端**不自己按时间算状态**，只按状态判。
 */
export function activityJoinability(activity: ActivityDto): Joinability {
  switch (activity.status) {
    case "open":
      /**
       * 状态是「报名中」时，**再看一眼名额数字** ——
       * 后端在占满名额时会把状态置成 `full`，但状态与数字之间可能有一瞬不一致
       * （前端拿到的是两个不同时刻的快照）。
       * → 两个数据都指明满了，就当满了。
       */
      if (activity.enrolledCount >= activity.capacity) {
        return { joinable: false, reason: "活动名额已满" };
      }
      return { joinable: true, reason: "" };
    case "full":
      return { joinable: false, reason: "活动名额已满" };
    case "ongoing":
      return { joinable: false, reason: "报名已截止" };
    case "completed":
      return { joinable: false, reason: "活动已结束" };
    case "cancelled":
      return { joinable: false, reason: "活动已取消" };
    case "offline":
      return { joinable: false, reason: "活动已被强制下架" };
    case "draft":
      return { joinable: false, reason: "活动尚未发布" };
    default:
      return {
        joinable: false,
        reason: `活动${activityStatusLabel(activity.status)}`,
      };
  }
}

/**
 * 这个活动**该不该出现在广场列表里**。
 *
 * ⚠️ **后端已经过滤过一遍**（`status IN (OPEN, FULL)` 且 `endsAt > now`），
 * 这里**再做一遍**是有意的冗余：
 *   ① 「已下架活动不显示」是本模块的**验收信号**，值得有一道**在前端看得见**的守卫；
 *   ② 后端口径以后可能放宽，前端这道守卫会**继续挡住**下架活动，不会跟着漂；
 *   ③ 它是**纯函数、可单测** —— 钉住它比钉住一句「后端会过滤」硬得多。
 *
 * ⚠️ **口径只写这一处** —— 详情页与广场页共用（`0006c` 的「别把报名数写成
 * 报名条数」是同一类教训：两份实现迟早分叉）。
 */
export function isListableActivity(
  activity: ActivityDto,
  now: Date = new Date(),
): boolean {
  if (activity.status !== "open" && activity.status !== "full") return false;
  const endsAt = activityEndsAt(activity);
  if (endsAt && endsAt.getTime() <= now.getTime()) return false;
  return true;
}

/**
 * 所在**区域**的文案 —— 展示区域，**不是距离**。
 *
 * ⚠️ **为什么不用经纬度算距离**：
 *   ① 契约里**没有距离字段** —— 前端算出来的距离是前端自己编的；
 *   ② 要算真实距离得先拿用户坐标，本期**不做位置授权**；
 *   ③ `ActivityQuery` 的 `latitude/longitude/radiusM` 是**接了但不用**的假参数
 *      （repository 的 where 里没有距离条件）→ 传了是假参数。
 *
 * ⚠️ **展示名一律用后端给的原文**（`city` / `district` / `address`），
 * **前端不维护第二份地名表** —— 与 `activity-categories.ts` 的教训同源。
 */
export function activityRegionLabel(
  activity: Pick<ActivityDto, "city" | "district" | "address">,
): string {
  const city = (activity.city ?? "").trim();
  const district = (activity.district ?? "").trim();
  const address = (activity.address ?? "").trim();
  const detail = district || address;
  if (!city) return detail;
  return detail ? `${city} · ${detail}` : city;
}

/**
 * 报名失败时的**逐码话术**。
 *
 * ⚠️ **一个码一句，不统一报「报名失败」** ——
 * 用户要知道**为什么**、**下一步做什么**（`0008a-1` 已经立过「别把失败显示成
 * 没有数据」的同族规矩：失败要给可执行的信息）。
 *
 * ⚠️ 这张表与 `packages/shared` 的 `ErrorCode` **一一对应** ——
 * 码的**含义**是跨端契约（后端抛什么、前端就得能接住什么），
 * 但**话术是 C 端的事**（B 端同一批码的说法可能不同），
 * 所以放在前端而不是 `packages/shared`（同 `activity-categories.ts` 的理由）。
 */
export const ENROLLMENT_ERROR_MESSAGES: Record<string, string> = {
  /** 未勾选《线下活动安全免责协议》 */
  AGREEMENT_REQUIRED: "需要先阅读并勾选《线下活动安全免责协议》",
  /** 缺紧急联系人姓名或电话 */
  EMERGENCY_CONTACT_REQUIRED: "需要填写紧急联系人姓名与电话",
  /** 重复报名 */
  ENROLLMENT_DUPLICATED: "你已报名过该活动",
  /** 报名已截止（活动已开始） */
  ENROLLMENT_CLOSED: "报名已截止",
  /** 活动名额已满 */
  ACTIVITY_FULL: "活动名额已满",
  /** 活动已取消 */
  ACTIVITY_CANCELLED: "活动已取消",
  /** 活动已被强制下架 */
  ACTIVITY_OFFLINE: "活动已被强制下架",
  /** 活动不存在或已下架 */
  ACTIVITY_NOT_FOUND: "活动不存在或已下架",
  /** 登录状态失效 */
  UNAUTHORIZED: "登录已过期，请重新登录",
  /** 请求参数校验失败 */
  VALIDATION_ERROR: "提交内容不合法，请检查后重试",
};

/** 未知错误码的兜底话术 —— 也要说清楚、也要允许重试（不静默）。 */
export const ENROLLMENT_ERROR_FALLBACK = "报名失败，请稍后重试";
/** 按错误码取报名失败的话术。 */
export function enrollmentErrorMessage(
  code: string | undefined | null,
): string {
  if (!code) return ENROLLMENT_ERROR_FALLBACK;
  return ENROLLMENT_ERROR_MESSAGES[code] ?? ENROLLMENT_ERROR_FALLBACK;
}

/**
 * 哪些错误码之后**不该再让用户重试报名**（报名入口置灰）。
 *
 * ⚠️ **「填错了类」的码不算** —— `AGREEMENT_REQUIRED` /
 * `EMERGENCY_CONTACT_REQUIRED` / `VALIDATION_ERROR` 改一下就能重试，
 * 把入口一起灰掉等于**把用户的路堵死**。
 */
const ENROLLMENT_BLOCKING_CODES = new Set([
  "ENROLLMENT_DUPLICATED",
  "ENROLLMENT_CLOSED",
  "ACTIVITY_FULL",
  "ACTIVITY_CANCELLED",
  "ACTIVITY_OFFLINE",
  "ACTIVITY_NOT_FOUND",
]);

/** 这个错误码之后要不要把报名入口置灰。 */
export function enrollmentBlocksRetry(
  code: string | undefined | null,
): boolean {
  if (!code) return false;
  return ENROLLMENT_BLOCKING_CODES.has(code);
}

/**
 * 紧急联系人**缺了哪一项**的说明。
 *
 * ⚠️ 后端在 `details.missing` 里指明缺的是 `emergencyContactName` 还是
 * `emergencyContactPhone` —— 前端**照着它说**，而不是笼统地说「填写紧急联系人」
 * （「只填一项」的情况下，用户不知道自己漏了哪个）。
 */
export function emergencyContactMissingText(missing: unknown): string | null {
  if (!Array.isArray(missing)) return null;
  const names = missing.filter(
    (item): item is string => typeof item === "string",
  );
  const needName = names.includes("emergencyContactName");
  const needPhone = names.includes("emergencyContactPhone");
  if (needName && needPhone) return "紧急联系人姓名与电话";
  if (needName) return "紧急联系人姓名";
  if (needPhone) return "紧急联系人电话";
  return null;
}

/**
 * 团长评分的一格（详情页信任卡的第二格）。
 *
 * ⚠️ **「团长评分」说的是团长的评价均分**（`hostRatingAverage`），
 * **不是活动的评分** —— 活动的评分在契约里**不存在**。
 * 评价条数（`hostRatingCount`）也一并给出，让用户知道这个均分**有多少样本**。
 *
 * ⚠️ **没有评价时 `average` 是 `null`** —— `hostRatingAverage` 为 `null` 是
 * 「暂无评价」，**不是「0 分」**（契约注释里明写了 `null` 与 `0` 不是一回事）。
 */
export interface HostRatingView {
  /** 均分（如 `"4.9"`）；没有评价时是 `null` */
  average: string | null;
  /** 评价条数 */
  count: number;
  /** 副标题（如 `"12 条评价"`）；没有评价时是空串 */
  hint: string;
}

export function hostRatingView(
  activity: Pick<ActivityDto, "hostRatingAverage" | "hostRatingCount">,
): HostRatingView {
  const count = activity.hostRatingCount ?? 0;
  const average = activity.hostRatingAverage;
  if (typeof average !== "number" || count <= 0) {
    return { average: null, count, hint: "" };
  }
  return { average: average.toFixed(1), count, hint: `${count} 条评价` };
}

/**
 * 团长的信用分（详情页信任卡的第一格）。
 *
 * ⚠️ **只显示分数，不显示档位形容词**（例「履约极好」）——
 * 后端**没有定义**信用分的档位，前端自己定阈值 = 替业务定义分数的含义
 * （见 design.md D2.3）。
 */
export function hostCreditScoreText(
  activity: Pick<ActivityDto, "hostCreditScore">,
): string {
  return typeof activity.hostCreditScore === "number"
    ? String(activity.hostCreditScore)
    : "—";
}

/**
 * 名额进度的百分比（0–100）—— 广场卡片那条进度条用。
 *
 * ⚠️ **只由 `enrolledCount` / `capacity` 算** —— 前端**不自己数报名条数**
 * （`0006c` 的「别把报名数写成报名条数」：名单里含已取消的报名）。
 */
export function seatPercent(enrolledCount: number, capacity: number): number {
  if (!capacity || capacity <= 0) return 0;
  const percent = Math.round((enrolledCount / capacity) * 100);
  return Math.min(100, Math.max(0, percent));
}

/**
 * 席位区的两行文案（详情页「同行伙伴席位」的标题行）。
 *
 * - `locked` —— 设计稿的「已锁 3 / 4 席」胶囊；
 * - `remaining` —— 右侧的「剩余最后1席」/「还差 2 人成行」。
 */
export function seatsHeadline(
  enrolledCount: number,
  capacity: number,
): { locked: string; remaining: string; tight: boolean } {
  const left = Math.max(0, capacity - enrolledCount);
  const locked = `已锁 ${enrolledCount} / ${capacity} 席`;
  if (left === 0) return { locked, remaining: "名额已满", tight: false };
  if (left === 1) return { locked, remaining: "剩余最后1席", tight: true };
  return { locked, remaining: `还差 ${left} 人成行`, tight: false };
}

/**
 * 费用模式的短标签（广场卡片右下角那行小字）。
 *
 * ⚠️ **不编具体金额** —— 金额由 `formatFee` 给（`feeCents`），
 * 这里只说**怎么分摊**。
 */
export function feeModeLabel(feeMode: string | undefined | null): string {
  if (feeMode === "free") return "无需费用";
  if (feeMode === "fixed") return "固定费用";
  return "线下自主AA";
}

/**
 * 时刻（`HH:mm`）—— 时间轴上用（设计稿 C05 的「19:00」）。
 */
export function formatClock(iso: string | undefined | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${hour}:${minute}`;
}

/**
 * 结束时刻（`HH:mm`）—— = 开始时刻 + 时长。
 *
 * ⚠️ 与后端 `ends_at = scheduled_at + duration_minutes` **同一条算式**。
 */
export function formatEndClock(
  iso: string | undefined | null,
  durationMinutes: number | undefined | null,
): string {
  if (!iso) return "";
  const start = new Date(iso);
  if (Number.isNaN(start.getTime())) return "";
  const end = new Date(start.getTime() + (durationMinutes ?? 0) * 60_000);
  const hour = String(end.getHours()).padStart(2, "0");
  const minute = String(end.getMinutes()).padStart(2, "0");
  return `${hour}:${minute}`;
}

/**
 * 席位里那个人的信任文案（设计稿：「信用分 96」「信用94 · 新手友好」）。
 *
 * ⚠️ **偏好标签取第一个** —— 席位格子窄，塞不下多个。
 */
export function participantTrustLabel(participant: {
  creditScore?: number | null;
  preferenceSubTags?: string[] | null;
}): string {
  const score =
    typeof participant.creditScore === "number"
      ? `信用分 ${participant.creditScore}`
      : "";
  const tag = (participant.preferenceSubTags ?? []).find(
    (item) => item.trim() !== "",
  );
  if (score && tag) return `${score} · ${tag.trim()}`;
  return score || (tag ? tag.trim() : "");
}

/**
 * 活动类型胶囊的文案（封面左上角那个 pill）。
 *
 * ⚠️ 设计稿 C02 / C05 画的是**标签式**文案（「羽毛球新手」「探店摄影」「夜跑打卡」），
 * 不是类目名 —— 而契约里 `category` 是粗类目（`sports` → 「运动」），
 * `tags` 才是细类型（`["羽毛球","新手","周末"]`）。
 * → **有 tag 用第一个 tag**，没有 tag 才退回类目名。
 */
export function activityTypeLabel(
  activity: Pick<ActivityDto, "category" | "tags">,
): string {
  const tag = (activity.tags ?? []).find((item) => item.trim() !== "");
  if (tag) return tag.trim();
  return categoryLabel(activity.category);
}

/**
 * 广场卡片封面左上角那个 pill 的文案 —— **区域，不是距离**。
 *
 * ⚠️ 设计稿 C02 那个 pill 写的是「距离 1.2km」——
 * 契约里**没有距离维度**，前端算出来的是前端自己编的 → 换成**区域**
 * （验收信号：「展示区域而非距离」）。
 */
export function plazaRegionPill(
  activity: Pick<ActivityDto, "city" | "district" | "address">,
): string {
  const district = (activity.district ?? "").trim();
  const address = (activity.address ?? "").trim();
  const city = (activity.city ?? "").trim();
  if (district) return district;
  if (address) return address;
  return city;
}

/**
 * 广场卡片正文那行的**场地**文案（设计稿：「滨江区高新网羽中心 2号场」）。
 *
 * ⚠️ 优先给**场地全名**（`address`）—— 它比区名具体，
 * 区名已经在封面左上那个 pill 上了。
 */
export function activityPlaceText(
  activity: Pick<ActivityDto, "city" | "district" | "address">,
): string {
  const address = (activity.address ?? "").trim();
  if (address) return address;
  const district = (activity.district ?? "").trim();
  const city = (activity.city ?? "").trim();
  if (district && city) return `${city} · ${district}`;
  return district || city;
}

/**
 * 详情页那一行的**位置**文案（设计稿：「滨江区江虹路江南体育中心3号场」）。
 *
 * ⚠️ 设计稿给的是**场地全名**（区 + 场地），不是光一个区名 ——
 * 报名的人要知道**在哪儿集合**，光有「徐汇」是不够的。
 * → 有区有场地 → 「区 · 场地」；缺哪个退哪个。
 */
export function activityLocationText(
  activity: Pick<ActivityDto, "city" | "district" | "address">,
): string {
  const district = (activity.district ?? "").trim();
  const address = (activity.address ?? "").trim();
  if (district && address) return `${district} · ${address}`;
  if (address) return address;
  if (district) return district;
  return (activity.city ?? "").trim();
}

/**
 * 发局失败的**逐码话术**。
 *
 * ⚠️ **一个码一句，不统一报「发布失败」** —— 用户要知道**哪一项不对**、
 * **下一步做什么**（同 `ENROLLMENT_ERROR_MESSAGES` 的规矩）。
 *
 * ⚠️ **`MODERATION_REJECTED` 单独处理**：它的 `details.field` 指明了
 * **是哪个字段**被判违规（`venueNotes` / `equipmentNotes` / `meetingFeature`）
 * → 前端照着它说，用户才知道改哪一栏。
 */
export const PUBLISH_ERROR_MESSAGES: Record<string, string> = {
  /** 开始时间已经过去 */
  ACTIVITY_ALREADY_STARTED: "活动开始时间必须晚于现在",
  /** 文案或封面图被判违规 */
  MODERATION_REJECTED: "活动内容包含不合规信息，请修改后再发布",
  /** 参数校验失败（含空白标题、号码格式、人数超范围…） */
  VALIDATION_ERROR: "请检查填写的内容后重试",
  /** 对象存储不可用（封面图直传失败） */
  STORAGE_SERVICE_UNAVAILABLE: "封面图上传服务暂时不可用，请稍后再试",
  /** 登录状态失效 */
  UNAUTHORIZED: "登录已过期，请重新登录",
};

/** 未知错误码的兜底话术 —— 也要说清楚、也要允许重试（不静默）。 */
export const PUBLISH_ERROR_FALLBACK = "发布失败，请稍后重试";

/**
 * 发局失败时**指明是哪一项**不合法。
 *
 * ⚠️ 后端在 `details.field` 里给了字段名（`venueNotes` / `equipmentNotes` /
 * `meetingFeature`），前端把它翻成人话 —— **不笼统地说「内容不合法」**，
 * 那让用户不知道该改哪一栏。
 */
export function publishFieldErrorText(field: unknown): string | null {
  if (typeof field !== "string" || !field) return null;
  switch (field) {
    case "venueNotes":
      return "场地设施说明";
    case "equipmentNotes":
      return "装备清单";
    case "meetingFeature":
      return "集合特征";
    case "hostContactPhone":
      return "团长联系方式";
    // ⚠️ 0013：活动区域也成了发局必填项 ⇒ 后端会指明 `field: "district`，
    // 没有这条映射的话前端**高亮不到**那个选择器。
    case "district":
      return "活动区域";
    case "coverKey":
      return "封面图";
    case "title":
      return "活动主题";
    default:
      return null;
  }
}

/** 按错误码取发局失败的话术。 */
export function publishErrorMessage(code: string | undefined | null): string {
  if (!code) return PUBLISH_ERROR_FALLBACK;
  return PUBLISH_ERROR_MESSAGES[code] ?? PUBLISH_ERROR_FALLBACK;
}

/* ---------------- 取消报名（0020） ---------------- */

/**
 * 取消报名失败时的**逐码话术**。
 *
 * ⚠️ **与报名的话术表分开**：报名失败与取消失败是**两件事**——
 * 「活动已开始，不能取消报名」不能显示成「报名已截止」
 * （那是报名侧的话，用户会以为是自己报名报错了）。
 *
 * ⚠️ 与 `packages/shared` 的 `ErrorCode` **一一对应**
 * （同 `ENROLLMENT_ERROR_MESSAGES` 的理由：码的含义是跨端契约，话术是 C 端的事）。
 */
export const ENROLLMENT_CANCEL_ERROR_MESSAGES: Record<string, string> = {
  /** 活动已开始（含恰好开始时刻）⇒ 取消的口子关了 */
  ENROLLMENT_CANCEL_CLOSED: "活动已开始，不能取消报名",
  /** 报名已经取消过了（幂等） */
  ENROLLMENT_CANCELLED: "报名已经取消过了",
  /** 并发下状态说不清 ⇒ 让用户重试 */
  ENROLLMENT_CANCEL_CONFLICT: "取消失败，请稍后重试",
  /** 本人并未报名这个活动 */
  ENROLLMENT_NOT_FOUND: "你未报名该活动",
  /** 活动已取消 */
  ACTIVITY_CANCELLED: "活动已取消",
  /** 活动已被强制下架 */
  ACTIVITY_OFFLINE: "活动已被强制下架",
  /** 活动不存在 */
  ACTIVITY_NOT_FOUND: "活动不存在",
  /** 登录状态失效 */
  UNAUTHORIZED: "登录已过期，请重新登录",
};

/** 取消失败的兜底话术 —— 也要说清楚、也要允许重试（不静默）。 */
export const ENROLLMENT_CANCEL_ERROR_FALLBACK = "取消失败，请稍后重试";

/** 按错误码取取消失败的话术。 */
export function enrollmentCancelErrorMessage(
  code: string | undefined | null,
): string {
  if (!code) return ENROLLMENT_CANCEL_ERROR_FALLBACK;
  return (
    ENROLLMENT_CANCEL_ERROR_MESSAGES[code] ?? ENROLLMENT_CANCEL_ERROR_FALLBACK
  );
}

/**
 * 「取消报名」入口**该不该显示**（0020）。
 *
 * ⚠️ **与服务端判定同源**（`scheduledAt > now`）——
 * 两边不一致 ⇒ 用户点得到按钮、点下去却被拒（「页面说能取消、后端说不行」）。
 *
 * ⚠️ **活动已取消 / 已下架 ⇒ 不显示** —— 那种情况下的「取消」注定失败，
 * 与其给一个点了就报错的按钮，不如不给。
 *
 * ⚠️ **发起人不显示** —— 发起人本来就不能报名自己的活动。
 *
 * @param alreadyEnrolled 「我是不是在名单里」—— 名单**不含已取消的报名**，
 *   所以取消过一次的人这里就是 `false` ⇒ 入口自动消失（幂等）。
 */
export function enrollmentCancelVisible(
  activity: Pick<ActivityDto, "status" | "scheduledAt">,
  alreadyEnrolled: boolean,
  isHost: boolean,
): boolean {
  if (!alreadyEnrolled || isHost) return false;
  if (activity.status === "cancelled" || activity.status === "offline") {
    return false;
  }
  // 开始时刻已过（含恰好等于）⇒ 不可取消
  return new Date(activity.scheduledAt).getTime() > Date.now();
}
