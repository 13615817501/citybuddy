<script setup lang="ts">
/**
 * C 端活动详情页（设计稿 C05）。
 *
 * ⚠️ **只显示后端给的数据** —— 设计稿是**视觉稿不是数据稿**：
 * 它画了「距你 1.5km」「履约到场率 100%」「18 次成功成局」，
 * 还有一整块**日程时间轴**与**装备清单**，
 * 而契约里**没有距离、没有履约率、没有成局次数、没有日程数组**。
 * → 一律**不显示**，不靠改契约补（逐条处置见 design.md D2.1）。
 *
 * ⚠️ **详情页必须自己判断状态** —— `GET /activities/{id}` **不按状态过滤**
 * （后端 `findById` 直接查），已取消 / 已下架 / 已结束的活动照样查得到。
 *
 * ⚠️ **报名失败不静默** —— 10 个错误码**逐个给独立话术**（design.md D6.2）。
 */
import { computed, ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import type {
  ActivityDto,
  ActivityParticipantDto,
  EnrollmentDto,
} from "@citybuddy/api-client";
import { activityApi } from "@/api/activity";
import { enrollmentApi } from "@/api/enrollment";
import { emergencyContactApi } from "@/api/emergency-contact";
import { reportApi } from "@/api/report";
import { ApiError, isUnauthorized } from "@/api/client";
import { useUserStore } from "@/stores/user";
import { iconUrl } from "@/constants/icons";
import { activityStatusLabel } from "@/constants/activity-status";
import { enrollmentStatusLabel } from "@/constants/enrollment-status";
import { ROUTE_PATH } from "@/utils/current-route";
import { useRouteParamSync } from "@/composables/use-route-param-sync";
import { formatActivityTime, hostInitial } from "@/utils/discovery-view";
import {
  activityJoinability,
  activityLocationText,
  activityTypeLabel,
  enrollmentCancelErrorMessage,
  enrollmentCancelVisible,
  formatClock,
  formatEndClock,
  emergencyContactMissingText,
  enrollmentBlocksRetry,
  enrollmentErrorMessage,
  feeModeLabel,
  hostCreditScoreText,
  hostRatingView,
  participantTrustLabel,
  seatsHeadline,
} from "@/utils/activity-view";

const store = useUserStore();

const activityId = ref("");
const activity = ref<ActivityDto | null>(null);

/** 页面状态：`loading` / `error` / `notFound` / `success`。 */
const pageState = ref<"loading" | "error" | "notFound" | "success">("loading");
const errorText = ref("");

/** 同行名单 —— **与详情是两个独立请求**（名单失败不阻断详情）。 */
const participants = ref<ActivityParticipantDto[]>([]);
const participantsState = ref<"loading" | "error" | "ok">("loading");

/** 账号上有没有已保存的紧急联系人。 */
const emergencyContact = ref({
  saved: false,
  contact: null as { name: string; phone: string } | null,
  failed: false,
});

/** 报名表单（**内联在页面里**，不弹层 —— 用户 2026-11-18 拍板）。 */
const contactName = ref("");
const contactPhone = ref("");
const agreement = ref(false);

/** 报名进行中（防重复提交）。 */
const submitting = ref(false);
/** 报名失败的话术。 */
const enrollError = ref("");
/** 这个错误之后不该再让用户重试报名。 */
const enrollBlocked = ref(false);

/** 报名成功的结果。 */
const enrolled = ref<EnrollmentDto | null>(null);
const showSuccess = ref(false);

/** 取消报名进行中（防重复提交）。 */
const cancelling = ref(false);
/** 取消失败的话术。 */
const cancelError = ref("");

/**
 * 团长的联系方式 —— **只有已报名者能取到**。
 *
 * ⚠️ **它不在活动详情里** —— 详情对所有登录用户开放，
 * 手机号放进去就等于发给未报名者。所以单独取，取不到就是「没有」。
 *
 * ⚠️ **`phone` 为 `null` 有两种含义**：团长没填，或密文解不开。
 * 两种都按「尚未提供」处理 —— 页面说明当前无法通过平台联系团长，**不编造**。
 */
const hostContactPhone = ref<string | null>(null);
/**
 * 团长联系方式的**可见状态**（三态，不是两个布尔）。
 *
 * ⚠️ **为什么不能只用「取过了吗」这一个布尔**：
 * 「没报名的人」与「已报名、但活动没联系方式」必须分开 ——
 * 前者**不该看到任何提示**（那是已报名者的信息），
 * 后者**该看到**「当前无法通过平台联系团长」（规格要求：说明，而不是编造）。
 * 用一个布尔表达不了这个区别 ⇒ 拿一个布尔时，
 * 「已报名但没联系方式」会退化成「什么都不显示」，
 * 「没报名」又会退化成「看到联系不上的说明」。
 *
 * - `unknown`      —— 还没取 / 取失败（网络、500）⇒ **什么都不显示**（不编造，也不断言「联系不上」）
 * - `not-enrolled` —— 未报名（后端 403 `ACTIVITY_NOT_ENROLLED`）⇒ 联系方式与说明**都不显示**
 * - `enrolled`     —— 已报名 ⇒ 有号码显示号码；没号码显示「当前无法通过平台联系团长」
 */
const hostContactState = ref<"unknown" | "not-enrolled" | "enrolled">(
  "unknown",
);
/** 举报理由（举报团长时填）。 */
const reportReason = ref("");
const reporting = ref(false);
const reportDone = ref(false);

/* ---------------- 展示层 ---------------- */

/** 封面左上那个胶囊 —— 设计稿是**标签式**文案（「羽毛球新手」），不是类目名。 */
const categoryText = computed(() =>
  activity.value ? activityTypeLabel(activity.value) : "",
);
/** 所在**区域**（不是距离）。 */
/** 位置文案 —— 设计稿给的是**场地全名**（区 · 场地），不是光一个区名。 */
const locationText = computed(() =>
  activity.value ? activityLocationText(activity.value) : "",
);
const timeText = computed(() =>
  formatActivityTime(
    activity.value?.scheduledAt,
    activity.value?.durationMinutes,
  ),
);
/** 「本周六 19:00 - 21:00」→ 时长的小标题（「共2小时」）。 */
const durationText = computed(() => {
  const minutes = activity.value?.durationMinutes ?? 0;
  if (!minutes) return "";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `共${rest}分钟`;
  return rest ? `共${hours}小时${rest}分钟` : `共${hours}小时`;
});
/**
 * 费用分摊方式的短标签（设计稿标题里的「(线下AA制)」那一段）。
 *
 * ⚠️ **跟着 `feeMode` 走** —— 硬写「线下AA制」的话，
 * 一个「免费」的活动标题上就写着要 AA —— 那是**骗人**。
 */
const feeModeLabelText = computed(() => feeModeLabel(activity.value?.feeMode));
/** 设计稿的「人均参考 ¥38 /人」—— 只在有金额时给。 */
const feePerHead = computed(() => {
  const cents = activity.value?.feeCents;
  if (cents === null || cents === undefined) return "";
  return `¥${Math.round(cents / 100)}`;
});
/** 席位区标题行（设计稿：「已锁 3 / 4 席」+「剩余最后1席」）。 */
const seats = computed(() =>
  seatsHeadline(
    activity.value?.enrolledCount ?? 0,
    activity.value?.capacity ?? 0,
  ),
);
/** 席位里那个人的信任文案（「信用分 96」「信用94 · 新手友好」）。 */
function personTrustText(person: ActivityParticipantDto): string {
  return participantTrustLabel(person);
}
/** 时间轴上的开始时刻与结束时刻（都是真实的）。 */
const startClock = computed(() => formatClock(activity.value?.scheduledAt));
const endClock = computed(() =>
  formatEndClock(activity.value?.scheduledAt, activity.value?.durationMinutes),
);
/** 团长信任卡的两格：信用分 + **团长评分（带评价条数）**。 */
const creditScoreText = computed(() =>
  activity.value ? hostCreditScoreText(activity.value) : "—",
);
const ratingView = computed(() =>
  activity.value
    ? hostRatingView(activity.value)
    : { average: null, count: 0, hint: "" },
);
/** 团长签名档 —— 活动描述（设计稿里那句话就在团长名字下面）。 */
const signatureText = computed(() => activity.value?.description ?? "");
const hostInitialText = computed(() =>
  hostInitial(activity.value?.hostNickname),
);
/** 封面右上那个胶囊：「火热报名中 (3/4)」。 */
const heroStatusText = computed(() => {
  if (!activity.value) return "";
  const a = activity.value;
  const count = `(${a.enrolledCount}/${a.capacity})`;
  if (a.status === "open") return `火热报名中 ${count}`;
  if (a.status === "full") return `名额已满 ${count}`;
  return activityStatusLabel(a.status);
});

/** 能不能报名 —— **详情页与广场页共用的唯一口径**。 */
const joinability = computed(() =>
  activity.value
    ? activityJoinability(activity.value)
    : { joinable: false, reason: "" },
);

/** 我是不是已经在名单里了（`ActivityDto` 没有「我是否已报名」这个字段）。 */
const alreadyEnrolled = computed(() => {
  const myId = store.profile?.id;
  if (!myId) return false;
  return participants.value.some((item) => item.userId === myId);
});

/**
 * 我是不是这个活动的**发起人**（团长）。
 *
 * ⚠️ **发起人不能报名自己的活动**（2026-12-22 修）：
 * 团长自己占掉一个名额 ⇒ 报名表 / 履约统计 / 「还差几人成行」全被污染。
 * 后端会拒（409 `HOST_CANNOT_ENROLL_SELF`），前端也要**先不给入口**。
 */
const isHost = computed(() => {
  const myId = store.profile?.id;
  if (!myId || !activity.value) return false;
  return activity.value.hostId === myId;
});

/** 报名入口现在能不能点。 */
const canEnroll = computed(
  () =>
    joinability.value.joinable &&
    !alreadyEnrolled.value &&
    !isHost.value &&
    !enrollBlocked.value &&
    !submitting.value,
);

/**
 * 底栏现在显示的是**状态条**（不是按钮）吗？
 *
 * ⚠️ **只针对「我已报名」这一态**（2026-12-29 用户反馈：
 * 灰色的「你已报名该活动」看着像**禁用按钮**）。
 * 其余态（发起人 / 名额满 / 已截止 / 暂不可报名）**仍是按钮** ——
 * 那些文案本身就是「为什么不能报名」，用按钮形态反而说得通。
 */
const enrolledState = computed(() => alreadyEnrolled.value && !isHost.value);

/**
 * 底栏状态胶囊的文案：「已报名 · 待确认」。
 *
 * ⚠️ **状态取自己的那一条报名** —— 名单里还有别人的报名，
 * 别人的「已确认」不是我的状态（名单按报名时间排序，可能排在前面）。
 * ⚠️ 找不到自己那条 ⇒ 只说「已报名」（**不编**状态）。
 */
const enrolledStatusText = computed(() => {
  const myId = store.profile?.id;
  const mine = participants.value.find((item) => item.userId === myId);
  if (!mine) return "已报名";
  const label = enrollmentStatusLabel(mine.status);
  return label === "状态未知" ? "已报名" : `已报名 · ${label}`;
});

/**
 * 报名按钮的文案。
 *
 * ⚠️ **不能报名时，原因直接写在按钮上** —— 之前是在按钮上方挂一行**红字**
 * （用户 2026-11-19 拍板去掉）：红字既抢眼又和按钮重复。
 */
const ctaText = computed(() => {
  if (submitting.value) return "报名中…";
  // ⚠️ **团长看到的是「这是你发起的活动」** —— 不能报名，也不该像在催他报名
  if (isHost.value) return "这是你发起的活动";
  if (alreadyEnrolled.value) return "你已报名该活动";
  if (!joinability.value.joinable) return joinability.value.reason;
  if (enrollBlocked.value) return "暂不可报名";
  return "立即确认报名 (免费预约)";
});

/** 名单里还剩几个空位。 */
const emptySeats = computed(() => {
  if (!activity.value) return 0;
  return Math.max(0, activity.value.capacity - activity.value.enrolledCount);
});

/**
 * 「取消报名」入口**该不该显示**（0020）。
 *
 * ⚠️ **与服务端判定同源**（`scheduledAt > now`）——
 * 两边不一致 ⇒ 用户点得到按钮、点下去却被拒。
 *
 * ⚠️ **报名已取消的人这里自动是 `false`** —— `alreadyEnrolled` 依据的是
 * **名单**（名单不含已取消的报名）⇒ 取消过一次 ⇒ 入口消失（幂等）。
 */
const canCancel = computed(
  () =>
    !!activity.value &&
    enrollmentCancelVisible(
      activity.value,
      alreadyEnrolled.value,
      isHost.value,
    ),
);

/**
 * 「集合特征与指引」区块里的**集合特征**（团长自填）。
 *
 * ⚠️ 团长没写就是空串 —— 页面显示占位说明，**不编造**一句相认暗号。
 */
const meetingFeatureText = computed(() => activity.value?.meetingFeature ?? "");
/**
 * 占位说明 —— 团长没写集合特征时显示。
 *
 * 它同时说清了三件事：这一栏该填什么、填了有什么用、谁会看到。
 */
const meetingFeaturePlaceholder =
  "例如：穿白色T恤、背红色背包、手拿一本书等，方便搭子找到你";
/**
 * 「集合特征与指引」区块里的**指引**一行 —— 活动时间 + 集合地点。
 *
 * ⚠️ 时间是**活动的开始与结束时刻**（真实值），不是编出来的「提前10分钟集合」——
 * 那句「提前10分钟集合」是页面上的固定提示语（`.quick__sub`），
 * 与本区块无关；这里给的是真数据。
 */
const guideMetaText = computed(() => {
  const time = timeText.value;
  const place = locationText.value;
  if (time && place) return `${time} · ${place}`;
  return time || place || "";
});

onLoad((options) => {
  const id = options?.id;
  loadActivityById(typeof id === "string" ? id : "");
});

/**
 * 载入（或切到）某个活动。
 *
 * ⚠️ **先清干净上一个活动的状态**（design.md D2）——
 * 同一个页面实例可能被复用来看**另一个**活动（从广场点第二张卡、
 * 或同标签页打开另一个分享链接）。
 * 不清的话，上一个活动的「你已报名」「名额已满」会**错挂**在这个活动上
 * （实测踩到：看 A 局报过名 → 点进 B 局，页面上写着「你已报名该活动」）。
 *
 * ⚠️ **更严重的是团长手机号**：不清的话，新数据到达前那一小会儿，
 * 页面显示的还是**上一个活动的号码** ⇒ 用户会按 A 的号码去联系 B 的团长
 * ⇒ **信息泄漏**。所以**必须先 `resetState()` 再拉数据**。
 */
function loadActivityById(id: string) {
  resetState();
  if (id === "") {
    pageState.value = "notFound";
    return;
  }
  activityId.value = id;
  void loadActivity();
  void loadParticipants();
  void loadEmergencyContact();
  /**
   * ⚠️ **已报名者进详情页也要能看到团长联系方式**（2026-12-21 修）。
   * 报名关系是**持久的** —— 报名之后从广场/个人中心再进来，联系方式必须还在。
   * 之前只在「报名成功那一刻」取一次 ⇒ 离开页面再回来，联系方式与
   * 「无法联系团长」的说明**双双消失**（页面看起来像「从没报名过」）。
   *
   * 未登录时**不请求**（省一次注定 401 的请求，也不暴露任何信息）。
   */
  if (store.token) void loadHostContact();
}

/**
 * 「链接指向的活动」与「页面上已加载的活动」对不上时，**重新加载**。
 *
 * ⚠️ 判据与触发都收在 `useRouteParamSync` 里（跨端、复用同一套逻辑）——
 * 为什么要「比对 id」而不是盯生命周期事件，见那个 composable 的注释。
 */
useRouteParamSync({
  routePath: ROUTE_PATH.activityDetail,
  paramName: "id",
  loaded: activityId,
  onChange: (id) => loadActivityById(id),
});

/** 把页面上的一切恢复到「还没加载」的状态。 */
function resetState() {
  activity.value = null;
  participants.value = [];
  participantsState.value = "loading";
  emergencyContact.value = { saved: false, contact: null, failed: false };
  contactName.value = "";
  contactPhone.value = "";
  agreement.value = false;
  submitting.value = false;
  enrollError.value = "";
  enrollBlocked.value = false;
  enrolled.value = null;
  showSuccess.value = false;
  hostContactPhone.value = null;
  hostContactState.value = "unknown";
  reportReason.value = "";
  reporting.value = false;
  reportDone.value = false;
  pageState.value = "loading";
  errorText.value = "";
}

/** 读活动详情。 */
async function loadActivity() {
  pageState.value = "loading";
  errorText.value = "";
  try {
    activity.value = await activityApi.get(activityId.value);
    pageState.value = "success";
  } catch (error) {
    if (isUnauthorized(error)) {
      store.clear();
      toast("登录已过期，请重新登录");
      setTimeout(() => uni.redirectTo({ url: "/pages/auth/index" }), 800);
      return;
    }
    if (error instanceof ApiError && error.code === "ACTIVITY_NOT_FOUND") {
      pageState.value = "notFound";
      return;
    }
    pageState.value = "error";
    errorText.value =
      error instanceof Error && error.message
        ? error.message
        : "加载失败，请稍后重试";
  }
}

/**
 * 读同行名单。
 *
 * ⚠️ **名单失败不阻断详情** —— 两个请求独立，
 * 名单失败就单独显示「名单加载失败」并可重试，
 * **不显示成「还没有人报名」**（把失败显示成空 = 骗用户）。
 */
async function loadParticipants() {
  participantsState.value = "loading";
  // ⚠️ **先把旧名单清空** —— 不清的话，上一个活动的名单会**继续参与**
  // 「我是否已报名」的判断（`alreadyEnrolled`）。
  participants.value = [];
  try {
    const list = await enrollmentApi.listParticipants(activityId.value);
    participants.value = list ?? [];
    participantsState.value = "ok";
  } catch {
    participants.value = [];
    participantsState.value = "error";
  }
}

/** 读账号上已保存的紧急联系人。 */
async function loadEmergencyContact() {
  const result = await emergencyContactApi.mine();
  emergencyContact.value = result;
  /**
   * 账号上已存 → 把电话**预填**进设计稿那一个框。
   *
   * ⚠️ **不要留一个空的「(必填)」框** —— 用户会以为必须重填一遍，
   * 而实际上留空提交就是「继续用已存的那个」。
   */
  if (result.saved && result.contact?.phone) {
    contactPhone.value = result.contact.phone;
  }
}

/** 返回上一层（列表页）。 */
function onBack() {
  const pages = getCurrentPages();
  if (pages.length > 1) {
    uni.navigateBack();
    return;
  }
  onGoHome();
}

/** 回广场（**清栈**，避免详情页把页面栈堆起来）。 */
function onGoHome() {
  uni.reLaunch({ url: "/pages/plaza/index" });
}

/** 「分享活动」—— 分享只在小程序端有，H5 端没有可用实现。 */
/**
 * 「分享活动」—— 本期做**复制链接**。
 *
 * ⚠️ **H5 与微信小程序的「分享」不是一回事**：
 *   · **H5**（演示形态）：没有原生分享 → 复制**详情页链接**，
 *     对方打开链接就直接落到这个活动（链接带活动 id）；
 *   · **微信小程序**：分享是**卡片**（`onShareAppMessage` + `open-type="share"`），
 *     那个必须**真机验**（小程序端目前**没真机跑过**，交接单里记着）
 *     → 归 `0008c`；这里退化成复制**活动名**（至少能让对方知道是哪个局）。
 *
 * ⚠️ 用 `window` 必须走条件编译 —— 非 H5 端**没有** `window`。
 */
function onShare() {
  // #ifdef H5
  const base = `${window.location.origin}${window.location.pathname}`;
  copyText(
    `${base}#/pages/activity-detail/index?id=${activityId.value}`,
    "活动链接已复制",
  );
  // #endif
  // #ifndef H5
  copyText(activity.value?.title ?? "活动", "活动名已复制");
  // #endif
}

/** 复制一段文本并给一句反馈。 */
function copyText(text: string, okMessage: string) {
  uni.setClipboardData({
    data: text,
    success: () => toast(okMessage),
    fail: () => toast("复制失败，请手动复制"),
  });
}

/**
 * 报名。
 *
 * ⚠️ **两道硬门槛在前端先拦**（不勾协议 / 紧急联系人不合法），
 * 省得用户发一个注定被拒的请求。
 */
async function onEnroll() {
  if (!activity.value || submitting.value) return;

  // ① 免责协议必勾
  if (!agreement.value) {
    toast("请先阅读并勾选《线下活动安全免责协议》");
    return;
  }

  // ② 紧急联系人：**要么都填、要么都不填**
  const typedName = contactName.value.trim();
  const phone = contactPhone.value.trim();
  /** 姓名：账号上已存就**复用已存的**（设计稿那一个框没地方填名字） */
  const savedName = (emergencyContact.value.contact?.name ?? "").trim();
  const name = typedName || savedName;

  if (!phone) {
    /**
     * 电话没填：
     *  · 账号上**已存** → 整体留空提交 → 后端复用已存的那个（设计稿的单框形态）；
     *  · 账号上**没存** → 必须填。
     */
    if (!emergencyContact.value.saved && !emergencyContact.value.failed) {
      toast(typedName ? "请填写紧急联系人电话" : "请填写紧急联系人姓名与电话");
      return;
    }
  } else if (!name) {
    // 填了电话却没有姓名 → 拦住（后端对「只带一个」也是拒绝）
    toast("请填写紧急联系人姓名");
    return;
  }

  submitting.value = true;
  enrollError.value = "";
  try {
    const result = await enrollmentApi.enroll(activityId.value, {
      agreementAccepted: true,
      // ⚠️ **要么都给，要么都不给** —— 只给一个会被后端拒绝
      ...(phone
        ? { emergencyContactName: name, emergencyContactPhone: phone }
        : {}),
    });
    enrolled.value = result;
    /**
     * 报名成功后的「集合特征与指引」全部取自**活动本身**
     * （`activity.meetingFeature` / `scheduledAt` / `address`）——
     * 报名响应里没有、也不需要再兜底去取一次。
     */
    showSuccess.value = true;
    // 刷新名额与名单
    await Promise.all([loadActivity(), loadParticipants()]);
    // ⚠️ **报名成功后立刻取团长联系方式** ——
    // 报名关系刚建立，此刻才取得到（未报名时是 403）。
    await loadHostContact();
  } catch (error) {
    handleEnrollError(error);
  } finally {
    submitting.value = false;
  }
}

/**
 * 报名失败的**逐码话术**。
 *
 * ⚠️ **不统一报「报名失败」** —— 用户要知道为什么、知道下一步做什么。
 */
function handleEnrollError(error: unknown) {
  if (isUnauthorized(error)) {
    store.clear();
    toast("登录已过期，请重新登录");
    setTimeout(() => uni.redirectTo({ url: "/pages/auth/index" }), 800);
    return;
  }
  const code = error instanceof ApiError ? error.code : undefined;
  let message = enrollmentErrorMessage(code);

  // 紧急联系人：后端在 `details.missing` 里指明缺的是姓名还是电话
  if (code === "EMERGENCY_CONTACT_REQUIRED" && error instanceof ApiError) {
    const details = error.details as { missing?: unknown } | undefined;
    const missing = emergencyContactMissingText(details?.missing);
    if (missing) message = `需要填写${missing}`;
  }

  enrollError.value = message;
  if (enrollmentBlocksRetry(code)) {
    enrollBlocked.value = true;
  }
  toast(message);
}

/**
 * 取消报名（0020）。
 *
 * ⚠️ **二次确认**：取消之后名额会释放给别人 —— 误点一下就让别人占了自己的位子，
 * 所以要点一次才生效（与「取消活动」同一道防线）。
 *
 * ⚠️ **成功后必须刷新三处**：
 *  · 活动详情（人数减一、名额回到可报名）；
 *  · 名单（不再包含本人 ⇒ `alreadyEnrolled` 变 false ⇒ CTA 回到「立即确认报名」）；
 *  · 团长联系方式（不再报名 ⇒ 403 `ACTIVITY_NOT_ENROLLED` ⇒ 联系方式收起来）。
 */
async function onCancel() {
  if (!activity.value || cancelling.value) return;

  const confirmed = await new Promise<boolean>((resolve) => {
    uni.showModal({
      title: "取消报名",
      content: "取消后名额会释放给其他搭子，确定取消本次报名吗？",
      confirmText: "确认取消",
      cancelText: "再想想",
      success: (res) => resolve(!!res.confirm),
      fail: () => resolve(false),
    });
  });
  if (!confirmed) return;

  cancelling.value = true;
  cancelError.value = "";
  try {
    await enrollmentApi.cancel(activityId.value);
    toast("已取消报名");
    // 报名成功弹层不该还开着（取消之后那套「集合指引」已经失效了）
    showSuccess.value = false;
    enrolled.value = null;
    await Promise.all([loadActivity(), loadParticipants()]);
    await loadHostContact();
  } catch (error) {
    handleCancelError(error);
  } finally {
    cancelling.value = false;
  }
}

/**
 * 取消失败的**逐码话术** —— 与报名失败**分开**（0020）。
 *
 * ⚠️ 「活动已开始，不能取消报名」不能显示成「报名已截止」——
 * 那是报名侧的话，用户会以为是自己报名报错了。
 */
function handleCancelError(error: unknown) {
  if (isUnauthorized(error)) {
    store.clear();
    toast("登录已过期，请重新登录");
    setTimeout(() => uni.redirectTo({ url: "/pages/auth/index" }), 800);
    return;
  }
  const code = error instanceof ApiError ? error.code : undefined;
  const message = enrollmentCancelErrorMessage(code);
  cancelError.value = message;
  toast(message);
  // ⚠️ 取消失败后**刷新一次活动** ——
  // 「活动已开始」这类拒绝意味着页面上的入口已经过期了（本地时钟或数据滞后）。
  void loadActivity();
}

/** 复制集合特征 —— 让搭子能直接转发给同伴。 */
function onCopyMeetingFeature() {
  const feature = meetingFeatureText.value;
  if (!feature) return;
  uni.setClipboardData({
    data: feature,
    success: () => toast("集合特征已复制"),
    fail: () => toast("复制失败，请手动记下"),
  });
}

/** 关掉报名成功弹层。 */
function onCloseSuccess() {
  showSuccess.value = false;
}

/**
 * 取团长的联系方式 —— **只有已报名者取得到**。
 *
 * ⚠️ **403 不是错误** —— 未报名的人看不到团长联系方式，
 * 那是**正常状态**（不是「取失败了」），而且**不能因此显示任何提示**
 * （「联系不上团长」是给已报名者看的信息）。
 * ⚠️ **不编造** —— 取不到就保持 `null`，已报名者看到「当前无法通过平台联系团长」。
 *
 * ⚠️ **必须在 `onLoad` 时也调一次** —— 报名关系是**持久的**：
 * 报名之后从广场/个人中心再进详情页，联系方式**必须还在**。
 * 只在「报名成功那一刻」取一次 ⇒ 离开页面再回来就消失了（2026-12-21 实测的 bug）。
 */
async function loadHostContact() {
  if (!activityId.value) return;
  try {
    const result = await activityApi.hostContact(activityId.value);
    hostContactPhone.value = result.phone;
    hostContactState.value = "enrolled";
  } catch (error: unknown) {
    if (error instanceof ApiError && error.code === "ACTIVITY_NOT_ENROLLED") {
      // 没报名 ⇒ 联系方式与「无法联系」说明**都不显示**
      hostContactState.value = "not-enrolled";
    } else {
      // 其它错误（网络 / 500 / 未登录 401）⇒ **什么都不显示**
      hostContactState.value = "unknown";
    }
    hostContactPhone.value = null;
  }
}

/**
 * 举报团长（联系方式被滥用）。
 *
 * ⚠️ **举报对象是团长这个用户**（不是活动）——
 * `enrollment` 规格要求「联系方式被滥用 → 举报受理 → 可封禁」，
 * 被封禁的是**那个人**。
 */
async function onReport() {
  const reason = reportReason.value.trim();
  if (!reason) {
    toast("请填写举报原因");
    return;
  }
  if (!activity.value) return;
  reporting.value = true;
  try {
    await reportApi.submit({
      targetType: "user",
      targetId: activity.value.hostId,
      reason,
    });
    reportDone.value = true;
    reportReason.value = "";
    toast("举报已提交，我们会尽快处理");
  } catch (error: unknown) {
    if (isUnauthorized(error)) {
      store.clear();
      toast("登录已过期，请重新登录");
      setTimeout(() => uni.redirectTo({ url: "/pages/auth/index" }), 800);
      return;
    }
    toast(error instanceof Error ? error.message : "举报提交失败，请稍后重试");
  } finally {
    reporting.value = false;
  }
}

function toast(title: string) {
  uni.showToast({ title, icon: "none", mask: false });
}
</script>

<template>
  <view class="page">
    <!-- 顶栏（固定） -->
    <view class="topbar">
      <view class="topbar__left">
        <view class="topbar__btn" @click="onBack">
          <image
            class="ic topbar__btn-icon"
            :src="iconUrl('arrowBack')"
            mode="aspectFit"
          />
        </view>
        <view class="topbar__btn" @click="onGoHome">
          <image
            class="ic topbar__btn-icon"
            :src="iconUrl('home')"
            mode="aspectFit"
          />
        </view>
      </view>
      <text class="topbar__title">活动详情</text>
    </view>

    <!-- 加载中 -->
    <view v-if="pageState === 'loading'" class="state">
      <text class="state__text">正在加载活动详情…</text>
    </view>

    <!-- 活动不存在 -->
    <view v-else-if="pageState === 'notFound'" class="state">
      <text class="state__text">活动不存在或已下架</text>
      <button class="state__retry" @click="onGoHome">返回广场</button>
    </view>

    <!-- 加载失败 -->
    <view v-else-if="pageState === 'error'" class="state state--error">
      <text class="state__text">{{ errorText || "加载失败，请稍后重试" }}</text>
      <button class="state__retry" @click="loadActivity">重试</button>
    </view>

    <!-- 详情 -->
    <template v-else-if="activity">
      <view class="content">
        <!-- ① 封面 -->
        <view class="hero">
          <image
            v-if="activity.coverUrl"
            class="hero__cover"
            :src="activity.coverUrl"
            mode="aspectFill"
          />
          <image
            v-else
            class="hero__cover"
            src="/static/placeholders/activity-cover.svg"
            mode="aspectFill"
          />
          <view class="hero__scrim" />

          <!-- 左上：类目 -->
          <view class="hero__pill hero__pill--left">
            <text class="hero__pill-text">{{ categoryText }}</text>
          </view>

          <!-- 右上：报名状态 -->
          <view class="hero__pill hero__pill--right">
            <view class="hero__dot" />
            <text class="hero__pill-text hero__pill-text--right">{{
              heroStatusText
            }}</text>
          </view>

          <!-- 底部：官方一行 + 标题 -->
          <view v-if="activity.isOfficial" class="hero__official">
            <!--
              ⚠️ **图标不用 `verifiedUser`（带勾盾牌）** —— 那个字形会被读成
              「这个人被认证过」，而我们系统里**没有个人认证流程**
              （`icons.ts` 里已为此把详情页的官方标识换成**不带勾**的盾牌）。
              这里压在封面图上 ⇒ 用**白色描边**版（`shieldWhite`）。
            -->
            <image
              class="ic hero__official-icon"
              :src="iconUrl('shieldWhite')"
              mode="aspectFit"
            />
            <!--
              ⚠️ **「官方活动核验」也改掉** —— 「核验」听着像平台审核过内容，
              而我们真实做的是：① 发布人必须是**平台登记的官方身份**
              （`users.is_official_host`，B 端只有登记身份能发官方局）；
              ② 走**与 C 端发局同一条** `ActivityService.create`
              （含文本与封面图合规检测）。
              ⇒ 只说这两件真实的事。
            -->
            <text class="hero__official-text">官方发布 · 内容合规检测</text>
          </view>
          <text class="hero__title">{{ activity.title }}</text>
        </view>

        <!-- ② 快速信息条（时间 + 区域） -->
        <view class="quick">
          <view class="quick__row">
            <view class="quick__icon-wrap">
              <image
                class="ic quick__icon"
                :src="iconUrl('schedule')"
                mode="aspectFit"
              />
            </view>
            <view class="quick__body">
              <text class="quick__title">{{ timeText }}</text>
              <text v-if="durationText" class="quick__sub"
                >{{ durationText }} · 准时开场前10分钟集合</text
              >
            </view>
          </view>
          <view v-if="locationText" class="quick__row">
            <view class="quick__icon-wrap quick__icon-wrap--alt">
              <image
                class="ic quick__icon"
                :src="iconUrl('place')"
                mode="aspectFit"
              />
            </view>
            <view class="quick__body">
              <text class="quick__title">{{ locationText }}</text>
              <text v-if="activity.venueNotes" class="quick__sub">{{
                activity.venueNotes
              }}</text>
            </view>
          </view>
        </view>

        <!-- ③ 发起人资质与履约记录 -->
        <view class="panel">
          <view class="panel__head">
            <text class="panel__label">发起人资质与履约记录</text>
            <!--
              ⚠️ 设计稿这一格是「**实名认证 · 信用担保**」——
              「实名认证」在**我们系统里不存在**（`users` 表没有这个字段，
              后端也没有核验流程；手机号 ≠ 实名）→ **不显示**。
              这一格只给**有数据的那一半**：官方活动（`isOfficial`）显示「**官方活动**」。
              ⚠️ **不写「官方认证」** —— `isOfficial` 表达的是
              「**这条活动是平台官方发布的**」，不是「这个人被认证过」。
            -->
            <view
              v-if="activity.isOfficial"
              class="trust-badge"
              aria-label="官方活动"
              title="官方活动"
            >
              <image
                class="ic trust-badge__icon"
                :src="iconUrl('shieldTertiary')"
                mode="aspectFit"
              />
              <text class="trust-badge__text">官方活动</text>
            </view>
          </view>
          <view class="host">
            <view class="host__avatar-wrap">
              <view class="host__avatar">
                <image
                  v-if="activity.hostAvatarUrl"
                  class="host__avatar-photo"
                  :src="activity.hostAvatarUrl"
                  mode="aspectFill"
                />
                <text v-else class="host__avatar-text">{{
                  hostInitialText
                }}</text>
              </view>
              <!--
                头像**右下角的盾牌角标**（设计稿 C05：紫底 + 白盾牌）。
                ⚠️ **只在「官方活动」时出现**（2026-12-29 用户要求核对真实性）：
                一个盾牌压在头像上会被读成「**这个人被认证过**」——
                而「实名认证」在我们系统里**不存在**
                （`users` 表没这个字段、后端没有核验流程、手机号 ≠ 实名；
                设计稿那格「实名认证 · 信用担保」早就按 `design.md` D2.1 判为「不显示」）。
                ⇒ **没有真实字段就不显示** ⇒ 只在 `activity.isOfficial` 时出现
                （官方活动**只能**由官方发布身份发布，后端强制校验 ⇒ 这个徽章有实义）。
              -->
              <view
                v-if="activity.isOfficial"
                class="host__shield"
                aria-label="官方活动"
                title="官方活动"
              >
                <image
                  class="ic host__shield-icon"
                  :src="iconUrl('shieldWhite')"
                  mode="aspectFit"
                />
              </view>
            </view>
            <view class="host__body">
              <view class="host__name-row">
                <text class="host__name">{{ activity.hostNickname }}</text>
                <!--
                  「团长」徽章 —— **真实可知**：
                  这个卡里的人就是 `activity.hostId`（这个局的发起人），
                  所以「他是团长」不是猜的。
                  ⚠️ 设计稿写的是「局长」，我们统一用 PRD 的词「**团长**」。
                -->
                <text class="host__role">团长</text>
              </view>
              <!--
                ⚠️ 这里**不放**活动描述 ——
                设计稿把「团长的签名档」画在名字下面，而契约里**只有一段活动文案**
                （`description`）→ 它要去下面的「活动日程安排」区块
                （PRD 详情页明确要求展示「局内日程」，那是报名的人真正要看的）。
                **同一段文字不能在一屏里出现两次。**
              -->
            </view>
          </view>

          <!--
            bento：设计稿是**三格**（96分 / 4.9★ / 100%履约到场率）——
            ⚠️ 「履约到场率」与「成局次数」**契约里没有** → 只渲染**两格**
            （信用分 + 团长评分，均为真实数据），布局改成两列。
          -->
          <view class="bento">
            <view class="bento__cell">
              <view class="bento__value-row">
                <text class="bento__value bento__value--primary">{{
                  creditScoreText
                }}</text>
                <text class="bento__unit">分</text>
              </view>
              <text class="bento__label">信用分</text>
            </view>
            <view class="bento__cell bento__cell--border">
              <view class="bento__value-row">
                <text
                  v-if="ratingView.average"
                  class="bento__value bento__value--secondary"
                  >{{ ratingView.average }}</text
                >
                <!--
                  ⚠️ 没有评价时**不显示一个巨大的破折号** ——
                  在 display-stat 那个字号下，「—」会拉成一条紫色的横线，
                  看着像渲染坏了。→ 用一句实话代替。
                -->
                <text v-else class="bento__value-empty">暂无评价</text>
                <text v-if="ratingView.average" class="bento__unit">★</text>
              </view>
              <text class="bento__label">团长评分</text>
              <text v-if="ratingView.hint" class="bento__hint">{{
                ratingView.hint
              }}</text>
            </view>
          </view>
        </view>

        <!-- ③ 活动日程安排（设计稿 C05 的时间轴） -->
        <view class="panel">
          <view class="panel__head">
            <text class="panel__title">活动日程安排</text>
            <!--
              右侧副标题用**设计稿原文**「轻松无压力节奏」——
              之前这里放「共2小时」，和上面快速信息卡的副标题**重复了两遍**。
            -->
            <text class="panel__meta">轻松无压力节奏</text>
          </view>

          <!--
            ⚠️ **这一块的数据来源要说清楚**（design.md D12.3）：
            PRD 的「活动详情页」明确要求展示「**局内日程**」，
            但 PRD 的「发起活动页」表单里**没有日程这一项** → 契约里也没有字段。
            → **本期用契约里真实有的东西承载**，**格式照设计稿**：
              · 时间轴 = **真实的**开始与结束时刻（`scheduledAt` + `durationMinutes`）；
              · 说明行 = **团长自己写的活动说明**（`description`）。
            **不编造**设计稿上那三段（集合 / 热身 / 合影）—— 没人录过。
            ⚠️ 结构化日程与装备字段是 `0008c`（B 端发局页）的 Action Item。
          -->
          <view class="timeline">
            <view class="timeline__item">
              <view class="timeline__dot timeline__dot--primary" />
              <view class="timeline__body">
                <text class="timeline__title"
                  >{{ startClock }} · 准时开场，请提前10分钟集合</text
                >
                <text v-if="signatureText" class="timeline__desc">{{
                  signatureText
                }}</text>
              </view>
            </view>
            <view class="timeline__item">
              <view class="timeline__dot timeline__dot--tertiary" />
              <view class="timeline__body">
                <text class="timeline__title timeline__title--tertiary"
                  >{{ endClock }} · 活动结束</text
                >
              </view>
            </view>
          </view>

          <!--
            「装备自备与提供清单」（设计稿 C05）——
            **团长写的**（新字段 `equipmentNotes`），没写就**不渲染这个区块**（不编）。
          -->
          <view v-if="activity.equipmentNotes" class="equipment">
            <image
              class="ic equipment__icon"
              :src="iconUrl('equipmentList')"
              mode="aspectFit"
            />
            <view class="equipment__body">
              <text class="equipment__title">装备自备与提供清单</text>
              <text class="equipment__text">{{ activity.equipmentNotes }}</text>
            </view>
          </view>

          <!--
            「集合特征与指引」——
            **集合特征是团长写的**（`meetingFeature`），没写就显示占位说明，**不编造**。
            指引一行是**真数据**（活动时间 + 集合地点），不是编出来的集合安排。
            与报名成功弹层同名同结构（产品 2026-11-22 拍板：两处标题统一）。
          -->
          <view class="guide">
            <image
              class="ic guide__icon"
              :src="iconUrl('exploreOutlinePrimary')"
              mode="aspectFit"
            />
            <view class="guide__body">
              <text class="guide__title">集合特征与指引</text>
              <text v-if="guideMetaText" class="guide__meta">{{
                guideMetaText
              }}</text>
              <text v-if="meetingFeatureText" class="guide__text">{{
                meetingFeatureText
              }}</text>
              <text v-else class="guide__text guide__text--placeholder">{{
                meetingFeaturePlaceholder
              }}</text>
            </view>
          </view>
        </view>

        <!-- ④ 同行伙伴席位 -->
        <view class="panel">
          <view class="panel__head">
            <text class="panel__title">同行伙伴席位</text>
            <view class="panel__chip">
              <text class="panel__chip-text">{{ seats.locked }}</text>
            </view>
            <text
              class="panel__remaining"
              :class="{ 'panel__remaining--tight': seats.tight }"
              >{{ seats.remaining }}</text
            >
          </view>

          <view
            v-if="participantsState === 'loading'"
            class="state state--inline"
          >
            <text class="state__text">正在加载名单…</text>
          </view>

          <view
            v-else-if="participantsState === 'error'"
            class="state state--inline"
          >
            <text class="state__text">名单加载失败</text>
            <button
              class="state__retry state__retry--sm"
              @click="loadParticipants"
            >
              重试
            </button>
          </view>

          <view v-else class="seats">
            <view
              v-for="person in participants"
              :key="person.userId"
              class="seat"
            >
              <image
                v-if="person.userAvatarUrl"
                class="seat__avatar"
                :src="person.userAvatarUrl"
                mode="aspectFill"
              />
              <view v-else class="seat__avatar seat__avatar--fallback">
                <text class="seat__initial">{{
                  hostInitial(person.userNickname)
                }}</text>
              </view>
              <view class="seat__body">
                <view class="seat__name-row">
                  <text class="seat__name">{{ person.userNickname }}</text>
                  <text
                    v-if="person.userId === activity.hostId"
                    class="seat__role"
                    >团长</text
                  >
                </view>
                <text v-if="personTrustText(person)" class="seat__sub">{{
                  personTrustText(person)
                }}</text>
              </view>
            </view>

            <view
              v-for="n in emptySeats"
              :key="`empty-${n}`"
              class="seat seat--empty"
            >
              <view class="seat__avatar seat__avatar--empty">
                <image
                  class="ic seat__avatar-icon"
                  :src="iconUrl('personAdd')"
                  mode="aspectFit"
                />
              </view>
              <view class="seat__body">
                <text class="seat__name seat__name--empty">虚位以待</text>
                <text class="seat__sub">等你加入</text>
              </view>
            </view>
          </view>
        </view>

        <!-- ⑤ 费用分摊预算 -->
        <view class="panel">
          <view class="panel__head">
            <text class="panel__title panel__title--fee"
              >费用分摊预算（{{ feeModeLabelText }}）</text
            >
            <view class="panel__fee">
              <text class="panel__fee-label">人均参考</text>
              <text v-if="feePerHead" class="panel__fee-value">{{
                feePerHead
              }}</text>
              <text v-if="feePerHead" class="panel__fee-unit">/人</text>
            </view>
          </view>
          <view class="fee__line" />
          <view class="fee">
            <image
              class="ic fee__icon"
              :src="iconUrl('payments')"
              mode="aspectFit"
            />
            <text class="fee__text"
              >费用金额仅作分摊参考{{
                feePerHead ? `（人均 ${feePerHead}）` : ""
              }}，平台不代收任何费用。</text
            >
          </view>
          <text class="fee__note"
            >※
            平台仅提供预约撮合与组织工具记录，不参与任何费用代收，活动开场前线下向团长直接AA结算。</text
          >
        </view>

        <!--
          团长联系方式 —— **只有已报名者能取到**（独立端点，不在活动详情里）。
          ⚠️ **取不到就说「联系不上」**，不编造、也不显示微信号二维码
          （PRD §6 的硬约束）。

          ⚠️ **这一块住在「活动详情页」里，不在「报名成功弹层」里**（2026-12-21 修）：
          报名关系是**持久的** —— 报名成功后离开页面再回来，联系方式必须还在。
          放在弹层里 ⇒ 弹层一关，联系方式连同「无法联系团长」的说明一起消失，
          页面看起来像「从没报名过」。
        -->
        <view v-if="hostContactPhone" class="contact">
          <view class="contact__head">
            <image
              class="ic contact__icon"
              :src="iconUrl('phone')"
              mode="aspectFit"
            />
            <text class="contact__label">团长联系方式</text>
          </view>
          <text class="contact__phone">{{ hostContactPhone }}</text>
          <text class="contact__hint">请通过电话与团长联系线下集合</text>
        </view>

        <!--
          ⚠️ **只对「已报名」的人说这句话**：
          未报名的人**不该**看到「联系不上团长」—— 那是已报名者才关心的事，
          而且它会泄露「这个活动有没有留联系方式」。
        -->
        <view
          v-else-if="hostContactState === 'enrolled'"
          class="notice notice--pending"
        >
          <text class="notice__text"
            >当前无法通过平台联系团长，请按下方集合指引线下集合。</text
          >
        </view>

        <!-- 举报入口 —— 联系方式被滥用时，用户要有一个出口 -->
        <view v-if="hostContactPhone && !reportDone && !isHost" class="report">
          <view class="report__head">
            <image
              class="ic report__icon"
              :src="iconUrl('report')"
              mode="aspectFit"
            />
            <text class="report__label">遇到骚扰？举报团长</text>
          </view>
          <textarea
            class="report__input"
            placeholder="请说明发生了什么（例：团长用这个号码反复骚扰我）"
            maxlength="500"
            v-model="reportReason"
          />
          <view class="report__submit cb-press" @click="onReport">
            <text class="report__submit-text">{{
              reporting ? "提交中…" : "提交举报"
            }}</text>
          </view>
        </view>

        <view v-if="reportDone" class="notice">
          <image
            class="ic notice__icon"
            :src="iconUrl('checkCircle')"
            mode="aspectFit"
          />
          <text class="notice__text">举报已提交，我们会尽快核实处理。</text>
        </view>

        <!-- ⑥ 报名安全与紧急联系人指引（含报名表单） -->
        <!-- ⚠️ **团长看不到报名表单** —— 他是发起人，不能报名自己（2026-12-22 修） -->
        <view v-if="!isHost" class="panel">
          <view class="panel__head">
            <image
              class="ic panel__head-icon"
              :src="iconUrl('shield')"
              mode="aspectFit"
            />
            <!--
              ⚠️ **标题里不许出现「实名」** —— 我们系统里**没有实名认证流程**
              （`users` 表只有 phone / phone_hash / credit_score / is_official_host；
              手机号 ≠ 实名）。这一块真实提供的是：
              **线下活动安全免责协议** + **紧急联系人（端到端加密，仅本人与平台可见）**
              ⇒ 标题按**真实内容**写。
            -->
            <text class="panel__title">报名安全与紧急联系人指引</text>
          </view>

          <view class="field">
            <view class="field__head">
              <text class="field__label">紧急联系人电话 (必填)</text>
              <text class="field__hint">端到端脱敏加密</text>
            </view>

            <view class="field__inputs">
              <!--
                ⚠️ **设计稿 C05 只有一个输入框（电话）**。
                契约要求 `emergencyContactName` 与 `emergencyContactPhone`
                **要么都填、要么都不填**（后端对「只带一个」是拒绝，
                不拼半新半旧的联系人）→ 两种情形分别处理：
                  · 账号上**已存**联系人 → 姓名**静默复用**已存的，
                    **只显示设计稿那一个电话框**；
                  · 账号上**没存** → 没有姓名可复用 → **多显示一个姓名框**。
              -->
              <input
                v-if="!emergencyContact.saved"
                v-model="contactName"
                class="input"
                :maxlength="30"
                placeholder="紧急联系人姓名"
              />
              <view class="input-wrap">
                <input
                  v-model="contactPhone"
                  class="input input--with-icon"
                  type="number"
                  :maxlength="20"
                  placeholder="输入紧急联系人手机号以备应急核验"
                />
                <image
                  class="ic input__lock"
                  :src="iconUrl('lock')"
                  mode="aspectFit"
                />
              </view>
              <text class="field__note"
                >仅在不可抗力或线下联络异常时供系统应急调用，不会公开展示给其他搭子。</text
              >
            </view>
          </view>

          <!--
            ⚠️ **顺序按设计稿 C05**：先「安全警示」框，**后**免责协议勾选。
            （之前是协议在前、警示在后 —— 与设计稿相反。）
          -->
          <view class="warning">
            <image
              class="ic warning__icon"
              :src="iconUrl('warning')"
              mode="aspectFit"
            />
            <text class="warning__text"
              >安全警示：平台仅提供线下健康活动发起与信息撮合，请参与者自觉评估身体状况，量力而行，妥善保管个人贵重财物，严防私下财物借贷。</text
            >
          </view>

          <!-- 免责协议（必勾） -->
          <view class="agreement" @click="agreement = !agreement">
            <view
              class="agreement__box"
              :class="{ 'agreement__box--checked': agreement }"
            >
              <image
                v-if="agreement"
                class="ic agreement__check"
                :src="iconUrl('check')"
                mode="aspectFit"
              />
            </view>
            <text class="agreement__text"
              >我已年满18周岁，已仔细阅读并确认同意《线下活动安全免责协议》与《同城文明守则》。</text
            >
          </view>
        </view>
      </view>

      <!--
        底部固定操作条。
        ⚠️ **「在线问局」按钮本期不做**（用户 2026-11-19 拍板）：
        平台**不做站内即时聊天**（PRD 硬约束），
        留一个只能弹提示的按钮不如没有 —— 报名后线下联系团长即可。
      -->
      <view class="actionbar">
        <view class="actionbar__side" @click="onShare">
          <image
            class="ic actionbar__side-icon"
            :src="iconUrl('share')"
            mode="aspectFit"
          />
          <text class="actionbar__side-text">分享活动</text>
        </view>
        <view class="actionbar__main">
          <!--
            ⚠️ **这里不放红色的提示文案**（用户 2026-11-19 拍板去掉）——
            不能报名时，**原因直接写进按钮文案**（见 \`ctaText\`），
            不在按钮上方再挂一行红字。
          -->
          <!--
            **已报名 ⇒ 一组紧凑状态**（不是灰色按钮、不是占满宽度的条 —— 2026-12-29 反馈）：
            ① 灰色的**满宽**圆角块 = **禁用按钮**的皮（用户以为坏了点不动）；
            ② 满宽的条占掉底栏大半，**挤**。
            ⇒ 改成右对齐的一组：**状态胶囊**（● 已报名 · 待确认）
            + **旁边的小号红色「取消报名」**（水平排列、不满宽、不压主按钮）。
            ⚠️ 「取消报名」与状态**同一组** —— 它是这条报名记录的**状态操作**，
            孤零零放在页面中间（安全指引与底栏之间）会**和状态脱节**。
            ⚠️ **只在「我已报名」这一态**：其余态（发起人 / 名额满 / 已截止）**仍是按钮**。
          -->
          <view v-if="enrolledState" class="actionbar__enrolled">
            <view class="actionbar__status">
              <view class="actionbar__status-dot" />
              <text class="actionbar__status-text">{{
                enrolledStatusText
              }}</text>
            </view>
            <!--
              ⚠️ **取消报名自己的显示条件**（`canCancel`：我已报名 + **活动开始前**，
              与服务端判定同源）—— **开始后不显示**，
              状态胶囊留着（用户仍然能看到「我报过名」）。
            -->
            <view v-if="canCancel" class="actionbar__cancel" @click="onCancel">
              <text class="actionbar__cancel-text">{{
                cancelling ? "取消中…" : "取消报名"
              }}</text>
            </view>
          </view>
          <button
            v-else
            class="actionbar__cta"
            :class="{ 'actionbar__cta--disabled': !canEnroll }"
            :disabled="!canEnroll"
            @click="onEnroll"
          >
            <text class="actionbar__cta-text">{{ ctaText }}</text>
            <image
              class="ic actionbar__cta-icon"
              :src="iconUrl('arrowForward')"
              mode="aspectFit"
            />
          </button>
        </view>
      </view>

      <!-- 报名成功弹层 -->
      <view v-if="showSuccess" class="modal" @click="onCloseSuccess">
        <view class="modal__sheet" @click.stop>
          <view class="modal__handle" />
          <view class="modal__head">
            <view class="modal__title-row">
              <image
                class="ic modal__check"
                :src="iconUrl('checkCircle')"
                mode="aspectFit"
              />
              <text class="modal__title">预约席位锁定成功</text>
            </view>
            <view class="modal__close" @click="onCloseSuccess">
              <image
                class="ic modal__close-icon"
                :src="iconUrl('close')"
                mode="aspectFit"
              />
            </view>
          </view>

          <text class="modal__text"
            >您已成功报名【{{ activity.title }}】第{{
              activity.enrolledCount + 1
            }}个席位。请记住下面的集合特征，线下按它相认。</text
          >

          <!--
            「集合特征与指引」—— 与活动详情页**同名同结构**
            （产品 2026-11-22 拍板：两处标题统一）。
            集合特征是**团长写的**（`meetingFeature`），没写就显示占位说明，**不编造**。
          -->
          <view class="guide guide--card">
            <view class="guide__body">
              <text class="guide__title">集合特征与指引</text>
              <text v-if="guideMetaText" class="guide__meta">{{
                guideMetaText
              }}</text>
              <text v-if="meetingFeatureText" class="guide__text">{{
                meetingFeatureText
              }}</text>
              <text v-else class="guide__text guide__text--placeholder">{{
                meetingFeaturePlaceholder
              }}</text>
            </view>
            <view
              v-if="meetingFeatureText"
              class="guide__copy"
              @click="onCopyMeetingFeature"
            >
              <image
                class="ic guide__copy-icon"
                :src="iconUrl('contentCopy')"
                mode="aspectFit"
              />
              <text class="guide__copy-text">复制集合特征</text>
            </view>
          </view>

          <view class="notice">
            <image
              class="ic notice__icon"
              :src="iconUrl('info')"
              mode="aspectFit"
            />
            <text class="notice__text"
              >若因突发情况无法按时履约，请提前4小时告知团长，以免影响您的信誉评分。</text
            >
          </view>

          <button class="modal__done" @click="onCloseSuccess">
            完成并返回活动
          </button>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.page {
  min-height: 100vh;
  background: var(--cb-surface);
  color: var(--cb-on-surface);
}

/* ---------------- 顶栏 ---------------- */
.topbar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 50;
  height: 108rpx;
  padding-top: env(safe-area-inset-top, 0px);
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(250, 248, 255, 0.85);
  backdrop-filter: blur(40rpx);
  -webkit-backdrop-filter: blur(40rpx);
  box-shadow: 0 2rpx 16rpx rgba(0, 0, 0, 0.03);
}

.topbar__title {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 700;
  color: var(--cb-on-surface);
}

.topbar__left {
  position: absolute;
  left: var(--cb-space-lg);
  display: flex;
  align-items: center;
  gap: var(--cb-space-sm);
}

.topbar__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64rpx;
  height: 64rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.85);
  box-shadow: 0 2rpx 16rpx rgba(0, 0, 0, 0.04);
}

.topbar__btn-icon {
  width: 32rpx;
  height: 32rpx;
}

/* ---------------- 内容 ---------------- */
.content {
  position: relative;
  padding: 132rpx var(--cb-space-lg) 220rpx;
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-lg);
}

/* ---------------- ① 封面（设计稿 h-56 = 224px = 431rpx） ---------------- */
.hero {
  position: relative;
  width: 100%;
  height: 431rpx;
  border-radius: var(--cb-radius-lg);
  overflow: hidden;
  box-shadow: 0 8rpx 24rpx rgba(15, 23, 42, 0.08);
}

.hero__cover {
  width: 100%;
  height: 100%;
  display: block;
}

.hero__scrim {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  background: linear-gradient(
    to top,
    rgba(19, 27, 46, 0.9) 0%,
    rgba(19, 27, 46, 0.35) 45%,
    rgba(19, 27, 46, 0.12) 100%
  );
}

.hero__pill {
  position: absolute;
  top: var(--cb-space-md);
  display: flex;
  align-items: center;
  gap: 8rpx;
  padding: 8rpx 20rpx;
  border-radius: 999rpx;
}

.hero__pill--left {
  left: var(--cb-space-md);
  background: rgba(255, 255, 255, 0.92);
}

.hero__pill--right {
  right: var(--cb-space-md);
  background: var(--cb-secondary-container);
}

/* 报名状态那个小圆点（纯 CSS —— 圆点属于「极简几何图形」） */
.hero__dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: 999rpx;
  background: #ffffff;
  animation: cb-pulse 1.6s ease-in-out infinite;
}

@keyframes cb-pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(0.82);
  }
}

.hero__pill-text {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.hero__pill-text--right {
  color: var(--cb-on-secondary-container);
  font-weight: 700;
}

.hero__official {
  position: absolute;
  left: var(--cb-space-md);
  right: var(--cb-space-md);
  bottom: 108rpx;
  display: flex;
  align-items: center;
  gap: 6rpx;
}

.hero__official-icon {
  width: 22rpx;
  height: 22rpx;
}

.hero__official-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-primary-fixed);
}

.hero__title {
  position: absolute;
  left: var(--cb-space-md);
  right: var(--cb-space-md);
  bottom: var(--cb-space-md);
  font-size: var(--cb-font-headline-md);
  line-height: var(--cb-lh-headline-md);
  font-weight: 700;
  color: var(--cb-on-primary);
}

/* ---------------- ② 快速信息条 ---------------- */
.quick {
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-md);
  padding: var(--cb-space-lg);
  border-radius: var(--cb-radius-lg);
  background: var(--cb-surface-container-lowest);
  box-shadow: 0 2rpx 8rpx rgba(15, 23, 42, 0.05);
}

.quick__row {
  display: flex;
  align-items: flex-start;
  gap: var(--cb-space-md);
}

.quick__icon-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56rpx;
  height: 56rpx;
  border-radius: 999rpx;
  background: var(--cb-primary-fixed);
  flex-shrink: 0;
}

.quick__icon-wrap--alt {
  background: var(--cb-surface-container-highest);
}

.quick__icon {
  width: 32rpx;
  height: 32rpx;
}

.quick__body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.quick__title {
  font-size: var(--cb-font-label-lg);
  line-height: var(--cb-lh-label-lg);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.quick__sub {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

/* ---------------- 通用面板 ---------------- */
.panel {
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-md);
  padding: var(--cb-space-lg);
  border-radius: var(--cb-radius-lg);
  background: var(--cb-surface-container-lowest);
  box-shadow: 0 2rpx 8rpx rgba(15, 23, 42, 0.05);
}

.panel__head {
  display: flex;
  align-items: center;
  gap: var(--cb-space-sm);
}

.panel__head-icon {
  width: 36rpx;
  height: 36rpx;
}

.panel__label {
  flex: 1;
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--cb-on-surface-variant);
}

.panel__title {
  flex: 1;
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.panel__title--fee {
  font-size: var(--cb-font-label-lg);
  line-height: var(--cb-lh-label-lg);
}

.panel__chip {
  padding: 4rpx 16rpx;
  border-radius: 999rpx;
  background: var(--cb-primary-fixed);
}

.panel__chip-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-primary);
}

.panel__remaining {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 700;
  color: var(--cb-tertiary);
}

.panel__remaining--tight {
  color: var(--cb-error);
}

.panel__fee {
  display: flex;
  align-items: baseline;
  gap: 4rpx;
}

.panel__fee-label {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

.panel__fee-value {
  font-size: var(--cb-font-headline-md);
  line-height: var(--cb-lh-headline-md);
  font-weight: 700;
  color: var(--cb-primary);
}

.panel__fee-unit {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

/* ---------------- ③ 发起人 ---------------- */
.host {
  display: flex;
  align-items: center;
  gap: var(--cb-space-md);
}

.host__avatar-wrap {
  position: relative;
  flex-shrink: 0;
}

.host__avatar {
  width: 96rpx;
  height: 96rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--cb-surface-container-high);
}

.host__avatar-text {
  font-size: var(--cb-font-headline-lg);
  line-height: var(--cb-lh-headline-lg);
  font-weight: 700;
  color: var(--cb-on-surface-variant);
}

/* 团长的真实头像（没有上传过就退回首字徽章） */
.host__avatar-photo {
  width: 96rpx;
  height: 96rpx;
  border-radius: 999rpx;
}

/* 「装备自备与提供清单」（设计稿 C05） */
.equipment {
  display: flex;
  align-items: flex-start;
  gap: var(--cb-space-md);
  padding: var(--cb-space-md);
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
}

.equipment__icon {
  width: 36rpx;
  height: 36rpx;
  flex-shrink: 0;
}

.equipment__body {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  min-width: 0;
}

.equipment__title {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.equipment__text {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

/* 头像右下角的**盾牌角标**（设计稿 C05：`bg-primary-container` 圆底 + 白盾牌） */
.host__shield {
  position: absolute;
  right: -8rpx;
  bottom: -8rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  /* 设计稿 w-5 h-5 = 20px */
  width: 40rpx;
  height: 40rpx;
  border-radius: 999rpx;
  background: var(--cb-primary-container);
  /* ⚠️ **带一点阴影** —— 让角标从头像上「浮」起来（设计稿有 shadow） */
  box-shadow: 0 2rpx 8rpx rgba(15, 23, 42, 0.2);
}

.host__shield-icon {
  /* 设计稿 12px */
  width: 24rpx;
  height: 24rpx;
}

.host__body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.host__name {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.host__name-row {
  display: flex;
  align-items: center;
  gap: var(--cb-space-sm);
}

/* 「团长」徽章（真实：`activity.hostId` 就是这个人） */
.host__role {
  padding: 2rpx 12rpx;
  border-radius: 6rpx;
  background: var(--cb-surface-container-high);
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface);
}

/* 信任卡右上角的徽章位（设计稿是「实名认证 · 信用担保」——
   实名认证我们系统里没有，只给有数据的那一半） */
.trust-badge {
  display: flex;
  align-items: center;
  gap: 4rpx;
  padding: 4rpx 14rpx;
  border-radius: 999rpx;
  background: var(--cb-tertiary-fixed);
}

.trust-badge__icon {
  width: 22rpx;
  height: 22rpx;
}

.trust-badge__text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 700;
  color: var(--cb-tertiary-container);
}

.host__signature {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

/* bento（两格 —— 见模板注释） */
.bento {
  display: flex;
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
  overflow: hidden;
}

.bento__cell {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4rpx;
  padding: var(--cb-space-md) 0;
}

.bento__cell--border {
  border-left: 1rpx solid var(--cb-outline-variant);
}

.bento__value-row {
  display: flex;
  align-items: baseline;
  gap: 4rpx;
}

.bento__value {
  font-size: var(--cb-font-headline-xl);
  line-height: var(--cb-lh-headline-xl);
  font-weight: 800;
}

.bento__value--primary {
  color: var(--cb-primary);
}

.bento__value--secondary {
  color: var(--cb-secondary);
}

.bento__unit {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface-variant);
}

/* 没有评价时的替代文案（不用巨大的破折号） */
.bento__value-empty {
  font-size: var(--cb-font-label-lg);
  line-height: var(--cb-lh-label-lg);
  font-weight: 600;
  color: var(--cb-on-surface-variant);
}

.bento__label {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

.bento__hint {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-outline);
}

/* ---------------- ③ 活动日程安排（设计稿 C05 的时间轴） ---------------- */
.timeline {
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-md);
  padding-left: var(--cb-space-md);
  position: relative;
}

/* 时间轴的那条竖线（纯 CSS 的细线 —— 属于「极简几何图形」） */
.timeline::before {
  content: "";
  position: absolute;
  left: 11rpx;
  top: 12rpx;
  bottom: 12rpx;
  width: 2rpx;
  background: var(--cb-surface-container-highest);
}

.timeline__item {
  position: relative;
  display: flex;
  align-items: flex-start;
}

.timeline__dot {
  position: absolute;
  left: -24rpx;
  top: 8rpx;
  width: 16rpx;
  height: 16rpx;
  border-radius: 999rpx;
  box-shadow: 0 0 0 6rpx var(--cb-surface-container-lowest);
}

/* 设计稿：前两点是主色，第三点是辅色（翠绿） */
.timeline__dot--primary {
  background: var(--cb-primary-container);
}

.timeline__dot--tertiary {
  background: var(--cb-tertiary);
}

.timeline__body {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  min-width: 0;
}

.timeline__title {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-primary);
}

.timeline__title--tertiary {
  color: var(--cb-tertiary);
}

.timeline__desc {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

/* ---------------- ④ 席位（2 列网格） ---------------- */
.seats {
  display: flex;
  flex-wrap: wrap;
  gap: var(--cb-space-sm);
}

.seat {
  display: flex;
  align-items: center;
  gap: var(--cb-space-sm);
  width: calc(50% - var(--cb-space-sm) / 2);
  box-sizing: border-box;
  padding: var(--cb-space-sm);
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
}

.seat--empty {
  background: rgba(234, 221, 255, 0.45);
}

.seat__avatar {
  width: 64rpx;
  height: 64rpx;
  border-radius: 999rpx;
  flex-shrink: 0;
}

.seat__avatar--fallback,
.seat__avatar--empty {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--cb-surface-container-highest);
}

.seat__avatar--empty {
  background: var(--cb-secondary-fixed);
}

.seat__avatar-icon {
  width: 30rpx;
  height: 30rpx;
}

.seat__initial {
  font-size: var(--cb-font-label-lg);
  line-height: var(--cb-lh-label-lg);
  font-weight: 700;
  color: var(--cb-on-surface-variant);
}

.seat__body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.seat__name-row {
  display: flex;
  align-items: center;
  gap: 6rpx;
}

.seat__name {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.seat__name--empty {
  color: var(--cb-secondary);
}

.seat__role {
  padding: 2rpx 10rpx;
  border-radius: 6rpx;
  background: var(--cb-primary-fixed);
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-primary);
}

.seat__sub {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

/* ---------------- ⑤ 费用 ---------------- */
.fee__line {
  height: 1rpx;
  width: 100%;
  background: var(--cb-surface-container-high);
}

.fee {
  display: flex;
  align-items: flex-start;
  gap: var(--cb-space-sm);
}

.fee__icon {
  width: 36rpx;
  height: 36rpx;
}

.fee__text {
  flex: 1;
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

.fee__note {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface);
}

/* ---------------- ⑥ 报名表单 ---------------- */
.field {
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-sm);
  padding: var(--cb-space-md);
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
}

.field__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--cb-space-sm);
}

.field__label {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.field__hint {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-tertiary);
}

.field__saved-text {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

.field__inputs {
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-sm);
}

.input {
  height: 84rpx;
  padding: 0 var(--cb-space-md);
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-lowest);
  font-size: var(--cb-font-body-md);
  line-height: var(--cb-lh-body-md);
  color: var(--cb-on-surface);
}

/* 带锁图标的输入框（设计稿 C05：锁在**框内右侧**） */
.input-wrap {
  position: relative;
}

.input--with-icon {
  padding-right: 80rpx;
}

.input__lock {
  position: absolute;
  right: var(--cb-space-md);
  top: 50%;
  margin-top: -18rpx;
  width: 36rpx;
  height: 36rpx;
}

.field__note {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

/* ---------------- 免责协议 ---------------- */
.agreement {
  display: flex;
  align-items: flex-start;
  gap: var(--cb-space-sm);
}

.agreement__box {
  width: 36rpx;
  height: 36rpx;
  margin-top: 2rpx;
  border-radius: 6rpx;
  border: 2rpx solid var(--cb-outline);
  background: var(--cb-surface-container-lowest);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.agreement__box--checked {
  border-color: var(--cb-primary);
  background: var(--cb-primary);
}

.agreement__check {
  width: 26rpx;
  height: 26rpx;
}

.agreement__text {
  flex: 1;
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface);
}

/* ---------------- 警示 ---------------- */
.warning {
  display: flex;
  align-items: flex-start;
  gap: var(--cb-space-sm);
  padding: var(--cb-space-md);
  border-radius: var(--cb-radius-md);
  background: rgba(255, 218, 214, 0.4);
}

.warning__icon {
  width: 32rpx;
  height: 32rpx;
}

.warning__text {
  flex: 1;
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-error);
}

/* ---------------- 状态 ---------------- */
.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--cb-space-sm);
  padding: 92rpx var(--cb-space-lg);
}

.state--inline {
  padding: var(--cb-space-lg) 0;
}

.state__text {
  font-size: var(--cb-font-body-md);
  line-height: var(--cb-lh-body-md);
  color: var(--cb-on-surface-variant);
  text-align: center;
}

.state--error .state__text {
  color: var(--cb-error);
}

.state__retry {
  margin-top: var(--cb-space-sm);
  height: 64rpx;
  padding: 0 40rpx;
  border: none;
  border-radius: 999rpx;
  background: var(--cb-primary);
  font-size: var(--cb-font-label-md);
  font-weight: 600;
  line-height: 64rpx;
  color: var(--cb-on-primary);
}

.state__retry--sm {
  height: 56rpx;
  padding: 0 32rpx;
  line-height: 56rpx;
}

.state__retry::after {
  border: none;
}

/* ---------------- 底部操作条 ---------------- */
.actionbar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  gap: var(--cb-space-md);
  padding: var(--cb-space-sm) var(--cb-space-lg)
    /* ⚠️ **底部多留一点**（12px + 安全区）——
       2026-12-29 用户反馈「贴在最底边」：底栏内容离屏幕底沿太近，
       看着像被裁掉了（iPhone 上还有安全区横条）。 */
    calc(env(safe-area-inset-bottom, 0px) + var(--cb-space-md));
  background: rgba(255, 255, 255, 0.95);
  backdrop-filter: blur(40rpx);
  -webkit-backdrop-filter: blur(40rpx);
  box-shadow: 0 -4rpx 24rpx rgba(15, 23, 42, 0.06);
}

.actionbar__side {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2rpx;
  width: 92rpx;
  flex-shrink: 0;
}

.actionbar__side-icon {
  width: 36rpx;
  height: 36rpx;
}

.actionbar__side-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

.actionbar__main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.actionbar__cta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--cb-space-sm);
  height: 88rpx;
  margin: 0;
  padding: 0 var(--cb-space-lg);
  border: none;
  border-radius: 999rpx;
  background: var(--cb-primary);
  box-shadow: 0 6rpx 16rpx rgba(53, 37, 205, 0.2);
}

.actionbar__cta--disabled {
  background: var(--cb-surface-container-highest);
  box-shadow: none;
}

.actionbar__cta-text {
  font-size: var(--cb-font-label-lg);
  line-height: var(--cb-lh-label-lg);
  font-weight: 700;
  color: var(--cb-on-primary);
}

.actionbar__cta--disabled .actionbar__cta-text {
  color: var(--cb-on-surface-variant);
}

.actionbar__cta-icon {
  width: 32rpx;
  height: 32rpx;
}

.actionbar__cta::after {
  border: none;
}

/* ---------------- 已报名状态组（0020） ---------------- */

/**
 * 已报名这一态的底栏右侧：**状态胶囊 + 取消报名**，**同一组、水平排列**。
 *
 * ⚠️ **为什么是「一组」**（2026-12-29 用户反馈）：
 * 「取消报名」是**这条报名记录的状态操作** ⇒ 它必须和状态**挨在一起**；
 * 孤零零放在页面中间（安全指引与底栏之间）会**和状态脱节**，
 * 看着像一条无关的提示。
 *
 * ⇒ 不满宽（右对齐）、不压主按钮；「取消报名」是小号红字 + **≥32px 热区**。
 */
.actionbar__enrolled {
  display: flex;
  align-items: center;
  /* 右对齐的一组，不占满宽度 */
  justify-content: flex-end;
  gap: var(--cb-space-md);
}

/**
 * 「已报名 · 待确认」—— **紧凑的小胶囊**，不是满宽的按钮形状。
 *
 * ⚠️ **为什么不能是「满宽浅灰条」**（2026-12-29 用户反馈）：
 * ① 灰色的**满宽**圆角块 = **禁用按钮**的皮 ⇒ 用户以为「坏了 / 点不动」；
 * ② 满宽的条占掉底栏大半，**挤**。
 */
.actionbar__status {
  display: inline-flex;
  align-items: center;
  gap: 10rpx;
  padding: 10rpx 24rpx;
  border-radius: 999rpx;
  background: var(--cb-surface-container-highest);
  /* ⚠️ **不拉伸**（父级是 flex 行）⇒ 胶囊只包住自己的文字 */
  flex-shrink: 0;
}

/** 状态点 —— 「已报名」是**好状态** ⇒ 用绿色系（`--cb-tertiary`）。 */
.actionbar__status-dot {
  width: 14rpx;
  height: 14rpx;
  border-radius: 50%;
  background: var(--cb-tertiary);
  flex-shrink: 0;
}

.actionbar__status-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  /* ⚠️ **不加粗** —— 粗体 + 圆角块会被读成按钮 */
  font-weight: 500;
  color: var(--cb-on-surface-variant);
}

/**
 * 「取消报名」—— **小号红色文字按钮**（无底色、无描边）。
 *
 * ⚠️ **点击热区 ≥32px**（小字本身只有 ~10px 高，手指按不准）
 * ⇒ 上下靠 `min-height` 撑开、左右给 padding（竖着长的手指也按得中）。
 */
.actionbar__cancel {
  display: inline-flex;
  align-items: center;
  min-height: 64rpx;
  padding: 0 16rpx;
  flex-shrink: 0;
}

.actionbar__cancel-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  /* 危险动作 ⇒ 用错误色（与「取消活动」同一个色，用户一眼认出是危险操作） */
  color: var(--cb-error);
}

/* ---------------- 报名成功弹层 ---------------- */
.modal {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(19, 27, 46, 0.5);
}

.modal__sheet {
  width: 100%;
  max-width: 750rpx;
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-md);
  padding: var(--cb-space-lg);
  padding-bottom: calc(env(safe-area-inset-bottom, 0px) + var(--cb-space-lg));
  border-radius: var(--cb-radius-lg) var(--cb-radius-lg) 0 0;
  background: var(--cb-surface-container-lowest);
}

.modal__handle {
  width: 80rpx;
  height: 8rpx;
  border-radius: 999rpx;
  background: var(--cb-outline-variant);
  align-self: center;
}

.modal__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--cb-space-sm);
}

.modal__title-row {
  display: flex;
  align-items: center;
  gap: var(--cb-space-sm);
  min-width: 0;
}

.modal__check {
  width: 40rpx;
  height: 40rpx;
}

.modal__title {
  font-size: var(--cb-font-headline-md);
  line-height: var(--cb-lh-headline-md);
  font-weight: 700;
  color: var(--cb-on-surface);
}

.modal__close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56rpx;
  height: 56rpx;
  border-radius: 999rpx;
  background: var(--cb-surface-container-high);
}

.modal__close-icon {
  width: 28rpx;
  height: 28rpx;
}

.modal__text {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

/* 「集合特征与指引」—— 活动详情页与报名成功弹层**同名同结构** */
.guide {
  display: flex;
  align-items: flex-start;
  gap: var(--cb-space-md);
  padding: var(--cb-space-md);
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
}

.guide__icon {
  width: 36rpx;
  height: 36rpx;
  flex-shrink: 0;
}

.guide__body {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  min-width: 0;
  flex: 1;
}

.guide__title {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface);
}

/** 指引一行 —— 活动时间 + 集合地点（真实值）。 */
.guide__meta {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

/** 集合特征正文 —— 团长写的。 */
.guide__text {
  font-size: var(--cb-font-body-md);
  line-height: var(--cb-lh-body-md);
  color: var(--cb-on-surface);
}

/** 团长没写时的占位说明 —— 不编造集合特征。 */
.guide__text--placeholder {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

/* 报名成功弹层里的那张卡 —— 底色更重、集合特征更醒目 */
.guide--card {
  align-items: center;
  justify-content: space-between;
  padding: var(--cb-space-lg);
  background: var(--cb-surface-container);
}

.guide--card .guide__text {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 700;
  color: var(--cb-primary);
}

.guide--card .guide__text--placeholder {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  font-weight: 400;
  color: var(--cb-on-surface-variant);
}

.guide__copy {
  display: flex;
  align-items: center;
  gap: 8rpx;
  padding: 10rpx 24rpx;
  border-radius: 999rpx;
  background: var(--cb-primary);
  flex-shrink: 0;
}

.guide__copy-icon {
  width: 28rpx;
  height: 28rpx;
}

.guide__copy-text {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-primary);
}

.notice {
  display: flex;
  align-items: flex-start;
  gap: var(--cb-space-sm);
  padding: var(--cb-space-sm);
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
}

.notice--pending {
  background: rgba(255, 218, 214, 0.4);
}

/* ---------- 团长联系方式（报名成功后可见） ---------- */
.contact {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  padding: 24rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-tertiary-fixed);
}

.contact__head {
  display: flex;
  align-items: center;
  gap: 8rpx;
}

.contact__icon {
  width: 30rpx;
  height: 30rpx;
}

/*
 * ⚠️ **文字颜色用 `--cb-on-tertiary-fixed`，不是 `--cb-on-tertiary-container`**。
 *
 * 这一块的底色是 `--cb-tertiary-fixed`（#6ffbbe，浅薄荷绿）⇒
 * 配对的「on」token 是 `--cb-on-tertiary-fixed`（#002113），
 * 对比度 **13.22:1**（WCAG AAA）。
 *
 * ⚠️ **之前用的是 `--cb-on-tertiary-container`（#67f4b7）** ——
 * 那个 token 属于 `--cb-tertiary-container`（#006e4b 深绿）那一族，
 * 放在**浅绿底**上对比度只有 **1.07:1** ⇒
 * 「团长联系方式」这几个字**几乎看不见**（2026-12-26 修）。
 * ⇒ 教训：**token 的名字是配对关系**（`on-X` 配 `X`），
 * 跨族用就是「浅底浅字」—— 见 `apps/app/test/contrast.spec.ts` 的机械守卫。
 */
.contact__label {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-tertiary-fixed);
}

.contact__phone {
  font-size: var(--cb-font-headline-lg);
  line-height: var(--cb-lh-headline-lg);
  font-weight: 700;
  /* ⚠️ 原本是 `--cb-tertiary-container`（#006e4b）—— 那是个**容器色**，
   * 拿它当文字色是**跨族**（对比度 4.87:1，只刚过 AA）。
   * 换成配对的 `on-tertiary-fixed` ⇒ **13.22:1**（AAA）。 */
  color: var(--cb-on-tertiary-fixed);
}

.contact__hint {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

/* ---------- 举报入口 ---------- */
.report {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  padding: 24rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container);
}

.report__head {
  display: flex;
  align-items: center;
  gap: 8rpx;
}

.report__icon {
  width: 30rpx;
  height: 30rpx;
}

.report__label {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface-variant);
}

.report__input {
  width: 100%;
  height: 140rpx;
  padding: 16rpx;
  border-radius: var(--cb-radius-sm);
  background: var(--cb-surface-container-lowest);
  border: 1rpx solid var(--cb-outline-variant);
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface);
}

.report__submit {
  align-self: flex-end;
  padding: 14rpx 32rpx;
  border-radius: var(--cb-radius-full);
  background: var(--cb-primary-container);
}

.report__submit-text {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-primary);
}

.notice__icon {
  width: 30rpx;
  height: 30rpx;
}

.notice__text {
  flex: 1;
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

.modal__done {
  height: 88rpx;
  margin: 0;
  border: none;
  border-radius: 999rpx;
  background: var(--cb-surface-container-highest);
  font-size: var(--cb-font-label-lg);
  font-weight: 700;
  line-height: 88rpx;
  color: var(--cb-on-surface);
}

.modal__done::after {
  border: none;
}
</style>
