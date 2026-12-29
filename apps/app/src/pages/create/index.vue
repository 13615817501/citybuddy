<script setup lang="ts">
/**
 * C 端发起活动页（设计稿 C04）。
 *
 * ⚠️ **设计稿是视觉稿，不是数据稿** —— 逐条处置：
 *   ① 「距你 2.3km」→ **不显示**：契约里没有距离维度，前端算出来的是前端自己编的；
 *   ② 「重新定位」（my_location）→ **不做**：本期地理粒度只到行政区划，
 *      且小程序的位置授权要隐私声明；改成「选区 + 详细地址」；
 *   ③ 「官方图片安全检测通过」→ **不这么说**：合规检测发生在**发局时**，
 *      选完图还没检测过 → 改成「封面图将在发布时进行内容安全检测」；
 *      而且它是**中性提示**（info 图标 + 弱化胶囊），不是红色报错样式；
 *   ④ 「更多类型」→ **不需要**：契约的 7 个类目一次列全（复用广场页那份映射表）；
 *   ⑤ 「场地设施说明 / 装备清单」→ **本轮不做输入位**：设计稿没画，
 *      发局页的字段清单里也没有（0008b 加了后端字段，详情页那一行不填就不显示）。
 *
 * ⚠️ **手机号不进合规规则层**（后端那条）—— 前端也**不做**「手机号像不像引流」的判断，
 * 只做**格式**校验（11 位、以 1 开头）。
 */
import { computed, ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import type {
  ActivityDto,
  AdministrativeDivisionDto,
} from "@citybuddy/api-client";
// 人数下限来自跨端契约（**不在前端另写一个 3**）：平台成局门槛
import { MinActivityCapacity } from "@citybuddy/shared";
import { activityApi } from "@/api/activity";
import { geoApi } from "@/api/geo";
import { ApiError, isUnauthorized } from "@/api/client";
import { useUserStore } from "@/stores/user";
import { iconUrl } from "@/constants/icons";
import { CREATE_CATEGORY_OPTIONS } from "@/constants/activity-categories";
import {
  publishErrorMessage,
  publishFieldErrorText,
} from "@/utils/activity-view";
import {
  friendlyDate as formatFriendlyDate,
  adoptAiCopywriting,
  phoneErrorText,
  startTimeInFuture,
} from "@/utils/create-view";
import {
  CancelledError,
  pickCoverImage,
  uploadCoverToStorage,
} from "@/utils/upload";
import DistrictPicker from "@/components/district-picker.vue";
import DistrictSheet from "@/components/district-sheet.vue";

const store = useUserStore();

// ---------------------------------------------------------------- 表单状态

/**
 * 表单字段的**初始值** —— 用来判断「用户动过没有」。
 *
 * ⚠️ **为什么比「是不是空」更准** —— `capacity` 的初值是 `4`（不是空），
 * `category` 的初值是 `"sports"` ⇒ 用「空不空」判会**永远不预填**。
 * 而「**还等于初值**」正好等于「**用户没动过它**」⇒ 预填**不覆盖用户的选择**。
 */
const INITIAL = {
  title: "",
  description: "",
  category: "sports",
  districtCode: null as string | null,
  address: "",
  meetingFeature: "",
  capacity: 4,
  feeMode: "aa" as "free" | "aa" | "fixed",
  feeInput: "",
  endClock: "22:00",
};

const title = ref(INITIAL.title);
const category = ref<string>(INITIAL.category);
const districtCode = ref<string | null>(INITIAL.districtCode);
const address = ref(INITIAL.address);
const meetingFeature = ref(INITIAL.meetingFeature);
const hostContactPhone = ref("");
const capacity = ref(INITIAL.capacity);
/** 人数上下限 —— 下限是平台成局门槛（契约里的 `MinActivityCapacity`），不在前端另写一个 3 */
const minCapacity = MinActivityCapacity;
const maxCapacity = 500;
const feeMode = ref<"free" | "aa" | "fixed">(INITIAL.feeMode);
/** 费用金额的**输入原文**（字符串）—— 保留原文才能让用户看到自己输入的「1.」 */
const feeInput = ref(INITIAL.feeInput);
const description = ref(INITIAL.description);

/**
 * 标题长度上限 —— **按契约的 60**（`title: z.string().min(1).max(60)`）。
 *
 * ⚠️ 设计稿画的是「11/24」，但**契约上限是 60**：
 * 前端写死 24 会让「长标题」这条路径在提交时被后端拒（422），
 * 而用户看不出为什么。⇒ 计数与 `maxlength` 都按 60。
 */
const TITLE_MAX = 60;
const titleLength = computed(() => title.value.length);

/**
 * 手机号格式校验（**只管格式**，不管「像不像引流」）。
 *
 * ⚠️ 11 位、以 1 开头、第二位 3–9。**选填** ⇒ 空值不算错。
 * ⚠️ **不引入「像不像引流」的判断** —— 那是后端合规规则层的事，
 * 前端自己加一套只会和后端不一致（项目里已经有一次教训：
 * 手机号形态不能走 `matchSensitiveWords`）。
 */
/** 团长联系方式的校验结果（`null` = 合法）—— 判定逻辑在 util 里，可单测。 */
const hostContactPhoneError = computed<string | null>(() =>
  phoneErrorText(hostContactPhone.value),
);

const hostContactPhoneValid = computed(
  () => hostContactPhoneError.value === null,
);
/**
 * 手机号**是否被碰过**（失焦/点了发布）—— 只在碰过之后才显示红字。
 * 与 {@link feeTouched} 同一套「不拿没让用户填的字段吓唬人」的逻辑。
 */
const phoneTouched = ref(false);

/**
 * 团长联系方式**要不要显示红字 / 红边**。
 *
 * ⚠️ **红字与红边必须用同一个判定**（2026-12-21 修）——
 * 之前模板里写的是 `phoneTouched && hostContactPhoneError`（条件重复在两处），
 * 很容易一边改了另一边没改 ⇒ 「有红边没红字」或反过来。
 */
const showPhoneError = computed(
  () => phoneTouched.value && hostContactPhoneError.value !== null,
);

/** 开始日期（YYYY-MM-DD）。 */
const date = ref("");
/** 开始时刻（HH:mm）。 */
const startClock = ref("19:30");
/** 结束时刻（HH:mm）。 */
const endClock = ref(INITIAL.endClock);

/** 封面图：本地预览路径 + 上传后拿到的对象标识。 */
const coverPreview = ref<string | null>(null);
const coverKey = ref<string | null>(null);
const uploadingCover = ref(false);

/** AI 帮写。 */
const copywriting = ref(false);
const aiGenerated = ref(false);

/**
 * AI 帮写的**预览结果**（标题 + 正文）。
 *
 * ⚠️ **不直接回填** —— 设计稿是「生成 → 预览 → 采用」三步。
 * 直接回填的话，用户还没看过就发现自己的标题被改了，
 * 且「换一换 / 重新润色」就没有落脚点。
 * ⇒ **点「采用此文案」才写回表单**。
 */
const aiPreview = ref<{ title: string; description: string } | null>(null);

/** AI 帮写**失败**的提示（与「还没生成」区分开）。 */
const aiError = ref("");

/**
 * 快捷提示词：**当前这组可用的词**（点「换组词」整组替换）。
 *
 * ⚠️ 与 {@link aiSelectedHints} 分开：**可用** ≠ **选中** ——
 * 点胶囊是「选中/取消选中」（浅紫 = 选中），点 × 是「把这个词删掉」。
 * 两个都留着，界面才能既显示整组、又标出哪些真的会用。
 */
const aiHints = ref<string[]>([]);

/**
 * **被选中**的提示词 —— 只有这些会拼进发给 API 的 description。
 *
 * ⚠️ 默认整组选中（和之前一致：用户不点就是全用）。
 */
const aiSelectedHints = ref<string[]>([]);

/** 提示词组 —— 「换组词」时轮换。 */
const AI_HINT_GROUPS: readonly string[][] = [
  ["新手友好", "休闲放松", "骑行慢速", "拍照好看"],
  ["轻量运动", "户外透气", "新手可跟", "随到随走"],
  ["安静好聊", "小众路线", "无需装备", "说走就走"],
  ["结伴搭子", "顺路同行", "边玩边聊", "各玩各的"],
];

/** 当前用第几组提示词（换组词时 +1 循环）。 */
const aiHintGroupIndex = ref(0);

/**
 * 活动区域是否**被碰过**（提交过一次）—— 只在碰过之后才显示红字。
 * 与 {@link phoneTouched} / {@link feeTouched} 同一套口径：
 * **不拿还没让用户填的字段吓唬人**。
 */
const districtTouched = ref(false);

/** 区划列表（选活动区域用）。 */
const divisions = ref<AdministrativeDivisionDto[]>([]);
const sheetVisible = ref(false);

/** 提交中 / 失败信息。 */
const submitting = ref(false);
const failed = ref(false);
const errorText = ref("");
/** 指出**是哪一项**不合法（对应高亮的字段）。 */
const badField = ref<string | null>(null);

/** 默认日期：下一个周六。 */
function nextSaturday(): Date {
  const now = new Date();
  const delta = (6 - now.getDay() + 7) % 7 || 7;
  const date = new Date(now);
  date.setDate(now.getDate() + delta);
  return date;
}

function ymd(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

const friendlyDate = computed(() => formatFriendlyDate(date.value));

onLoad((options) => {
  date.value = ymd(nextSaturday());
  // ⚠️ 快捷提示词**默认给第一组**，用户可删可换 —— 不是空的
  aiHints.value = [...AI_HINT_GROUPS[0]];
  aiSelectedHints.value = [...AI_HINT_GROUPS[0]];
  void loadDistricts();
  // ⚠️ **「重新发起」入口**（2026-12-27 · 0019）——
  // 从已取消的活动进来 ⇒ 预填它**没变的**那些字段。
  // ⚠️ **只带活动 id**（design D2）：预填的值**由服务端给**，
  // 用户改不了 URL 里的内容。
  const from = options?.from;
  if (typeof from === "string" && from !== "") {
    // ⚠️ **「重新发起」⇒ 时间整组清空**（2026-12-27 改）：
    // 「日期」与「起止时间」**初始为空、不回填原时间** —— 旧时间多半已过，
    // 照抄会撞「不能创建已开始的活动」⇒ 必须**自己重新选**。
    // 显示走 `friendlyDate` / 空占位，picker 的**实际 value** 用它自己的备选值
    // （`pickerDate` 等）⇒ 字段看着是空的、picker 又能开。
    date.value = "";
    startClock.value = "";
    endClock.value = "";
    void prefillFromActivity(from);
  }
});

/**
 * 「重新发起」的来源活动 id（**空** = 不是从「重新发起」进来的）。
 *
 * ⚠️ **只用来显示那句提示**（「将创建一个新的活动」）——
 * **不参与提交**（新活动是新 id）。
 */
const recreateFromId = ref<string | null>(null);

/**
 * 悬浮提示「已预填上次活动信息」是否被用户**手动关掉**（点 ×）。
 *
 * ⚠️ **时间选好之后提示自己会淡出**；这是给「还没选时间、但想来一发时」
 * 的用户一个**主动关掉**的口子（悬浮层不该一直挡视线）。
 */
const noticeClosed = ref(false);

/**
 * ⚠️ **悬浮提示是否显示**：
 * - 只有「重新发起」进来才显示（普通发局页不显示）；
 * - **没手动关掉** 且 **还没选好日期** 时保持显示（**不做 3 秒自动消失**）；
 * - 用户**重新选了开始时间** ⇒ `date` 有了值 ⇒ 自动淡出。
 */
const showRecreateNotice = computed(
  () => recreateFromId.value !== null && !noticeClosed.value && !date.value,
);

/** 日期选择器的**备选值** —— ⚠️ 永不把「空」喂给 H5 的 `<picker mode="date">`
 * （值为空就不渲染面板 ⇒ 打不开），但**显示层照常走 `friendlyDate`**：
 * 没选就是「选择日期」。⇒ 字段**看起来是空的**、picker 又能开。 */
const pickerDate = computed(() => date.value || ymd(nextSaturday()));
/** 同款备选值：开始时刻。 */
const pickerStartClock = computed(() => startClock.value || "19:30");
/** 同款备选值：结束时刻。 */
const pickerEndClock = computed(() => endClock.value || "22:00");

/** 日期选择器的 change —— 用户**主动**选了一次 ⇒ 记下这个日期。
 * （选好日期后，悬浮提示自动淡出、`startTimeInFuture` 校验放行。） */
function onDateChange(value: string) {
  date.value = value;
}

/**
 * 从一个已有活动预填表单（2026-12-27 · 0019）。
 *
 * ## 预填什么（design D3 的白名单）
 *
 * 主题、描述、类目、区域、详细地址、集合特征、人数上限、费用模式与金额。
 *
 * ## ⚠️ 为什么不预填这几样
 *
 * - **活动 id** —— 新活动是新 id（而且原活动**保持已取消**不变）；
 * - **开始时间（日期 + 起止时刻，含由它们推导的时长）** —— **强制重选**：
 *   旧时间多半已经过去了，照抄会直接撞「不能创建已开始的活动」
 *   ⇒ 三个时间字段**初始为空**，用户**必须自己重新选**；
 * - **团长联系方式** —— 读模型里**没有**这个字段（它在创建契约里，库里是密文）
 *   ⇒ **回填不了** ⇒ 团长必须重新填；
 * - **封面图** —— 读模型只给 `coverUrl`（现算的公开地址），**不是**对象存储的 key
 *   ⇒ 回填不了 ⇒ 要么重新上传，要么不带；
 * - **标签 / 场地设施说明 / 装备清单** —— ⚠️ **C 端发局页根本没有这三个输入位**
 *   （见本文件顶部注释 ⑤）⇒ 既不预填、也**不会丢**
 *   （原来就收不到这些信息）。
 *
 * ## ⚠️ 预填**不覆盖用户动过的字段**
 *
 * 取活动是**异步**的 ⇒ 用户可能已经在手写了 ⇒
 * 只在「**该字段还等于初值**」（= 用户没动过）时才填。
 */
async function prefillFromActivity(activityId: string) {
  let activity: ActivityDto;
  try {
    activity = await activityApi.get(activityId);
  } catch {
    // ⚠️ **取不到就放弃预填** —— 发局页照常能用（用户从头填）。
    // 活动被删了、或没网 ⇒ 不该把用户堵在这里。
    return;
  }
  recreateFromId.value = activityId;

  fillIfUntouched(
    () => title.value,
    INITIAL.title,
    (v) => (title.value = v),
    activity.title,
  );
  fillIfUntouched(
    () => description.value,
    INITIAL.description,
    (v) => (description.value = v),
    activity.description ?? "",
  );
  fillIfUntouched(
    () => category.value,
    INITIAL.category,
    (v) => (category.value = v),
    activity.category,
  );
  fillIfUntouched(
    () => districtCode.value,
    INITIAL.districtCode,
    (v) => (districtCode.value = v),
    activity.districtCode,
  );
  fillIfUntouched(
    () => address.value,
    INITIAL.address,
    (v) => (address.value = v),
    activity.address ?? "",
  );
  fillIfUntouched(
    () => meetingFeature.value,
    INITIAL.meetingFeature,
    (v) => (meetingFeature.value = v),
    activity.meetingFeature ?? "",
  );
  fillIfUntouched(
    () => capacity.value,
    INITIAL.capacity,
    (v) => (capacity.value = v),
    activity.capacity,
  );
  fillIfUntouched(
    () => feeMode.value,
    INITIAL.feeMode,
    (v) => (feeMode.value = v),
    activity.feeMode,
  );
  if (activity.feeCents !== null && activity.feeCents !== undefined) {
    fillIfUntouched(
      () => feeInput.value,
      INITIAL.feeInput,
      (v) => (feeInput.value = v),
      String(activity.feeCents / 100),
    );
  }
  // ⚠️ **时间整组不回填** —— 日期与起止时刻（含由它们推导的**时长**）一律不预填，
  // 用户**必须自己重新选**（「强制重选」）。`onLoad` 里已把这些字段清空，
  // `canSubmit` 里的 `startTimeInFuture` 会拦住「没选 / 选了已过去的时间」。
}

/**
 * 只在「该字段**还等于初值**」时填 —— 即「**用户没动过它**」。
 *
 * ⚠️ **为什么不是「是不是空」** —— `capacity` 初值 `4`、`category` 初值 `"sports"`
 * 都不是空 ⇒ 用「空不空」判会**永远不预填**。
 *
 * @param current 读当前值
 * @param initial 该字段的**初值**
 * @param set 写值
 * @param value 要预填的值
 */
function fillIfUntouched<T>(
  current: () => T,
  initial: T,
  set: (value: T) => void,
  value: T,
) {
  if (current() !== initial) return;
  set(value);
}

async function loadDistricts() {
  try {
    divisions.value = await geoApi.listDistricts();
  } catch {
    // ⚠️ **区划拉不到不是致命错误** —— 用户仍然可以只填详细地址提交，
    // 区划是可选的（城市必选那一条由后端从区划推导，不填则取用户常住城市）。
    divisions.value = [];
  }
}

// ---------------------------------------------------------------- 派生值

/** 选中的区划（可能是城市本身，也可能是某个区）。 */
const pickedDivision = computed(() =>
  divisions.value.find((d) => d.code === districtCode.value),
);

/**
 * 城市名（区划里取；没有区划就用用户的常住城市）。
 *
 * ⚠️ **兜底不写死城市名**（0012 之前这里是 `?? "上海"`）：
 * 平台支持多城市后，写死一个城市名 = 杭州用户发局被记到上海。
 * 兜底顺序：所选区划 → 用户常住城市（按 `cityCode` 在区划列表里查名）
 * → 用户资料里的城市名 → **区划列表里的第一座城市**（接口给的，不是前端硬编码）。
 *
 * ⚠️ 最后一档只在「用户没选区、没常住城市」时才会走到，
 * 而 `city` 是后端必填项（`MinLength(1)`）—— 给不出城市名就发不了局，
 * 所以宁可取接口返回的第一座城市，也不留空。
 */
const cityName = computed(() => {
  const division = pickedDivision.value;
  if (division?.cityCode) {
    const city = divisions.value.find((d) => d.code === division.cityCode);
    return city?.name ?? division.name;
  }
  if (division) return division.name;
  const homeCityCode = store.profile?.cityCode;
  if (homeCityCode) {
    const homeCity = divisions.value.find((d) => d.code === homeCityCode);
    if (homeCity) return homeCity.name;
  }
  if (store.profile?.city) return store.profile.city;
  // 区划列表里第一座城市（城市项的 cityCode 为 null）
  return divisions.value.find((d) => !d.cityCode)?.name ?? "";
});

/** 区名（区划里取，没有就留空）。 */
const districtName = computed(() => {
  const division = pickedDivision.value;
  if (!division) return "";
  // 选的就是城市本身 → 没有区名
  if (!division.cityCode) return "";
  return division.name;
});

/** 时长（分钟）—— 结束时刻 - 开始时刻。 */
const durationMinutes = computed(() => {
  const start = toMinutes(startClock.value);
  const end = toMinutes(endClock.value);
  if (start === null || end === null) return 120;
  const diff = end - start;
  // ⚠️ **结束早于开始 → 兜底 120 分钟** —— 那说明用户填错了，
  // 让后端去拒（`durationMinutes` 有 15–1440 的校验）比前端自己编一个好。
  return diff > 0 ? diff : 120;
});

function toMinutes(clock: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

/** 开始时刻（ISO8601）—— 本地时区。
 * ⚠️ 日期或时刻还没合法值时就返回空串（不 `toISOString()` ——
 * `Invalid Date` 会抛 `RangeError`，AI 帮写会在**没选时间**时直接崩一条 toast）。 */
function scheduledAtIso(): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) return "";
  const [year, month, day] = date.value.split("-").map(Number);
  const [hour, minute] = startClock.value.split(":").map(Number);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return "";
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}

/** 人数步进 —— 减号到成局门槛就点不动（模板里同步置灰）。 */
function decreaseCapacity() {
  capacity.value = Math.max(minCapacity, capacity.value - 1);
}

function increaseCapacity() {
  capacity.value = Math.min(maxCapacity, capacity.value + 1);
}

/** 需要填人均金额的模式 —— AA 与固定费用都要填（契约注释：「AA 模式为人均」）。 */
const feeNeedsAmount = computed(() => feeMode.value !== "free");

/**
 * 人均金额的**语法校验结果**（null = 合法，不用填时也合法）。
 *
 * ⚠️ **这块只管「成不成立」，不管「显不显示」**：成立与否决定能不能提交
 * （canSubmit 与 feeCents 都看它）；显示红字是 feeTouched 的门，
 * 见 {@link feeError}。
 *
 * 规则：**必须正数、最多两位小数**：
 * - 「0 元」不是「免费」—— 免费是**另一个模式**（feeMode = free），
 *   在 AA/固定模式下填 0 会让「这个局要不要钱」变得没有答案；
 * - 超过两位小数**不能静默四舍五入**（旧的实现 Math.round(yuan * 100)
 *   会把 1.999 悄悄变成 200 分）—— 用户看到的是 1.999，存进去的是 2.00。
 */
const feeAmountError = computed<string | null>(() => {
  if (!feeNeedsAmount.value) return null;
  const trimmed = feeInput.value.trim();
  if (trimmed === "") return "请填写人均金额";
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return "金额最多两位小数";
  if (Number(trimmed) <= 0) return "金额需大于 0";
  return null;
});

/**
 * 金额**是否被用户碰过**（失焦/点了发布）—— 只在碰过之后才显示红字。
 *
 * ⚠️ **为什么要有这道门**：默认就是 AA 模式，一进页就弹「请填写人均金额」
 * 是拿一个还没让用户填的字段吓唬人。改成**触发了才报**，
 * 但提交那一瞬间（onSubmit）也会把这道门打开，所以不会漏。
 */
const feeTouched = ref(false);

/** 显示给用户看的红字：**碰过且确实不合法**才有，没碰过先不打扰。 */
const feeError = computed<string | null>(() =>
  feeTouched.value ? feeAmountError.value : null,
);

/** 费用金额（分）—— 合法时才有值；不合法时**不提交**（前端拦下）。 */
const feeCents = computed<number | null>(() => {
  if (feeAmountError.value) return null;
  const trimmed = feeInput.value.trim();
  if (trimmed === "") return null;
  return Math.round(Number(trimmed) * 100);
});

/** 能不能提交（前端只拦**明显**不行的，剩下的交给后端判）。 */
const canSubmit = computed(() => {
  if (submitting.value) return false;
  if (!title.value.trim()) return false;
  // ⚠️ **开始时间必填 + 不早于当前**（2026-12-27 改，替代旧 `date` / `dateTouched` 双门槛）：
  // `startTimeInFuture` 同时检查「日期与起止时刻都非空」和「开始时刻晚于此刻」——
  // 「重新发起」时三个时间字段**初始为空** ⇒ 没选好就贴在这里（不能绕过）；
  // 选了**已经过去**的时间也贴在这里（不早于当前）。
  if (!startTimeInFuture(date.value, startClock.value, endClock.value))
    return false;
  if (capacity.value < minCapacity || capacity.value > maxCapacity)
    return false;
  // ⚠️ 选了要收费的模式却没填（或填错）金额 → 不能发出去。
  // **看语法校验（feeAmountError）而不是显示用的 feeError** ——
  // 显示被 feeTouched 挡住是为了不吓人，但提交必须拦真错误。
  if (feeAmountError.value) return false;
  // ⚠️ **未选活动区域** → 不能发出去（0013 起为必填项）。
  // ⚠️ 判的是**区名**而不是区编码：区编码有了但没区名（选到了城市本身）也一样发不出去，
  // 那种情况传出去的 district 会是空串、后端会拒，用户更看不懂。
  if (!districtName.value) return false;
  // ⚠️ **团长联系方式必填**（0013）：没填或格式不对都不能发出去。
  if (!hostContactPhoneValid.value) return false;
  return true;
});

/** 底部发布状态（**按表单实时算**，不写死）。 */
const submitStatusText = computed(() => {
  if (submitting.value) return "提交中…";
  return canSubmit.value ? "准备就绪" : "未完成";
});

// ---------------------------------------------------------------- 交互

function toast(title: string) {
  uni.showToast({ title, icon: "none", mask: false });
}

/** 选封面图 → 要上传地址 → 直传对象存储。 */
async function onPickCover() {
  if (uploadingCover.value) return;
  try {
    const picked = await pickCoverImage();
    uploadingCover.value = true;
    // ⚠️ **顺序不能反**：对象标识（coverKey）是后端签发的，
    // 必须先要地址、拿到 key，再把文件 PUT 上去。
    const ticket = await activityApi.coverUploadUrl({
      fileName: picked.fileName,
      contentType: picked.contentType,
      size: picked.size,
    });
    await uploadCoverToStorage({
      uploadUrl: ticket.uploadUrl,
      path: picked.path,
      contentType: picked.contentType,
    });
    coverPreview.value = picked.path;
    coverKey.value = ticket.coverKey;
  } catch (error: unknown) {
    if (error instanceof CancelledError) return;
    errorText.value = error instanceof Error ? error.message : "封面图上传失败";
    failed.value = true;
  } finally {
    uploadingCover.value = false;
  }
}

/**
 * AI 帮写 —— **生成 / 重新润色 / 换一换**都走这一条链路。
 *
 * ⚠️ **提示词怎么传给后端**（不改契约）：
 * 契约的 `CopywritingRequest` **没有关键词字段**，而 AI 的 prompt 里那个
 * `extra_notes` 从来没进过契约 ⇒ **前端把选中的提示词拼进 `description`**。
 * AI 的 prompt 要求「保留用户已填的关键信息」⇒ 提示词就当作用户的关键信息传过去。
 *
 * ⚠️ **降级时用用户原文**：帮写失败时后端回显的是**我们发过去的那个 description**
 * （含提示词）⇒ 那一版**不能写进用户的文案**，也不能当预览展示。
 * ⇒ 降级只弹提示，**用户的输入一个字不动**。
 */
async function onCopywriting() {
  if (copywriting.value) return;
  copywriting.value = true;
  aiError.value = "";
  try {
    // ⚠️ 只有**选中**的提示词才拼进去（取消选中的不参与）
    const hints = aiSelectedHints.value.filter(Boolean);
    const userDraft = description.value;
    const seedDescription = [userDraft.trim(), hints.join("、")]
      .filter(Boolean)
      .join(" ");
    const result = await activityApi.copywriting({
      // ⚠️ 契约要求 title 非空 —— 用户还没写标题时，用所选类目名当种子
      title: title.value.trim() || categorySeedTitle(),
      description: seedDescription,
      category: category.value as never,
      city: cityName.value,
      scheduledAt: scheduledAtIso(),
      capacity: capacity.value,
      feeMode: feeMode.value,
      ...(feeCents.value === null ? {} : { feeCents: feeCents.value }),
    });
    // ⚠️ **降级 = 后端回显的是我们发过去的输入**，不是模型写的 ⇒ 不能当预览展示
    if (result.engine === "fallback" || result.degraded) {
      aiPreview.value = null;
      aiError.value = "文案生成失败，已保留你填写的内容";
      toast("文案生成失败，已保留你填写的内容");
      return;
    }
    aiPreview.value = {
      title: result.title,
      description: result.description,
    };
    aiGenerated.value = true;
  } catch (error: unknown) {
    aiPreview.value = null;
    aiError.value =
      error instanceof Error && error.message
        ? error.message
        : "文案生成失败，请稍后重试";
    toast(aiError.value);
  } finally {
    copywriting.value = false;
  }
}

/**
 * 采用预览的文案 → 写回**正文**。
 *
 * ⚠️ **标题不覆盖用户已填的内容**（2026-12-22 修）：
 * 原实现这里同时写 `title` 与 `description` ⇒ 用户填的标题被**静默改掉**
 * （而按钮字面上只说「采用此文案」）。
 * 现在：**标题为空**才回填 AI 标题；**已有标题一律保留**，
 * 要换成 AI 标题得**明确点「采用标题」**（{@link onAdoptAiTitle}）。
 * 判定逻辑在 `create-view.ts` 的 `adoptAiCopywriting`（纯函数，可单测）。
 */
function onAdoptAi() {
  if (!aiPreview.value) return;
  const adopted = adoptAiCopywriting(
    { title: title.value, description: description.value },
    aiPreview.value,
  );
  title.value = adopted.title;
  description.value = adopted.description;
  toast(
    adopted.titleAdopted ? "已采用这段文案" : "已采用文案，标题保留你的原文",
  );
}

/**
 * **明确**采用 AI 的标题 —— 唯一会替换用户已填标题的入口。
 *
 * ⚠️ 这是**用户主动点的**（预览区里 AI 标题旁边），
 * 所以替换是明示的、可预期的。
 */
function onAdoptAiTitle() {
  if (!aiPreview.value) return;
  title.value = aiPreview.value.title;
  toast("已采用 AI 标题");
}

/** 换一组提示词（**只换词，不自动生成** —— 用户点了「生成」才调接口）。 */
function onShuffleHints() {
  aiHintGroupIndex.value = (aiHintGroupIndex.value + 1) % AI_HINT_GROUPS.length;
  // ⚠️ **整组替换**：新的词全选上（用户再自己取消）
  aiHints.value = [...AI_HINT_GROUPS[aiHintGroupIndex.value]];
  aiSelectedHints.value = [...AI_HINT_GROUPS[aiHintGroupIndex.value]];
}

/**
 * 「换一换」= **换一组提示词并重新生成**。
 *
 * ⚠️ 与顶部的「换组词」区别：那个只换词（用户自己决定什么时候生成），
 * 这个换完词**直接重跑一次**（用户在预览区，意图就是「来点别的」）。
 */
async function onShuffleAndRegenerate() {
  onShuffleHints();
  await onCopywriting();
}

/** 点胶囊：选中 / 取消选中（取消选中的不参与生成）。 */
function onToggleHint(hint: string) {
  aiSelectedHints.value = aiSelectedHints.value.includes(hint)
    ? aiSelectedHints.value.filter((h) => h !== hint)
    : [...aiSelectedHints.value, hint];
}

/**
 * 打开区域选择器 = 用户已经「碰过」这个字段 ⇒ 打开红字门。
 *
 * ⚠️ 为什么需要它：区域未选时**发布按钮是禁用的**，用户根本点不动 ⇒
 * 光靠「提交时提示」永远等不到那次提交。打开选择器又没选 =
 * 等价于「填了别的字段、失焦到这儿」，该说一声。
 */
function onOpenDistrictPicker() {
  districtTouched.value = true;
  sheetVisible.value = true;
}

/** 删掉一个提示词胶囊（点 ×）。 */
function onRemoveHint(hint: string) {
  aiHints.value = aiHints.value.filter((h) => h !== hint);
  aiSelectedHints.value = aiSelectedHints.value.filter((h) => h !== hint);
}

/** 当前类目的发局页文案（**当 AI 帮写的标题种子**）。 */
function categorySeedTitle(): string {
  const hit = CREATE_CATEGORY_OPTIONS.find((o) => o.value === category.value);
  return hit?.label ?? "活动";
}

/**
 * 当前**缺了哪些必填项**的话术 —— 一次说清，而不是笼统地说「请补全」。
 *
 * ⚠️ 顺序与表单从上到下一致（活动主题 → 活动区域 → 联系方式 → 时间 → 人数 → 费用）。
 */
function missingRequiredText(): string {
  const missing: string[] = [];
  if (!title.value.trim()) missing.push("活动主题");
  if (!districtName.value) missing.push("活动区域");
  if (!hostContactPhone.value.trim()) missing.push("团长联系方式");
  if (!date.value || !startClock.value || !endClock.value) {
    missing.push("活动时间");
  }
  if (capacity.value < minCapacity || capacity.value > maxCapacity) {
    missing.push("人数上限");
  }
  if (feeAmountError.value) missing.push("费用金额");
  return missing.length > 0
    ? `请补全${missing.join("、")}`
    : "请先补全活动主题、时间、人数与费用";
}

/** 提交发布。 */
async function onSubmit() {
  // ⚠️ 点了发布 = 用户已经「碰过」这些字段 → 打开红字门，
  // 这样「点了没反应」而不是「红字为什么没提示」。
  feeTouched.value = true;
  phoneTouched.value = true;
  districtTouched.value = true;
  if (!canSubmit.value) {
    failed.value = true;
    errorText.value = missingRequiredText();
    return;
  }
  submitting.value = true;
  failed.value = false;
  errorText.value = "";
  badField.value = null;

  try {
    const created = await activityApi.create({
      title: title.value.trim(),
      category: category.value as never,
      city: cityName.value,
      // ⚠️ **活动区域必填**（0013）—— `canSubmit` 已经拦过「没选区」，
      // 这里直接传（不再用条件展开）。
      district: districtName.value,
      ...(address.value.trim() ? { address: address.value.trim() } : {}),
      ...(meetingFeature.value.trim()
        ? { meetingFeature: meetingFeature.value.trim() }
        : {}),
      // ⚠️ **团长联系方式必填**（0013）—— 同上。
      hostContactPhone: hostContactPhone.value.trim(),
      // ⚠️ **坐标不传** —— 本期地理粒度只到行政区划（PRD §4.1），
      // 而**没有任何查询读这两个坐标** → 传了也是装饰。
      scheduledAt: scheduledAtIso(),
      durationMinutes: durationMinutes.value,
      capacity: capacity.value,
      feeMode: feeMode.value,
      ...(feeCents.value === null ? {} : { feeCents: feeCents.value }),
      ...(description.value.trim()
        ? { description: description.value.trim() }
        : {}),
      ...(coverKey.value ? { coverKey: coverKey.value } : {}),
    });
    toast("发布成功");
    // ⚠️ 用 `redirectTo` —— 发局页不该留在页面栈里（返回键会回到空表单）
    uni.redirectTo({
      url: `/pages/activity-detail/index?id=${created.id}`,
    });
  } catch (error: unknown) {
    if (isUnauthorized(error)) {
      store.clear();
      toast("登录已过期，请重新登录");
      setTimeout(() => uni.redirectTo({ url: "/pages/auth/index" }), 800);
      return;
    }
    failed.value = true;
    if (error instanceof ApiError) {
      errorText.value = publishErrorMessage(error.code);
      // ⚠️ **指明是哪一项** —— 不笼统地说「内容不合法」，
      // 用户不知道该改哪一栏。
      const field = publishFieldErrorText(
        (error.details as { field?: unknown } | undefined)?.field,
      );
      badField.value = field ?? null;
      if (field) {
        errorText.value = `${field}包含不合规信息，请修改后再发布`;
      }
    } else {
      errorText.value =
        error instanceof Error && error.message
          ? error.message
          : "发布失败，请稍后重试";
    }
  } finally {
    submitting.value = false;
  }
}

function onBack() {
  uni.navigateBack({
    fail: () => uni.redirectTo({ url: "/pages/plaza/index" }),
  });
}
</script>

<template>
  <view class="page">
    <!-- 顶栏（固定） -->
    <view class="topbar">
      <view class="topbar__side" @click="onBack">
        <image
          class="ic topbar__back"
          :src="iconUrl('arrowBack')"
          mode="aspectFit"
        />
      </view>
      <text class="topbar__title">发起活动</text>
      <view class="topbar__side" />
    </view>

    <view class="content">
      <!-- 头部横幅 -->
      <view class="hero">
        <view class="hero__badge">
          <image
            class="ic hero__badge-icon"
            :src="iconUrl('verifiedUser')"
            mode="aspectFit"
          />
          <!--
            ⚠️ **文案要有真实机制支撑**：
            「绿网守护 · 履约互助」是**没有字段支撑的营销话术**
            （平台只做信息撮合，不提供线下履约保障）——
            与之前「安全保真」「严格实名」是同一类问题。
            ⇒ 这一块真实提供的是**发布前内容合规检测**
            （文本合规检测 + 封面图合规检测，与官方活动走同一条）。
          -->
          <text class="hero__badge-text">发布前内容合规检测</text>
        </view>
        <text class="hero__title">发起新活动 · 召集同城搭子</text>
        <!--
          ⚠️ 「真实搭子」「零距离」也是**没有机制支撑的说法**
          （平台不核验身份、也没有距离能力）⇒ 换成中性表述。
        -->
        <text class="hero__sub">同城搭子面对面组队，一起感受城市烟火气</text>
      </view>

      <!--
        ⚠️ **「重新发起」的悬浮提示**（2026-12-27 改）——
        用户是从「我发起的」里一个**已取消**的活动点进来的，
        必须**说清楚**这里提交的是**一个新活动**（不是「恢复原来那个」）。
        ⚠️ **`position: fixed` 不占文档流** ⇒ 提示出现/消失都**不改变页面布局**
        （不抖、不留空槽）。「重新发起」进来就显示；用户**重新选好开始时间**
        或点 **×** 后**淡出**；**不做 3 秒自动消失**（时间还没选前保持可见）。
        普通发局页 `recreateFromId` 为空 ⇒ 不显示。
      -->
      <transition name="cb-fade">
        <view v-if="showRecreateNotice" class="cb-float-notice">
          <image
            class="cb-notice__icon"
            :src="iconUrl('info')"
            mode="aspectFit"
          />
          <text class="cb-notice__text">
            已为你预填上一个活动的信息，请重新选择开始时间；提交后会创建一个新的活动（原活动仍为已取消）。
          </text>
          <view class="cb-notice__close" @click="noticeClosed = true">
            <text class="cb-notice__close-x">×</text>
          </view>
        </view>
      </transition>

      <!-- 封面图 -->
      <view class="card cb-glass">
        <view class="card__label">主题封面</view>
        <view class="cover" @click="onPickCover">
          <image
            v-if="coverPreview"
            class="cover__image"
            :src="coverPreview"
            mode="aspectFill"
          />
          <view v-else class="cover__empty">
            <image
              class="ic cover__icon"
              :src="iconUrl('photoCamera')"
              mode="aspectFit"
            />
            <text class="cover__hint">{{
              uploadingCover
                ? "上传中…"
                : coverKey
                  ? "更换主题封面"
                  : "上传主题封面"
            }}</text>
          </view>
        </view>
        <view class="cover__note">
          <image
            class="ic cover__note-icon"
            :src="iconUrl('info')"
            mode="aspectFit"
          />
          <!--
            ⚠️ **不说「已通过检测」** —— 合规检测发生在**发局时**，
            选完图还没检测过 → 说「已通过」是骗用户。
            ⚠️ **用中性提示、不是红色错误样式** —— 图标用 `info`
            （原来的 `shield.svg` 的 stroke 是红的 `#ba1a1a` ⇒ 读成报错）。
          -->
          <text class="cover__note-text">封面图将在发布时进行内容安全检测</text>
        </view>
      </view>

      <!-- 活动主题 -->
      <view class="card cb-glass">
        <view class="card__label">
          活动主题
          <text class="card__count">{{ titleLength }}/{{ TITLE_MAX }}</text>
        </view>
        <input
          class="input"
          placeholder="例如：周六羽毛球局"
          :maxlength="TITLE_MAX"
          v-model="title"
        />
      </view>

      <!-- 活动分类 -->
      <view class="card cb-glass">
        <view class="card__label">活动分类</view>
        <view class="chips">
          <view
            v-for="option in CREATE_CATEGORY_OPTIONS"
            :key="option.value"
            class="cb-chip"
            :class="{ 'cb-chip--active': category === option.value }"
            @click="category = option.value"
          >
            <text>{{ option.label }}</text>
          </view>
        </view>
      </view>

      <!-- 活动时间（设计稿 C04：日期 / 起止时间 两列卡） -->
      <view class="card cb-glass">
        <view class="card__label">活动时间</view>
        <view class="dt">
          <!--
            ⚠️ **图标与文字必须在同一行**（设计稿 C04：日历图标在左，日期在右）。
            uni-app 的 `<picker>` H5 端会把内容塞进一个**没有类名的 div**，
            所以写在 picker 上的 `display:flex` 落不到内容上 ⇒ 图标与文字会**竖排**。
            ⇒ flex 放在**我们自己写的 `.dt__row`** 上，两格结构一致。
          -->
          <picker
            class="dt__cell"
            mode="date"
            :value="pickerDate"
            @change="onDateChange($event.detail.value)"
          >
            <view class="dt__row">
              <image
                class="ic dt__icon"
                :src="iconUrl('calendarMonth')"
                mode="aspectFit"
              />
              <view class="dt__texts">
                <text class="dt__label">日期</text>
                <!-- ⚠️ **显示走 `friendlyDate`**：没选就是占位「选择日期」
                     （字段**看起来是空的**），picker 的 value 用备选值所以能开。 -->
                <text class="dt__value" :class="{ dt__placeholder: !date }">{{
                  friendlyDate
                }}</text>
              </view>
            </view>
          </picker>
          <view class="dt__cell">
            <view class="dt__row">
              <image
                class="ic dt__icon"
                :src="iconUrl('schedule')"
                mode="aspectFit"
              />
              <view class="dt__texts">
                <text class="dt__label">起止时间</text>
                <view class="dt__value">
                  <picker
                    mode="time"
                    :value="pickerStartClock"
                    @change="startClock = $event.detail.value"
                  >
                    <text :class="{ dt__placeholder: !startClock }">{{
                      startClock || "开始"
                    }}</text>
                  </picker>
                  <text class="dt__sep">-</text>
                  <picker
                    mode="time"
                    :value="pickerEndClock"
                    @change="endClock = $event.detail.value"
                  >
                    <text :class="{ dt__placeholder: !endClock }">{{
                      endClock || "结束"
                    }}</text>
                  </picker>
                </view>
              </view>
            </view>
          </view>
        </view>
      </view>

      <!-- 地点 -->
      <view class="card cb-glass">
        <view class="card__label">
          集合地点
          <text class="card__required">必填</text>
        </view>
        <!--
          ⚠️ **不申请定位权限** —— 设计稿那个「重新定位」要位置授权
          （小程序还要隐私声明），而本期地理粒度只到行政区划。
        -->
        <DistrictPicker
          v-model="districtCode"
          :divisions="divisions"
          :disabled="divisions.length === 0"
          label="活动区域"
          placeholder="选择城市和区域"
          @open="onOpenDistrictPicker"
        />
        <text v-if="districtTouched && !districtCode" class="field-error">
          活动区域为必填项 —— 请选到区一级
        </text>
        <text v-else class="field-hint">
          请选到区一级（城市由所选区域确定）；平台按「同城」匹配，不提供公里级距离。
        </text>
        <input
          class="input"
          placeholder="详细地址（例：奥体中心 3 号场）"
          maxlength="200"
          v-model="address"
        />
      </view>

      <!-- 集合特征 -->
      <view class="card cb-glass">
        <view class="card__label">
          集合特征
          <text class="card__label-hint">选填</text>
        </view>
        <input
          class="input"
          placeholder="例：穿蓝色冲锋衣，3 号场门口"
          maxlength="200"
          v-model="meetingFeature"
        />
      </view>

      <!-- 团长联系方式 -->
      <view class="card cb-glass">
        <view class="card__label">
          团长联系方式
          <text class="card__required">必填</text>
        </view>
        <input
          class="input"
          :class="{ 'input--error': showPhoneError }"
          type="number"
          placeholder="报名成功后会展示给该活动的报名者"
          maxlength="11"
          v-model="hostContactPhone"
          @blur="phoneTouched = true"
        />
        <!--
          ⚠️ **固定高度的提示槽位**（2026-12-21 修）：
          说明与错误**同一时刻只显示一个**，且槽位高度固定 ⇒
          错误出现 / 消失时**输入框与下方内容不位移**。

          原来的写法：说明文案是**两行**、错误文案是**一行**，
          两者用 `v-if / v-else` 互换 ⇒ 每次失焦都在「顶动」一下（布局抖动）。
        -->
        <view class="field-slot">
          <text v-if="showPhoneError" class="field-error">
            {{ hostContactPhoneError }}
          </text>
          <text v-else class="field-hint">
            仅报名者可见 · 平台无站内聊天，请填可联系号码
          </text>
        </view>
      </view>

      <!-- 人数上限 —— 下限是**平台成局门槛**，到门槛就把减号置灰禁用 -->
      <view class="card cb-glass">
        <view class="card__label">
          人数上限
          <text class="card__label-hint">满 {{ minCapacity }} 人即成局</text>
        </view>
        <view class="stepper">
          <view
            class="stepper__btn"
            :class="{ 'stepper__btn--disabled': capacity <= minCapacity }"
            @click="decreaseCapacity"
          >
            <text class="stepper__sign">-</text>
          </view>
          <text class="stepper__value">{{ capacity }} 人</text>
          <view
            class="stepper__btn"
            :class="{ 'stepper__btn--disabled': capacity >= maxCapacity }"
            @click="increaseCapacity"
          >
            <text class="stepper__sign">+</text>
          </view>
        </view>
      </view>

      <!-- 费用模式 -->
      <view class="card cb-glass">
        <view class="card__label">费用模式</view>
        <view class="chips">
          <view
            class="cb-chip"
            :class="{ 'cb-chip--active': feeMode === 'aa' }"
            @click="feeMode = 'aa'"
          >
            <text>线下 AA 分摊</text>
          </view>
          <view
            class="cb-chip"
            :class="{ 'cb-chip--active': feeMode === 'free' }"
            @click="feeMode = 'free'"
          >
            <text>免费无需费用</text>
          </view>
          <view
            class="cb-chip"
            :class="{ 'cb-chip--active': feeMode === 'fixed' }"
            @click="feeMode = 'fixed'"
          >
            <text>固定费用</text>
          </view>
        </view>
        <view v-if="feeNeedsAmount" class="fee">
          <text class="fee__label">人均费用（元）</text>
          <input
            class="input input--fee"
            type="digit"
            placeholder="0.00"
            v-model="feeInput"
            @blur="feeTouched = true"
          />
        </view>
        <text v-if="feeError" class="field-error">{{ feeError }}</text>
      </view>

      <!--
        ⚠️ **AI 帮写 + 活动文案 = 同一个容器**（设计稿 C04）：
        标题行 → 轻量提示词面板 → 生成按钮 →（生成后）预览框 → 活动文案。
        之前拆成上下两张卡（紫底 AI 卡 + 白底文案卡）⇒ 视觉割裂。

        ⚠️ **生成结果先落在预览区，不直接改用户的文案** ——
        用户点「采用此文案」才写回标题与正文。
        ⚠️ **默认态不预填任何生成文案** —— 没点生成就没有文案。
      -->
      <view class="ai">
        <view class="ai__head">
          <view class="ai__title-row">
            <!-- ⚠️ 图标放进**渐变圆角方块**里（设计稿），
                   不是把裸图标摆在标题旁边 -->
            <view class="ai__icon-wrap">
              <!--
                ⚠️ **白色**闪光（autoAwesomeWhite）：图标落在紫渐变方块上，
                深绿那版（autoAwesome）在这个底上是脏的。
                ⚠️ 与**主按钮的图标是同一个**（同字形、同尺寸）——
                两处「最前面的图标」必须一致。
              -->
              <image
                class="ai__icon"
                :src="iconUrl('autoAwesomeWhite')"
                mode="aspectFit"
              />
            </view>
            <text class="ai__title">✨ AI 帮写 · 灵感润色</text>
          </view>
          <view class="ai__badge">
            <text class="ai__badge-text">算法秒级提效</text>
          </view>
        </view>

        <!-- 提示词面板（设计稿：面板里带「轻量提示词」标签与「换组词」） -->
        <view class="ai__hints-panel">
          <view class="ai__hints-head">
            <text class="ai__hints-label">轻量提示词</text>
            <view class="ai__shuffle cb-press" @click="onShuffleHints">
              <image
                class="ai__shuffle-icon"
                :src="iconUrl('refreshPrimary')"
                mode="aspectFit"
              />
              <text class="ai__shuffle-text">换组词</text>
            </view>
          </view>
          <view class="ai__hints">
            <!--
              ⚠️ **胶囊组**：点胶囊 = 选中/取消选中（浅紫 = 选中），
              点 × = 把这个词删掉。
              ⚠️ @click.stop —— 不 stop 的话，点 × 会**连带把胶囊选中**。
            -->
            <view
              v-for="hint in aiHints"
              :key="hint"
              class="ai__hint"
              :class="{ 'ai__hint--on': aiSelectedHints.includes(hint) }"
              @click="onToggleHint(hint)"
            >
              <!-- ⚠️ **title 带全文**：胶囊里的文字可截断，
                   截断后靠 title 还能看到完整提示词 -->
              <text class="ai__hint-text" :title="hint">{{ hint }}</text>
              <text class="ai__hint-close" @click.stop="onRemoveHint(hint)">
                ×
              </text>
            </view>
            <text v-if="aiHints.length === 0" class="ai__hint-empty">
              提示词用完了，直接自己写也行
            </text>
          </view>
        </view>

        <button
          class="ai__gen cb-gradient cb-press"
          :disabled="copywriting"
          @click="onCopywriting"
        >
          <image
            class="ai__gen-icon"
            :src="iconUrl('autoAwesomeWhite')"
            mode="aspectFit"
          />
          <text class="ai__gen-text">{{
            copywriting ? "生成中…" : "✨ AI 一键生成引人入胜的活动文案"
          }}</text>
        </button>

        <view v-if="aiPreview" class="ai__preview">
          <view class="ai__preview-head">
            <view class="ai__preview-label-row">
              <image
                class="ai__preview-icon"
                :src="iconUrl('stars')"
                mode="aspectFit"
              />
              <text class="ai__preview-label">已生成文案预览</text>
            </view>
            <text class="ai__preview-tag">标题仅为建议</text>
          </view>
          <!--
            ⚠️ **AI 标题是「建议」** —— 它**不会自动生效**（2026-12-22 修）。
            用户填了标题就**保留用户的**；要换成 AI 的，得**明确点「采用标题」**。
          -->
          <view class="ai__preview-title-row">
            <text class="ai__preview-title">{{ aiPreview.title }}</text>
            <view
              class="ai__action ai__action--compact cb-press"
              @click="onAdoptAiTitle"
            >
              <text class="ai__action-text">采用标题</text>
            </view>
          </view>
          <text class="ai__preview-desc">{{ aiPreview.description }}</text>
          <!-- ⚠️ 设计稿：左边两个次要动作，**右边一个主动作** -->
          <view class="ai__actions">
            <view class="ai__actions-left">
              <view class="ai__action cb-press" @click="onShuffleAndRegenerate">
                <image
                  class="ai__action-icon"
                  :src="iconUrl('refreshPrimary')"
                  mode="aspectFit"
                />
                <text class="ai__action-text">换一换</text>
              </view>
              <view class="ai__action cb-press" @click="onCopywriting">
                <image
                  class="ai__action-icon"
                  :src="iconUrl('magicButton')"
                  mode="aspectFit"
                />
                <text class="ai__action-text">重新润色</text>
              </view>
            </view>
            <view
              class="ai__action ai__action--primary cb-press"
              @click="onAdoptAi"
            >
              <!-- ⚠️ 对勾是**白色**的（落在紫底按钮上） -->
              <image
                class="ai__action-icon"
                :src="iconUrl('check')"
                mode="aspectFit"
              />
              <text class="ai__action-text">采用此文案</text>
            </view>
          </view>
        </view>

        <text v-if="aiError" class="field-error">{{ aiError }}</text>

        <!--
          活动文案（手写）—— **同一个容器里的白底分区**，
          不再是下面那张独立的玻璃卡（否则上下两张卡视觉割裂）。
        -->
        <view class="ai__desc">
          <text class="ai__desc-label">活动文案</text>
          <textarea
            class="ai__textarea"
            placeholder="说说这个局为什么值得来"
            maxlength="2000"
            v-model="description"
          />
        </view>
      </view>

      <!-- 合规告知 -->
      <view class="notice">
        <!--
          ⚠️ 图标用**设计稿的 shield-check**（`verified_user` 字形，带对勾）
          的中性色版 —— 原来的 `shield.svg` 的 stroke 是红的 `#ba1a1a`
          ⇒ 一个「说明」被画成了「红色错误圈」。
        -->
        <image
          class="ic notice__icon"
          :src="iconUrl('verifiedUserMuted')"
          mode="aspectFit"
        />
        <view class="notice__body">
          <text class="notice__title">发布须知与合规告知</text>
          <text class="notice__text">
            本平台支持工具预约，禁止发布敏感或商业营销引流内容；发布内容将实时经过官方内容安全拦截。
          </text>
        </view>
      </view>

      <!-- 失败提示：**说清楚是哪一项** -->
      <view v-if="failed && errorText" class="error">
        <text class="error__text">{{ errorText }}</text>
      </view>
    </view>

    <!--
      底部固定发布栏（设计稿 C04）。
      ⚠️ **发布按钮从内容流移到这里** —— 只保留**一个** CTA
      （e2e 用 `uni-button.cta` 的 `.first()` 点它，页面上有两个会点错）。
      ⚠️ 发布状态**按 `canSubmit` 实时算**，不写死。
    -->
    <view class="submitbar">
      <view class="submitbar__status">
        <text class="submitbar__label">发布状态</text>
        <view class="submitbar__value">
          <view
            class="submitbar__dot"
            :class="{
              'submitbar__dot--ready': canSubmit && !submitting,
              'submitbar__dot--busy': submitting,
            }"
          />
          <text class="submitbar__value-text">{{ submitStatusText }}</text>
        </view>
      </view>
      <button
        class="cta cb-gradient cb-press submitbar__cta"
        :disabled="!canSubmit"
        @click="onSubmit"
      >
        <image
          class="ic cta__icon"
          :src="iconUrl('rocketLaunch')"
          mode="aspectFit"
        />
        <text class="cta__text">{{
          submitting ? "发布中…" : "发布活动（审核通过即刻上线）"
        }}</text>
      </button>
    </view>

    <!-- 区划弹层必须挂在**页面根级**（玻璃卡片的 backdrop-filter 会困住 fixed 遮罩） -->
    <DistrictSheet
      v-model="districtCode"
      v-model:visible="sheetVisible"
      :divisions="divisions"
      title="选择城市和区域"
    />
  </view>
</template>

<style scoped lang="scss">
.page {
  min-height: 100vh;
  background: var(--cb-surface);
  /* ⚠️ 底部留白要**够放固定发布栏** ——
     否则最后一个字段（活动文案 / 错误提示）会被压在栏底下看不见。
     固定栏高约 96rpx + 内边距 + 安全区 ⇒ 留 200rpx 足够。 */
  padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 200rpx);
}

/* ---------- 顶栏 ---------- */
.topbar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 112rpx;
  padding-top: env(safe-area-inset-top, 0px);
  /* ⚠️ 原来写的是 `var(--cb-space-margin)` —— **那个变量全仓从未定义**
     （token 表只有 `--cb-space-xs…xl`）。未定义且无 fallback 的 `var()`
     会让**整条 `padding` 简写失效**（四个方向一起没），于是顶栏左右也贴边了。
     ⇒ 换成**真实存在**的 `--cb-space-lg`（16px，与设计稿的 `px-margin` 对齐）。 */
  padding-left: var(--cb-space-lg);
  padding-right: var(--cb-space-lg);
  background: rgba(250, 248, 255, 0.88);
  backdrop-filter: blur(40rpx);
  -webkit-backdrop-filter: blur(40rpx);
  box-shadow: 0 2rpx 16rpx rgba(15, 23, 42, 0.04);
}

.topbar__title {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.topbar__side {
  width: 80rpx;
  display: flex;
  align-items: center;
}

.topbar__back {
  width: 36rpx;
  height: 36rpx;
}

.content {
  /* ⚠️ 原来写的是 `var(--cb-space-margin)` —— **那个变量全仓从未定义**
     ⇒ 整条 `padding` 简写失效 ⇒ `padding-top` 也归 0，
     于是内容**顶到固定顶栏底下**（页面大标题压在「发起活动」上）。
     ⇒ 换真实 token；`padding-top` 保持「安全区 + 顶栏高度 + 余量」。 */
  padding: calc(env(safe-area-inset-top, 0px) + 132rpx) var(--cb-space-lg) 0;
  display: flex;
  flex-direction: column;
  gap: var(--cb-space-md);
  min-width: 0;
}

/* ---------- 头部横幅 ---------- */
.hero {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  padding: 8rpx 4rpx 0;
}

.hero__badge {
  display: inline-flex;
  align-self: flex-start;
  align-items: center;
  gap: 6rpx;
  padding: 4rpx 16rpx;
  border-radius: var(--cb-radius-full);
  background: var(--cb-surface-container-high);
}

.hero__badge-icon {
  width: 26rpx;
  height: 26rpx;
}

.hero__badge-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

.hero__title {
  font-size: var(--cb-font-headline-lg);
  line-height: var(--cb-lh-headline-lg);
  font-weight: 700;
  color: var(--cb-on-surface);
}

.hero__sub {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

/* ---------- 卡片 ---------- */
.card {
  border-radius: var(--cb-radius-lg);
  padding: 24rpx;
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  /* ⚠️ **宽度不许撑破**：卡片是 `.content`（flex 列）的子项，
     没有 `min-width: 0` 时它会被内容（长标题、长地址）顶宽，
     把整页撑出横向滚动条。 */
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
}

/* ⚠️ **「重新发起」的悬浮提示**（2026-12-27 改）——
   `position: fixed` 不占文档流 ⇒ 提示出现/消失都**不改变页面布局**（不抖、不留空槽）。
   悬浮在顶栏下方安全区里，左右各留 16rpx；z-index 高于内容、低于固定顶栏(50)。 */
.cb-float-notice {
  position: fixed;
  top: calc(env(safe-area-inset-top, 0px) + 132rpx);
  left: var(--cb-space-lg);
  right: var(--cb-space-lg);
  z-index: 45;
  display: flex;
  align-items: flex-start;
  gap: 12rpx;
  padding: 20rpx 16rpx;
  border-radius: var(--cb-radius-md);
  border-left: 6rpx solid var(--cb-primary);
  background: var(--cb-surface-container-lowest);
  box-shadow: 0 8rpx 24rpx rgba(15, 23, 42, 0.16);
  /* 不抢点击焦点 · 悬浮层若挡在输入框上方，点 × / 滚走都能让开 */
  max-width: 100%;
  box-sizing: border-box;
}

.cb-notice__icon {
  width: 32rpx;
  height: 32rpx;
  flex-shrink: 0;
  margin-top: 2rpx;
}

.cb-notice__text {
  flex: 1;
  min-width: 0;
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
  word-break: break-word;
}

/* 关闭（×）按钮 —— 用户没选时间时也可以主动关掉悬浮层 */
.cb-notice__close {
  flex-shrink: 0;
  width: 40rpx;
  height: 40rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--cb-radius-full);
  background: var(--cb-surface-container);
}

.cb-notice__close-x {
  font-size: var(--cb-font-body-lg);
  line-height: 1;
  color: var(--cb-outline);
}

/* 淡入/淡出 */
.cb-fade-enter-active,
.cb-fade-leave-active {
  transition:
    opacity 0.25s ease,
    transform 0.25s ease;
}

.cb-fade-enter-from,
.cb-fade-leave-to {
  opacity: 0;
  transform: translateY(-8rpx);
}

/* 时间字段没选时的占位样式（弱化，区分「占位」与「已选」） */
.dt__placeholder {
  color: var(--cb-outline);
}

.card__label {
  display: flex;
  align-items: baseline;
  gap: 10rpx;
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface-variant);
}

/**
 * 必填标记（0013）—— 放在字段标签旁边。
 *
 * ⚠️ 用「必填」两个字而不是一个红星号：
 * 星号在小字号下容易读成「装饰」，且**没人教过它是什么意思**。
 */
.card__required {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-error);
}

.card__label-hint {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 400;
  color: var(--cb-outline);
}

/* 标题字数计数（右上角） */
.card__count {
  margin-left: auto;
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-outline);
}

/* ---------- 封面图 ---------- */
.cover {
  position: relative;
  width: 100%;
  height: 340rpx;
  border-radius: var(--cb-radius-md);
  overflow: hidden;
  background: var(--cb-surface-container-low);
  display: flex;
  align-items: center;
  justify-content: center;
}

.cover__image {
  width: 100%;
  height: 100%;
}

.cover__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10rpx;
}

.cover__icon {
  width: 44rpx;
  height: 44rpx;
}

.cover__hint {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
}

.cover__note {
  display: flex;
  align-items: center;
  gap: 8rpx;
  /* ⚠️ **弱化成中性提示** —— 原来只是一行普通文字，
     现在做成设计稿那种「胶囊」：底是容器色、字是弱化色，
     读起来是「说明」而不是「报错」。 */
  padding: 6rpx 14rpx;
  border-radius: var(--cb-radius-full);
  background: var(--cb-surface-container);
  align-self: flex-start;
}

.cover__note-icon {
  width: 26rpx;
  height: 26rpx;
  flex-shrink: 0;
}

.cover__note-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

/* ---------- 输入 ---------- */
.input {
  width: 100%;
  min-width: 0;
  /* ⚠️ **必须显式 border-box**（2026-12-19 实测）：
     uni-app 的 `<input>` / `<textarea>` 是**内置组件**，它们的
     `box-sizing` 实测是 **content-box**（全局 `html/body` 的 border-box
     管不到组件内部的 `<img>` / 包装盒）⇒ `width: 100%` **再加左右 padding**
     ⇒ 总宽比卡片内容区多 20rpx，右侧被**裁掉**（375px 下实测 right=385 > 375）。 */
  box-sizing: border-box;
  min-height: 76rpx;
  padding: 0 20rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
  border: 1rpx solid var(--cb-outline-variant);
  font-size: var(--cb-font-body-md);
  line-height: var(--cb-lh-body-md);
  color: var(--cb-on-surface);
}

/* 字段下方的说明 / 错误 */
.field-hint {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
  word-break: break-word;
}

/**
 * 提示槽位 —— **高度固定**，说明与错误在同一时刻只显示一个（2026-12-21 修）。
 *
 * ⚠️ **为什么要有槽位**：说明文案与错误文案用 `v-if / v-else` 互换时，
 * 两者**行数不同**就会把下方内容顶动（布局抖动）。
 * ⇒ 槽位给一个固定的最小高度（= 一行 label-sm 的高度），
 * 两个文案都**不换行** ⇒ 任何时刻高度都一样。
 */
.field-slot {
  min-height: 40rpx;
}

/* 槽位里的两行文案：**不换行**（超长就省略）——
   换行会把槽位撑高 ⇒ 又变成抖动。 */
.field-slot .field-hint,
.field-slot .field-error {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 输入框的错误态 —— **只改边框颜色，不改高度**（不许把输入框顶动）。 */
.input--error {
  border-color: var(--cb-error);
}

.field-error {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-error);
  word-break: break-word;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
}

/* ---------- 时间行 ---------- */
/* 设计稿 C04：日期 / 起止时间 两列卡 */
.dt {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12rpx;
  min-width: 0;
}

.dt__cell {
  min-width: 0;
  padding: 18rpx 16rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
}

/* ⚠️ **flex 放在这一层**（不是 `.dt__cell`）：
   日期那格的外壳是 `<picker>`，uni-app H5 端会在里面塞一个**没有类名的 div**，
   flex 写在 picker 上落不到内容 ⇒ 图标与文字竖排。
   `.dt__row` 是我们自己写的元素，flex 一定生效。 */
.dt__row {
  display: flex;
  align-items: center;
  gap: 10rpx;
  min-width: 0;
  width: 100%;
}

.dt__icon {
  /* ⚠️ **图标必须自带尺寸**（不能只靠 `.ic`）：uni-app 的 `<image>`
     没写宽高时，内层 `<img>` 会用**默认的 320×240**，
     加上 `.ic` 的 `flex-shrink: 0` ⇒ 撑破 36rpx 的盒子、盖住整行。
     ⚠️ 36rpx = 18px，与设计稿的 `text-[18px]` 一致。 */
  width: 36rpx;
  height: 36rpx;
  flex-shrink: 0;
}

.dt__texts {
  display: flex;
  flex-direction: column;
  gap: 2rpx;
  min-width: 0;
  flex: 1;
}

.dt__label {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-outline);
}

.dt__value {
  display: flex;
  align-items: center;
  gap: 6rpx;
  font-size: var(--cb-font-body-md);
  line-height: var(--cb-lh-body-md);
  color: var(--cb-on-surface);
  min-width: 0;
  /* ⚠️ 日期文案要待在图标**右侧同一行**，不能换行（设计稿 C04 是一行） */
  white-space: nowrap;
}

.dt__sep {
  color: var(--cb-outline);
}

/* ---------- 人数步进器 ---------- */
.stepper {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12rpx 20rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-low);
  border: 1rpx solid var(--cb-outline-variant);
}

.stepper__btn {
  width: 56rpx;
  height: 56rpx;
  border-radius: var(--cb-radius-full);
  background: var(--cb-surface-container);
  display: flex;
  align-items: center;
  justify-content: center;
}

/* 到成局门槛（或上限）时置灰 —— 点不动的按钮必须看得出点不动 */
.stepper__btn--disabled {
  opacity: 0.4;
}

.stepper__btn--disabled .stepper__sign {
  color: var(--cb-on-surface-variant);
}

.stepper__sign {
  font-size: 32rpx;
  line-height: 1;
  color: var(--cb-primary);
}

.stepper__value {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
}

/* ---------- 费用 ---------- */
.fee {
  display: flex;
  align-items: center;
  gap: 16rpx;
  min-width: 0;
}

.fee__label {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
  flex-shrink: 0;
}

.input--fee {
  flex: 1;
  min-width: 0;
}

/* ---------- AI 帮写 ---------- */
.ai {
  position: relative;
  display: flex;
  flex-direction: column;
  /* ⚠️ **统一间距**：容器里现在装着标题/提示词/按钮/预览/文案五个分区 */
  gap: 20rpx;
  padding: 28rpx;
  border-radius: var(--cb-radius-lg);
  /* ⚠️ **它现在是一张独立的卡**（不再套在 .card 里）⇒ 自己管宽度，
     否则 flex 列里的内容长文案会把整页顶宽。 */
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  /* ⚠️ 设计稿：`bg-gradient-to-br from-surface-container-lowest
     via-primary-fixed/20 to-secondary-fixed/30` —— 紫色卡片 */
  background: linear-gradient(
    135deg,
    var(--cb-surface-container-lowest) 0%,
    var(--cb-primary-fixed) 55%,
    var(--cb-secondary-fixed) 100%
  );
  box-shadow: 0 4rpx 16rpx rgba(79, 70, 229, 0.08);
  overflow: hidden;
}

/* ⚠️ 设计稿的环境光斑（ambient aura）—— 纯装饰，不许挡点击 */
.ai::after {
  content: "";
  position: absolute;
  right: -32rpx;
  bottom: -32rpx;
  width: 128rpx;
  height: 128rpx;
  border-radius: 999rpx;
  background: var(--cb-secondary);
  opacity: 0.15;
  filter: blur(32rpx);
  pointer-events: none;
}

.ai__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
  min-width: 0;
}

.ai__title-row {
  display: flex;
  align-items: center;
  gap: 10rpx;
  min-width: 0;
}

/* ⚠️ 设计稿：图标在**渐变圆角方块**里（from-primary to-secondary） */
.ai__icon-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56rpx;
  height: 56rpx;
  /* ⚠️ **改成整圆**（用户指定）：紫色方块与主按钮都用 --cb-radius-full */
  border-radius: var(--cb-radius-full);
  background-image: linear-gradient(
    135deg,
    var(--cb-primary) 0%,
    var(--cb-secondary) 100%
  );
  box-shadow: 0 2rpx 8rpx rgba(79, 70, 229, 0.2);
  flex-shrink: 0;
}

/* ⚠️ **20px 而不是 18px**：SVG 的墨迹在 24 的 viewBox 里只占 ~73%
   （1.6–19.2 / 24）⇒ 设成 18px 时**画出来的星只有 ~13px**，
   比设计稿那个实心星小一圈。20px ⇒ 墨迹 ≈ 14.6px，视觉上对得上。 */
.ai__icon {
  width: 40rpx;
  height: 40rpx;
  flex-shrink: 0;
}

.ai__title {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.ai__badge {
  flex-shrink: 0;
  padding: 4rpx 14rpx;
  border-radius: var(--cb-radius-full);
  background: var(--cb-secondary-fixed);
}

.ai__badge-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-secondary);
  font-weight: 600;
}

.ai__shuffle {
  display: flex;
  align-items: center;
  gap: 4rpx;
  flex-shrink: 0;
  padding: 6rpx 4rpx;
  border-radius: var(--cb-radius-full);
  /* ⚠️ **设计稿是「图标 + 蓝紫文字」，没有胶囊底** ——
     之前那层浅紫底在白色提示词面板上反而多出一块色。 */
  background: transparent;
}

/* ⚠️ 设计稿 text-[13px] */
.ai__shuffle-icon {
  width: 26rpx;
  height: 26rpx;
  flex-shrink: 0;
}

.ai__shuffle-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-primary);
  font-weight: 600;
}

/* ⚠️ 设计稿：提示词装在一块**独立面板**里（不是光秃秃一排胶囊） */
.ai__hints-panel {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  /* ⚠️ 设计稿：p-3（12px）+ rounded-xl（12px） */
  padding: 24rpx;
  /* ⚠️ **白色大圆角卡片**（设计稿），不是灰底小条 */
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-lowest);
  min-width: 0;
}

.ai__hints-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
  min-width: 0;
}

.ai__hints-label {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

/* 快捷提示词胶囊 —— ⚠️ **两列网格**（设计稿）：
   一行塞 4 个会把每个胶囊挤成「新手友好」竖排单字，且留白不足。 */
.ai__hints {
  /* ⚠️ **常规 Chip/Tag 组**：flex + 自然换行，宽度由内容决定
     （不要 grid 均分 —— 那会让每个胶囊撑满半行、右侧留大块空白）。 */
  display: flex;
  flex-wrap: wrap;
  gap: 16rpx;
  width: 100%;
  min-width: 0;
}

.ai__hint {
  /* ⚠️ **宽度由内容决定**（w-fit），不是撑满 */
  display: inline-flex;
  align-items: center;
  /* ⚠️ **× 紧跟文字右侧**（不是推到胶囊最右） */
  gap: 6rpx;
  width: fit-content;
  max-width: 100%;
  min-width: 0;
  /* ⚠️ 常规 chip：px-3 py-1.5 + 胶囊圆角 */
  padding: 12rpx 24rpx;
  border-radius: var(--cb-radius-full);
  /* ⚠️ **未选中**：浅底 + 描边 */
  background: var(--cb-surface-container-lowest);
  border: 1rpx solid var(--cb-outline-variant);
}

/* ⚠️ **选中**：浅紫底（主题色） */
.ai__hint--on {
  background: var(--cb-primary-fixed);
  border-color: transparent;
}

.ai__hint-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface);
  /* ⚠️ **长文案截断而不是换行崩**：flex:0 1 auto + min-width:0，
     文字可以收缩，但**不会把胶囊顶宽、也不会把 × 挤出去**。 */
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ai__hint-close {
  /* ⚠️ **× 不许被文字挤掉** */
  flex-shrink: 0;
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-outline);
  padding: 0 2rpx;
}

.ai__hint-empty {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

.ai__gen {
  width: 100%;
  height: 96rpx;
  border: none;
  /* ⚠️ 设计稿：主按钮是 **primary → secondary 渐变** */
  /* ⚠️ **改成整圆**（用户指定）：主按钮与标题方块一致 */
  border-radius: var(--cb-radius-full);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10rpx;
  /* ⚠️ 设计稿 px-4（16px） */
  padding: 0 32rpx;
  box-shadow: 0 4rpx 16rpx rgba(79, 70, 229, 0.25);
}

/* ⚠️ 设计稿 text-[20px] */
.ai__gen-icon {
  width: 40rpx;
  height: 40rpx;
  flex-shrink: 0;
}

.ai__gen[disabled] {
  opacity: 0.5;
}

.ai__gen-text {
  font-size: var(--cb-font-label-lg);
  line-height: var(--cb-lh-label-lg);
  font-weight: 600;
  color: var(--cb-on-primary);
}

/* 生成结果预览 —— ⚠️ **不直接改用户的文案**，用户点「采用」才写回 */
.ai__preview {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
  /* ⚠️ 设计稿：p-3.5（14px）+ rounded-xl（12px） */
  padding: 28rpx;
  /* ⚠️ **白底大圆角卡片**（设计稿） */
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-lowest);
  min-width: 0;
}

.ai__preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
}

.ai__preview-label-row {
  display: flex;
  align-items: center;
  gap: 6rpx;
  min-width: 0;
}

.ai__preview-label {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  font-weight: 600;
  color: var(--cb-on-surface-variant);
}

/* ⚠️ **图标统一线性风格、同尺寸、垂直居中** */
/* ⚠️ 设计稿 text-[16px] */
.ai__preview-icon {
  width: 32rpx;
  height: 32rpx;
  flex-shrink: 0;
}

.ai__preview-tag {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-outline);
}

.ai__preview-title {
  font-size: var(--cb-font-body-lg);
  line-height: var(--cb-lh-body-lg);
  font-weight: 600;
  color: var(--cb-on-surface);
  word-break: break-word;
}

/**
 * 预览区的**标题行**：左边 AI 标题建议，右边「采用标题」入口（2026-12-22 修）。
 *
 * ⚠️ 标题可能很长 ⇒ 左边 `min-width: 0` + 换行，
 * 右边按钮 `flex-shrink: 0`（不许被标题挤掉）。
 */
.ai__preview-title-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12rpx;
}

.ai__preview-title-row .ai__preview-title {
  min-width: 0;
  flex: 1;
}

/** 「采用标题」这种**次要**动作：比普通动作更小一点，别抢主动作。 */
.ai__action--compact {
  padding: 6rpx 12rpx;
  flex-shrink: 0;
}

/* ⚠️ **正文必须能换行** —— 否则长文案会把卡片撑破（窄屏溢出） */
.ai__preview-desc {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-on-surface-variant);
  white-space: pre-wrap;
  word-break: break-word;
}

.ai__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
  margin-top: 4rpx;
  min-width: 0;
}

/* ⚠️ 设计稿：次要动作在左、主动作在右 */
.ai__actions-left {
  display: flex;
  align-items: center;
  gap: 10rpx;
  min-width: 0;
}

.ai__action {
  display: flex;
  align-items: center;
  /* ⚠️ **图标与文字同尺寸、垂直居中** */
  gap: 6rpx;
  /* ⚠️ 设计稿 px-2.5 py-1.5（10px / 6px）+ rounded-lg（8px） */
  padding: 12rpx 20rpx;
  border-radius: var(--cb-radius-sm);
  background: var(--cb-surface-container);
  flex-shrink: 0;
}

/* ⚠️ 设计稿 text-[14px] */
.ai__action-icon {
  width: 28rpx;
  height: 28rpx;
  flex-shrink: 0;
}

.ai__action--primary {
  background: var(--cb-primary-container);
}

.ai__action-text {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface);
  font-weight: 600;
}

.ai__action--primary .ai__action-text {
  color: var(--cb-on-primary);
}

/* ---------- 活动文案（容器内的白底分区） ---------- */
.ai__desc {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  /* ⚠️ **白底圆角分区**，和上面的按钮统一间距；
     不要再套一层带阴影的独立玻璃卡（那是「两张卡」的观感）。 */
  padding: 20rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container-lowest);
  min-width: 0;
}

.ai__desc-label {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
}

/* ⚠️ **输入区不再自带底/描边/圆角** —— 外面已经有白底分区了，
   再套一层就是「卡片套卡片」。 */
.ai__textarea {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  height: 220rpx;
  padding: 0;
  border: none;
  background: transparent;
  font-size: var(--cb-font-body-md);
  line-height: var(--cb-lh-body-md);
  color: var(--cb-on-surface);
}

/* ---------- 告知与错误 ---------- */
.notice {
  display: flex;
  align-items: flex-start;
  gap: 10rpx;
  padding: 20rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-surface-container);
}

.notice__icon {
  /* ⚠️ **设计稿是 20px**（text-[20px]）⇒ 40rpx；
     原来 28rpx 偏小，和标题那行不齐。 */
  width: 40rpx;
  height: 40rpx;
  flex-shrink: 0;
  /* ⚠️ 与首行文字**顶对齐**（设计稿的 mt-0.5） */
  margin-top: 2rpx;
}

.notice__body {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  flex: 1;
  min-width: 0;
}

.notice__title {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface);
}

.notice__text {
  flex: 1;
  min-width: 0;
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-on-surface-variant);
  word-break: break-word;
}

.error {
  padding: 20rpx;
  border-radius: var(--cb-radius-md);
  background: var(--cb-error-container);
}

.error__text {
  font-size: var(--cb-font-body-sm);
  line-height: var(--cb-lh-body-sm);
  color: var(--cb-error);
}

/* ---------- 主行动 ---------- */
.cta {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10rpx;
  height: 104rpx;
  border-radius: var(--cb-radius-full);
  border: none;
  margin-top: 8rpx;
}

.cta__icon {
  width: 36rpx;
  height: 36rpx;
  flex-shrink: 0;
}

.cta__text {
  font-size: var(--cb-font-headline-sm);
  line-height: var(--cb-lh-headline-sm);
  font-weight: 600;
  color: var(--cb-on-primary);
}

/* ---------- 底部固定发布栏 ---------- */
.submitbar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  padding: 16rpx var(--cb-space-lg);
  padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 16rpx);
  background: var(--cb-surface-container-lowest);
  box-shadow: 0 -4rpx 24rpx rgba(15, 23, 42, 0.06);
  min-width: 0;
}

.submitbar__status {
  display: flex;
  flex-direction: column;
  gap: 2rpx;
  flex-shrink: 0;
  min-width: 0;
}

.submitbar__label {
  font-size: var(--cb-font-label-sm);
  line-height: var(--cb-lh-label-sm);
  color: var(--cb-outline);
}

.submitbar__value {
  display: flex;
  align-items: center;
  gap: 8rpx;
}

.submitbar__dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: var(--cb-radius-full);
  background: var(--cb-outline-variant);
  flex-shrink: 0;
}

.submitbar__dot--ready {
  background: var(--cb-tertiary-fixed-dim);
}

.submitbar__dot--busy {
  background: var(--cb-primary);
}

.submitbar__value-text {
  font-size: var(--cb-font-label-md);
  line-height: var(--cb-lh-label-md);
  font-weight: 600;
  color: var(--cb-on-surface);
}

/* ⚠️ 按钮**占满剩余宽度**，别被状态区挤出去 */
.submitbar__cta {
  flex: 1;
  min-width: 0;
  margin-top: 0;
  height: 96rpx;
  gap: 8rpx;
}

/**
 * ⚠️ **固定栏里的按钮文字要用小一号**（`label-lg` 14px，不是 `headline-sm` 18px）。
 *
 * 设计稿的按钮文字就是 `label-lg`；18px 时「发布活动（审核通过即刻上线）」
 * 14 个汉字 ≈ 252px，加上图标与内边距**超过 375px 下按钮能分到的宽度** ⇒
 * 文字**折成两行**，按钮变成一个矮胖块。
 */
.submitbar__cta .cta__text {
  font-size: var(--cb-font-label-lg);
  line-height: var(--cb-lh-label-lg);
  white-space: nowrap;
}
</style>
