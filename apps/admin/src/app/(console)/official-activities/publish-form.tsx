"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type {
  ActivityCategory,
  AdministrativeDivision,
  FeeMode,
  OfficialHost,
} from "@citybuddy/shared";
import {
  CoverContentType,
  CoverUploadMaxBytes,
  MinActivityCapacity,
} from "@citybuddy/shared";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CustomSelect } from "@/components/ui/CustomSelect";
import { CustomDatePicker } from "@/components/ui/CustomDatePicker";
import { CustomTimePicker } from "@/components/ui/CustomTimePicker";
import { FieldError } from "@/components/ui/FieldError";
import {
  controlFocus,
  controlFocusWithin,
  controlHeight,
  controlHover,
  controlSurface,
  controlText,
} from "@/components/ui/control-styles";
import {
  generateOfficialCopy,
  requestCoverUploadUrl,
  submitOfficialActivity,
} from "./actions";

/**
 * 官方种子活动发布表单（设计稿 B04 左栏）。
 *
 * ## 视觉对齐口径
 *
 * 卡片圆角、分栏比例、身份卡的实色选中态、输入框的无边框浅色风格、AI 区块的渐变卡、
 * 动作区的按钮形状 —— **全部照抄设计稿的类名**（admin 的 tailwind config 就是
 * 设计稿内嵌的那套 token，`rounded-lg` 在 B 端 = 2rem，与设计稿一致）。
 *
 * ## 与设计稿的差异 —— 只砍「会编数字 / 假装有不存在能力」的那一类
 * （用户 2026-12-07 拍板：第三类不画，其余 1:1）
 *
 * 不画：高德地图选点与标注按钮、「成局最低门槛」、「置顶 / 1.5x 加权」两个开关、
 * 「批量导入 CSV」、「AI 智能裁切微调」、「预览小程序端卡片」、
 * 「微信内容安全 API msgSecCheck 2.0」徽标、「GPT-4o + CityBuddy Tone」标签、
 * 「官方认证信用标签已预载 (+200履约分)」、身份卡副文案、AI 文案里的【暗号集合】。
 *
 * 画了但**文字换成真话**（视觉槽位保留，内容不作假）：
 * - 标题右侧的胶囊 → 「官方内容同样过合规检测，不豁免」
 * - 封面图右上角的 「16:9 HD」 → 真实像素尺寸
 * - 封面图标题右侧的绿盾行 → 「发布前过封面图内容检测（规则层 + 视觉模型）」
 * - AI 区块底部那行 → 「发布前会过文本合规检测（规则层 + 语义层）」
 * - 「重新生成风格变体」 → 「重新生成」（接口没有 variant 参数，不放假能力）
 * - 高德 POI 那一格 → 「活动地点」：城市 + 区两个下拉 + 详细地址输入（同一个视觉槽位）
 *
 * ⚠️ 官方身份「有几个画几个」—— 数据源返回 2 个就画 2 张卡，不补假卡凑 3 张；
 * 返回 0 个时进入空态并禁用提交。
 *
 * ## 招募人数下限 = 平台成局门槛（2026-12-08）
 *
 * 平台口径「报名满 3 人记为成局」（看板「成局率 (≥3人)」同源），所以
 * `capacity < 3` 的局**在数学上永远成不了局**。唯一事实源是契约里的
 * `MinActivityCapacity`，这里只做三件事：减号到门槛就禁用置灰、手动输入失焦
 * 收敛回门槛值并给红字、提交前 `validate()` 再拦一道（后端仍会 422 兜底）。
 * 稿上那个「成局最低门槛」只读格**已删除**，规则改由 Label 上的 `?` 气泡说明。
 */

/**
 * 活动分类 —— 值与 `packages/shared` 的 `ActivityCategory` 一致。
 * ⚠️ **不带 emoji**（验收第十五轮）：下拉选项走 AntD / Element Plus 那套干净排版，
 * 表情符号在选项列表里既对不齐又不可控（不同平台渲染宽度不一样）。
 */
const CATEGORIES: { value: ActivityCategory; label: string }[] = [
  { value: "sports", label: "运动活力 (Sports)" },
  { value: "food", label: "美食探店 (Food)" },
  { value: "outdoor", label: "户外徒步 (Outdoor)" },
  { value: "culture", label: "展演手作 (Culture)" },
  { value: "boardgame", label: "桌游剧本 (Boardgame)" },
  { value: "study", label: "学习自习 (Study)" },
  { value: "other", label: "其他 (Other)" },
];

const FEE_MODES: { value: FeeMode; label: string }[] = [
  { value: "free", label: "免费" },
  { value: "aa", label: "AA 制均摊" },
  { value: "fixed", label: "固定费用" },
];

/**
 * 官方身份的图标 —— 设计稿给三个身份各配了一个图标（verified / fitness_center /
 * restaurant）。图标是**装饰**不是数据，按列表顺序取（seed 的登记顺序就是
 * 俱乐部 / 运动分会 / 探店体验社），多出来的身份回落 verified。
 */
const HOST_ICONS = ["verified", "fitness_center", "restaurant"] as const;

/**
 * 时段用**两个原生 time 控件**（开始 / 结束，验收第六轮），
 * 契约要的是 `scheduledAt` + `durationMinutes` —— 由起止算出，
 * 界面上不额外加稿上没有的「时长」下拉。
 */
interface TimeRange {
  start: string;
  end: string;
  durationMinutes: number;
}

/** 「HH:MM」→ 当日分钟数；格式不合法返回 null（native time 控件基本不会给非法值）。 */
function minutesOf(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

interface FormErrors {
  hostId?: string;
  title?: string;
  date?: string;
  timeSlot?: string;
  address?: string;
  /** 活动区域（0013 起必填）—— 之前完全没有校验，可以留空就提交 */
  district?: string;
  capacity?: string;
  feeCents?: string;
  hostContactPhone?: string;
}

/**
 * 提交拦截时的扫描顺序 = 聚焦顺序（`harness/conventions/b-end-form-validation.md`
 * §2「拦截与聚焦」）。与各字段控件的 `id="field-<key>"` 一一对应。
 */
const FIELD_ORDER: (keyof FormErrors)[] = [
  "hostId",
  "title",
  "date",
  "timeSlot",
  "address",
  "district",
  "capacity",
  "feeCents",
  "hostContactPhone",
];

/**
 * 规范 §3：中国大陆 11 位手机号（唯一事实源，别处不许再写一份正则）。
 * ⚠️ 现在住在 `@/lib/phone` —— 登录页也要用它，
 * 而守卫（`check-b-end-form-validation.mjs`）不允许 admin 源码里出现**第二份**。
 */
import { PHONE_RE } from "@/lib/phone";

/** 规范 §3：金额仅允许正数、最多两位小数。 */
const MONEY_RE = /^\d+(\.\d{1,2})?$/;

// ---- 单字段校验器（纯函数：吃值吐红字，`undefined` = 通过）----
// 拆成纯函数是为了让三种触发时机（onSubmit 全扫 / onBlur 查格式 /
// onChange 清错）复用**同一份**判断，而不是各写一遍悄悄漂移。

function titleErrorOf(value: string): string | undefined {
  if (!value.trim()) return "此项为必填";
  if (value.trim().length > 60) return "标题最多 60 字";
  return undefined;
}

/**
 * 日期字段自己的错误 —— **只管日期**，不掺时段。
 *
 * ⚠️ 以前日期与时段共用一个 `scheduledAt` 错误键，再靠**文案内容**去猜它该显示在
 * 哪一侧（`scheduleErrorSide`）—— 结果「此项为必填」两边都不匹配，全落到了日期上：
 * 用户填了日期、没填时段，报错却出现在日期字段（用户 2026-12-09 截图指出）。
 * 现在拆成两个独立的错误键，**各管各的**，不再猜。
 */
function dateErrorOf(value: string, today: string): string | undefined {
  if (!value) return "此项为必填";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "日期不合法";
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return "日期不合法";
  if (value < today) return "日期不能早于今天";
  return undefined;
}

/** 时段字段自己的错误 —— **只管起止**，不掺日期。 */
function timeSlotErrorOf(start: string, end: string): string | undefined {
  if (!start || !end) return "此项为必填";
  const sm = minutesOf(start);
  const em = minutesOf(end);
  if (sm === null || em === null) return "时段格式不正确";
  if (em <= sm) return "结束时间需晚于开始";
  if (em - sm < 15 || em - sm > 1440) return "时长需 15 分钟–24 小时";
  return undefined;
}

function addressErrorOf(value: string): string | undefined {
  if (!value.trim()) return "此项为必填";
  return undefined;
}

/** 人数以**输入框文本**为准：运营可能填完没失焦就直接点提交。 */
function capacityErrorOf(text: string): string | undefined {
  const typed = Number(text.trim());
  if (!Number.isInteger(typed) || typed < MinActivityCapacity)
    return `人数不能少于 ${MinActivityCapacity} 人`;
  if (typed > 500) return "人数最多 500 人";
  return undefined;
}

/**
 * 金额校验（规范 §3：仅允许正数，且最多包含两位小数）。
 *
 * ⚠️ **填了就必须合法**（不分模式）—— 之前只在「固定费用」模式下判，
 * 于是 AA 制均摊下输入「啊舒服撒发撒」也不报错、不出红字（用户 2026-12-09 截图指出）。
 * 必填性仍按模式区分：固定费用必须填，AA 制均摊可以不填。
 */
function feeErrorOf(mode: FeeMode, value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return mode === "fixed" ? "请填写金额" : undefined;
  }
  if (!MONEY_RE.test(trimmed)) return "请输入正确的金额";
  const cents = yuanToCents(trimmed);
  if (cents === null || cents <= 0) return "请输入正确的金额";
  return undefined;
}

/** 手机号格式（空值不管 —— 必填性留给提交时判，规范 §2）。 */
function phoneFormatErrorOf(value: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed && !PHONE_RE.test(trimmed)) return "请输入正确的手机号";
  return undefined;
}

/**
 * 提交时：团长联系方式必填 + 格式。
 *
 * ⚠️ 0013 之后**契约里它也是必填**（`CreateActivitySchema.hostContactPhone`），
 * C 端发局页同样必填 —— 之前那句「契约里它仍可空」已经过时。
 */
function phoneErrorOf(value: string): string | undefined {
  if (!value.trim()) return "此项为必填";
  return phoneFormatErrorOf(value);
}

/** 把 `date` + `HH:MM` 拼成 ISO8601（按浏览器本地时区解释）。 */
function toIso(date: string, time: string): string | null {
  if (!date || !time) return null;
  const parsed = new Date(`${date}T${time}:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/** 「本周六 16:30 - 18:30」式的回显（稿上标签右侧那行主色小字）—— 取的是运营自己填的值。 */
function humanSchedule(date: string, range: TimeRange | null): string | null {
  if (!date || !range) return null;
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  return `${weekdays[parsed.getDay()]} ${range.start} - ${range.end}`;
}

/** 元 → 分（四舍五入到整数分）。 */
function yuanToCents(yuan: string): number | null {
  const trimmed = yuan.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

/** 今天的 `YYYY-MM-DD`（日期输入的 min，避免一上来就填出过期时间）。 */
function todayInputValue(): string {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * 输入框样式 —— 状态配方统一来自 `components/ui/control-styles`（唯一事实源），
 * 这里只补这个页面自己的内边距；带图标的格子另行加 `pl-10`。
 * （白底描边是验收第六轮定的：早先照设计稿的无边框浅紫底，运营反馈「像禁用态」。）
 *
 * ⚠️ 报错态**替换**聚焦态的紫，不是叠加 —— `focus:border-indigo-500` 与
 * `focus:border-rose-500` 同时挂着时谁生效取决于 Tailwind 生成 CSS 的顺序，
 * 不可靠。规范 §4：报错 = 红边 + 20% 红晕。
 */
const inputBase = `${controlSurface} ${controlHover} ${controlHeight} w-full px-3 ${controlText}`;
const inputClass = `${inputBase} ${controlFocus}`;
/** 报错态：红边 + 微弱红晕（规范 §4「输入框报错态」）。 */
const inputErrorClass = `${inputBase} border-rose-500 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20`;

/** 复合盒（盒子里还嵌着控件）的报错态 —— 盒子自己描边，所以是 focus-within 版。 */
const boxErrorClass =
  "border-rose-500 focus-within:border-rose-500 focus-within:ring-2 focus-within:ring-rose-500/20";

/** 带前置图标的输入框外壳 —— 图标绝对定位，输入框留出左内边距。 */
const iconClass =
  "material-symbols-outlined pointer-events-none absolute left-3 top-2.5 text-on-surface-variant text-[18px]";

function FieldLabel({
  label,
  hint,
  hintClass = "text-on-surface-variant",
  tooltip,
  required = false,
}: {
  label: string;
  hint?: string;
  hintClass?: string;
  /** Label 右侧的 `?` 悬浮说明（纯 CSS：`group/tip` + hover/focus 显隐，不引 UI 库） */
  tooltip?: string;
  /** 必填字段：Label 前置红色星号（规范 §1「星号前置」） */
  required?: boolean;
}) {
  return (
    <>
      <label className="flex items-center justify-between gap-space-sm px-1 font-label-md text-label-md text-on-surface">
        <span className="flex min-w-0 items-center gap-1">
          {required ? (
            <span aria-hidden="true" className="mr-1 text-rose-500">
              *
            </span>
          ) : null}
          <span className="truncate">{label}</span>
          {tooltip ? (
            <span className="group/tip relative flex shrink-0 items-center">
              {/* 可聚焦的触发点：名字来自里面那句 sr-only 文案（连字图标 aria-hidden，
                  否则读屏会念出「help」这个连字原文）。
                  ⚠️ **不在这里挂 `aria-label`** —— 那句话里含「招募总人数」，
                  会与人数输入框的 `aria-label` 撞车（e2e 的 getByLabel 严格模式命中两个） */}
              <span tabIndex={0} className="cursor-help outline-none">
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined text-[15px] text-slate-400 transition-colors group-hover/tip:text-slate-600 group-focus-within/tip:text-slate-600"
                >
                  help
                </span>
                <span className="sr-only">{tooltip}</span>
              </span>
              {/* 视觉气泡只服务鼠标/焦点用户 → aria-hidden，同一句话已由上面的 sr-only 给过读屏 */}
              <span
                role="tooltip"
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-full z-50 mt-2 w-64 -translate-x-1/2 rounded-DEFAULT bg-slate-900 px-3 py-2 font-body-sm text-body-sm font-normal leading-relaxed text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100"
              >
                {tooltip}
              </span>
            </span>
          ) : null}
        </span>
        {hint ? (
          /* 窄到放不下时省略号截断 + 悬停看全文（title）—— 以前是 shrink-0，
             放不下会直接溢出到卡片边缘外被裁掉（费用格那句在 750px 卡宽下实测裁字） */
          <span
            title={hint}
            className={`min-w-0 truncate font-label-sm text-label-sm ${hintClass}`}
          >
            {hint}
          </span>
        ) : null}
      </label>
      {/* ⚠️ 错误提示**不在 Label 里**（规范 §4）：红字必须紧贴控件正下方，
          排在 Label 行会把这一行的输入框往下挤，整行 Grid 错位。
          统一走 `components/ui/FieldError` */}
    </>
  );
}

/**
 * 官方身份的头像 —— **加载失败落到图标**，不留破图
 * （与 `activities/cover-thumb.tsx` 同一条规矩）。
 */
function HostMark({ host, icon }: { host: OfficialHost; icon: string }) {
  const [broken, setBroken] = useState(false);
  if (host.avatarUrl && !broken) {
    return (
      <img
        src={host.avatarUrl}
        alt=""
        className="h-[18px] w-[18px] shrink-0 rounded-full object-cover"
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <span className="material-symbols-outlined shrink-0 text-[18px]">
      {icon}
    </span>
  );
}

export function OfficialActivityForm({
  officialHosts,
  divisions,
}: {
  officialHosts: OfficialHost[];
  /** 扁平的行政区划列表（城市项的 `cityCode` 为 null） */
  divisions: AdministrativeDivision[];
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const cities = useMemo(
    () => divisions.filter((d) => d.cityCode === null),
    [divisions],
  );
  const [city, setCity] = useState(cities[0]?.name ?? "");
  const districts = useMemo(
    () =>
      divisions.filter(
        (d) =>
          d.cityCode !== null &&
          d.cityCode === cities.find((c) => c.name === city)?.code,
      ),
    [divisions, cities, city],
  );

  // ---- 表单状态
  const [hostId, setHostId] = useState(officialHosts[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ActivityCategory>("sports");
  const [date, setDate] = useState("");
  /** 起止两个原生 time 控件（验收第六轮）—— 时长由两者算出，不另设下拉 */
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [district, setDistrict] = useState("");
  const [address, setAddress] = useState("");
  const [capacity, setCapacity] = useState(6);
  /**
   * 人数输入框的**文本态** —— 允许中途为空 / 只输了一半（否则退格删不掉数字），
   * 收敛统一放在 `onBlur`。真值仍是上面的 `capacity`（提交只用它）。
   */
  const [capacityText, setCapacityText] = useState("6");
  const [feeMode, setFeeMode] = useState<FeeMode>("aa");
  const [feeYuan, setFeeYuan] = useState("");
  const [description, setDescription] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [venueNotes, setVenueNotes] = useState("");
  const [equipmentNotes, setEquipmentNotes] = useState("");
  const [meetingFeature, setMeetingFeature] = useState("");
  const [hostContactPhone, setHostContactPhone] = useState("");

  // ---- 封面图
  const [coverKey, setCoverKey] = useState<string | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [coverFileName, setCoverFileName] = useState<string | null>(null);
  /** 真实像素尺寸（`WxH`）—— 设计稿角标那个位置放的是真话，不是写死的 「16:9 HD」 */
  const [coverDims, setCoverDims] = useState<string | null>(null);
  const [coverSizeKb, setCoverSizeKb] = useState<number | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);

  // ---- 交互状态
  const [errors, setErrors] = useState<FormErrors>({});
  const [notice, setNotice] = useState<{
    kind: "ok" | "warn" | "error";
    text: string;
  } | null>(null);
  const [copyBusy, setCopyBusy] = useState(false);
  const [submitting, setSubmitting] = useState<"draft" | "open" | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const noOfficialHost = officialHosts.length === 0;

  /** 起止 → 区间；结束不早于开始才算合法，否则 null 交给 validate 指明字段 */
  const startMinutes = minutesOf(startTime);
  const endMinutes = minutesOf(endTime);
  const range: TimeRange | null =
    startMinutes !== null && endMinutes !== null && endMinutes > startMinutes
      ? {
          start: startTime,
          end: endTime,
          durationMinutes: endMinutes - startMinutes,
        }
      : null;
  const scheduledIso = range ? toIso(date, range.start) : null;

  /** 封面图那行副文案 —— 上传前是格式限制，上传后是真实尺寸与体积。 */
  const coverMetaText = coverKey
    ? `${coverDims ?? "尺寸读取中"} · ${coverSizeKb ?? "—"} KB · 已直传对象存储，发布时做内容检测`
    : coverBusy
      ? [
          coverDims,
          coverSizeKb !== null ? `${coverSizeKb} KB` : null,
          "上传中…",
        ]
          .filter(Boolean)
          .join(" · ")
      : `JPG / PNG / WebP · 不超过 ${Math.floor(
          CoverUploadMaxBytes / 1024 / 1024,
        )} MB · 文件直传对象存储`;

  /**
   * 前端先拦一道 —— 后端仍是最终裁决（规格要求「指明是哪一项」）。
   *
   * ⚠️ 触发时机按 `harness/conventions/form-validation.md`：
   * 本函数**只在 onSubmit 跑**（空值 + 全部规则的全局扫描）；
   * 格式校验在各字段的 onBlur；onChange 只**清**错不**报**错（见 `revalidate`）。
   */
  function validate(): FormErrors {
    const next: FormErrors = {};
    if (!hostId) next.hostId = "请选择发布身份";
    const t = titleErrorOf(title);
    if (t) next.title = t;
    const d = dateErrorOf(date, todayInputValue());
    if (d) next.date = d;
    const ts = timeSlotErrorOf(startTime, endTime);
    if (ts) next.timeSlot = ts;
    // 跨字段规则：开始时刻必须晚于现在（**日期 + 时段合起来**才判断，归属时段字段）
    if (!next.date && !next.timeSlot) {
      const iso = toIso(date, startTime);
      if (!iso) next.date = "日期不合法";
      else if (new Date(iso).getTime() <= Date.now())
        next.timeSlot = "开始时间需晚于现在";
    }
    const a = addressErrorOf(address);
    if (a) next.address = a;
    // ⚠️ **活动区域必填**（0013）—— 之前根本没校验，空着也能提交。
    // 城市由所选区域确定（后端在城市内反查区编码），所以区域一空，城市也定不下来。
    if (!district.trim()) next.district = "请选择活动区域";
    const c = capacityErrorOf(capacityText);
    if (c) next.capacity = c;
    const f = feeErrorOf(feeMode, feeYuan);
    if (f) next.feeCents = f;
    const p = phoneErrorOf(hostContactPhone);
    if (p) next.hostContactPhone = p;
    return next;
  }

  /**
   * 提交拦截后把视口与焦点送到**第一个**报错字段（规范 §2「拦截与聚焦」）。
   * 顺序 = `FIELD_ORDER`，与各字段 `id="field-<key>"` 对应。
   */
  function focusFirstError(found: FormErrors) {
    const first = FIELD_ORDER.find((key) => found[key]);
    if (!first) return;
    requestAnimationFrame(() => {
      const el = document.getElementById(`field-${first}`);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.focus({ preventScroll: true });
    });
  }

  /** stepper 与输入框共用：数字与文本一起改，两边永远不打架。 */
  function applyCapacity(next: number) {
    setCapacity(next);
    setCapacityText(String(next));
  }

  function clearCapacityError() {
    setErrors((e) => (e.capacity ? { ...e, capacity: undefined } : e));
  }

  /**
   * 手动输入人数 —— 输入过程中**不当场 clamp**（否则想打「12」会被门槛卡住），
   * 只在失焦时收敛（2026-12-08 验收口径）。
   */
  function onCapacityInput(raw: string) {
    setCapacityText(raw);
    const parsed = Number(raw.trim());
    if (raw.trim() !== "" && Number.isInteger(parsed)) setCapacity(parsed);
    clearCapacityError();
  }

  /** 失焦收敛：低于平台成局门槛 → 就地重置为门槛值 + 红字；超上限 → 收到 500。 */
  function onCapacityBlur() {
    const parsed = Number(capacityText.trim());
    if (!Number.isInteger(parsed) || parsed < MinActivityCapacity) {
      applyCapacity(MinActivityCapacity);
      setErrors((e) => ({
        ...e,
        capacity: `人数不能少于 ${MinActivityCapacity} 人`,
      }));
      return;
    }
    if (parsed > 500) {
      applyCapacity(500);
      setErrors((e) => ({ ...e, capacity: "人数最多 500 人" }));
      return;
    }
    applyCapacity(parsed);
    clearCapacityError();
  }

  /**
   * **修复反馈（onChange）** —— 规范 §2：
   * 输入框已经报错时，用户重新输入要实时复判；一旦合法立刻清红字。
   * ⚠️ **未处于报错态时什么都不做** —— onChange 绝不主动报错（那是 onBlur 的活）。
   */
  function revalidate(key: keyof FormErrors, message: string | undefined) {
    setErrors((e) => {
      if (!e[key]) return e;
      if (message) return { ...e, [key]: message };
      const next = { ...e };
      delete next[key];
      return next;
    });
  }

  /** 手机号失焦：只查**格式**（空值留给提交时判，规范 §2）。 */
  function onPhoneBlur() {
    setErrors((e) => {
      const msg = phoneFormatErrorOf(hostContactPhone);
      if (msg) return { ...e, hostContactPhone: msg };
      if (!e.hostContactPhone) return e;
      const next = { ...e };
      delete next.hostContactPhone;
      return next;
    });
  }

  /** 金额失焦：只查**格式**（正数 + 最多两位小数）。 */
  function onFeeBlur() {
    setErrors((e) => {
      const msg = feeErrorOf(feeMode, feeYuan);
      if (msg) return { ...e, feeCents: msg };
      if (!e.feeCents) return e;
      const next = { ...e };
      delete next.feeCents;
      return next;
    });
  }

  /**
   * 时段失焦：结束时间需晚于开始（规范 §3，用户 2026-12-08 点名）。
   * 只在**两段都有值**时判；空值是必填问题，交给提交时扫。
   */
  function onTimeBlur() {
    const sm = minutesOf(startTime);
    const em = minutesOf(endTime);
    setErrors((e) => {
      if (sm !== null && em !== null && em <= sm) {
        return { ...e, timeSlot: "结束时间需晚于开始" };
      }
      if (e.timeSlot === "结束时间需晚于开始") {
        const next = { ...e };
        delete next.timeSlot;
        return next;
      }
      return e;
    });
  }

  /** 日期失焦：活动日期必须大于或等于今天（规范 §3）。 */
  function onDateBlur() {
    setErrors((e) => {
      const msg = dateErrorOf(date, todayInputValue());
      if (msg) return { ...e, date: msg };
      if (e.date === "日期不能早于今天") {
        const next = { ...e };
        delete next.date;
        return next;
      }
      return e;
    });
  }

  /** 组装提交体 —— 字段与 `AdminCreateActivitySchema` 一一对应。 */
  function buildPayload(status: "draft" | "open") {
    const cents = yuanToCents(feeYuan);
    return {
      hostId,
      status,
      title: title.trim(),
      description: description.trim(),
      category,
      // 标签：中英文逗号与空格都当分隔符；空项过滤，最多 10 个（契约上限）
      tags: tagsInput
        .split(/[,，、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10),
      city,
      // ⚠️ **活动区域必填**（0013）—— 不再传 null：
      // 契约里 `district` 已是必填项，传 null 会被后端 422 拒掉。
      district: district.trim(),
      address: address.trim() || null,
      venueNotes: venueNotes.trim() || null,
      equipmentNotes: equipmentNotes.trim() || null,
      meetingFeature: meetingFeature.trim() || null,
      // ⚠️ **团长联系方式必填**（0013）—— 同上，不再传 null。
      hostContactPhone: hostContactPhone.trim(),
      coverKey,
      scheduledAt: scheduledIso ?? new Date().toISOString(),
      // 时长由时段区间算出（稿上没有独立的时长控件）
      durationMinutes: range?.durationMinutes ?? 120,
      capacity,
      feeMode,
      feeCents: feeMode === "free" ? null : cents,
    };
  }

  async function submit(status: "draft" | "open") {
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setNotice({ kind: "error", text: "表单还有未填好或填错的项，见红字。" });
      // 规范 §2「拦截与聚焦」：请求不发，视口与焦点送到第一个报错的字段
      focusFirstError(found);
      return;
    }

    // 「立即发布上线」会马上对 C 端可见 → 必须先确认
    // （前端约定：只有不可逆或影响他人的操作才配确认弹窗）
    if (status === "open" && !confirmOpen) {
      setSubmitError("");
      setConfirmOpen(true);
      return;
    }

    setSubmitting(status);
    setSubmitError("");
    const result = await submitOfficialActivity(buildPayload(status));
    setSubmitting(null);

    if (!result.ok) {
      const message = result.message ?? "发布失败";
      if (status === "open") setSubmitError(message);
      else setNotice({ kind: "error", text: message });
      return;
    }

    setConfirmOpen(false);
    setNotice({
      kind: "ok",
      text:
        status === "draft"
          ? "已存为草稿 —— C 端看不到它，可在右侧列表随时发布上线。"
          : "已发布上线 —— C 端广场与检索现在能看到这条官方局了。",
    });
    resetForm();
    router.refresh();
  }

  function resetForm() {
    setTitle("");
    setDescription("");
    setTagsInput("");
    setAddress("");
    setVenueNotes("");
    setEquipmentNotes("");
    setMeetingFeature("");
    setHostContactPhone("");
    setFeeYuan("");
    setCoverKey(null);
    setCoverPreview(null);
    setCoverFileName(null);
    setCoverDims(null);
    setCoverSizeKb(null);
    setErrors({});
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  /**
   * 选封面图 → 取直传地址 → **浏览器直接 PUT 到对象存储**。
   *
   * ⚠️ 文件不经过 Next.js 服务端（规格：封面图直传，不经业务后端中转）。
   * ⚠️ PUT 的 `Content-Type` 必须与申请地址时上报的一致 —— 它被签进了签名里。
   */
  async function onPickCover(file: File) {
    setNotice(null);
    const contentType = file.type;
    if (!(CoverContentType as readonly string[]).includes(contentType)) {
      setNotice({
        kind: "error",
        text: `封面图仅支持 ${CoverContentType.join(" / ")}`,
      });
      return;
    }
    if (file.size > CoverUploadMaxBytes) {
      setNotice({
        kind: "error",
        text: `封面图不能超过 ${Math.floor(CoverUploadMaxBytes / 1024 / 1024)} MB`,
      });
      return;
    }

    setCoverBusy(true);
    try {
      const ticket = await requestCoverUploadUrl({
        fileName: file.name,
        contentType: contentType as (typeof CoverContentType)[number],
        size: file.size,
      });
      if (!ticket.ok) {
        setNotice({ kind: "error", text: ticket.message });
        return;
      }
      const res = await fetch(ticket.data.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: file,
      });
      if (!res.ok) {
        setNotice({
          kind: "error",
          text: `封面图上传失败（对象存储返回 ${res.status}）`,
        });
        return;
      }
      setCoverKey(ticket.data.coverKey);
      setCoverPreview(ticket.data.coverUrl);
      setCoverFileName(file.name);
      setNotice({ kind: "ok", text: "封面图已上传。" });
    } catch {
      setNotice({ kind: "error", text: "封面图上传失败，请重试" });
    } finally {
      setCoverBusy(false);
    }
  }

  /** 读真实像素尺寸与体积 —— 设计稿那个 「16:9 HD」 角标位置放真话。 */
  function readImageMeta(file: File) {
    setCoverSizeKb(Math.max(1, Math.round(file.size / 1024)));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setCoverDims(`${img.naturalWidth}x${img.naturalHeight}`);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }

  /**
   * AI 帮写。
   *
   * ⚠️ **`degraded` 为真时不回填** —— 那时后端返回的是**运营自己填的内容**，
   * 把它当生成结果填回去等于骗运营说「这是 AI 写的」。
   * ⚠️ 请求中 disable 按钮，避免连点重复调用。
   */
  async function onGenerateCopy() {
    if (copyBusy) return;
    setCopyBusy(true);
    setNotice(null);
    const result = await generateOfficialCopy({
      title: title.trim() || "官方种子活动",
      description,
      category,
      city,
      scheduledAt: scheduledIso ?? "",
      capacity,
      feeMode,
      feeCents: feeMode === "free" ? null : yuanToCents(feeYuan),
    });
    setCopyBusy(false);

    if (!result.ok) {
      setNotice({ kind: "error", text: result.message });
      return;
    }
    if (result.data.degraded || result.data.engine === "fallback") {
      setNotice({
        kind: "warn",
        text: "AI 帮写失败，已保留你填写的内容（没有用编造的文案覆盖）。",
      });
      return;
    }
    setTitle(result.data.title);
    setDescription(result.data.description);
    if (result.data.tags.length > 0) setTagsInput(result.data.tags.join("、"));
    setNotice({ kind: "ok", text: "文案已生成，可以在提交前继续修改。" });
  }

  return (
    <div className="flex flex-col gap-space-xl rounded-lg bg-surface-container-lowest p-space-xl shadow-sm">
      {/* Header Info（稿 04） */}
      <div className="flex flex-wrap items-center justify-between gap-space-sm">
        <div className="flex items-center gap-space-xs">
          <div className="h-6 w-2.5 rounded-full bg-primary" />
          <h2 className="font-headline-md text-headline-md text-on-surface">
            创建/发布官方种子局
          </h2>
        </div>
        <div className="flex items-center gap-space-xs rounded-full bg-surface-container-low px-space-sm py-1 font-label-sm text-label-sm text-on-surface-variant">
          <span className="material-symbols-outlined text-[15px] text-tertiary">
            check_circle
          </span>
          <span>官方内容同样过合规检测，不豁免</span>
        </div>
      </div>

      {/* 全局提示 —— 就地显示，不弹窗（这些都不是不可逆操作） */}
      {notice ? (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          className={
            notice.kind === "error"
              ? "flex items-start gap-space-xs rounded-DEFAULT bg-error-container px-space-md py-space-sm font-body-sm text-body-sm text-on-error-container"
              : notice.kind === "warn"
                ? "flex items-start gap-space-xs rounded-DEFAULT bg-secondary-fixed px-space-md py-space-sm font-body-sm text-body-sm text-on-secondary-fixed"
                : "flex items-start gap-space-xs rounded-DEFAULT bg-tertiary-fixed px-space-md py-space-sm font-body-sm text-body-sm text-on-tertiary-fixed"
          }
        >
          <span className="material-symbols-outlined text-[16px]">
            {notice.kind === "error"
              ? "error"
              : notice.kind === "warn"
                ? "warning"
                : "check_circle"}
          </span>
          <span>{notice.text}</span>
        </p>
      ) : null}

      {/* 1. Identity Selector（稿 04） */}
      <div className="relative flex flex-col gap-space-xs">
        <label className="flex items-center justify-between gap-space-sm px-1 font-label-md text-label-md text-on-surface">
          <span>官方发布身份 (Host Identity)</span>
          <span className="font-body-sm text-body-sm text-on-surface-variant">
            在小程序前端显示带有【官方认证】徽标
          </span>
        </label>

        <div className="relative">
          {noOfficialHost ? (
            <p
              role="alert"
              className="rounded-DEFAULT bg-error-container px-space-md py-space-sm font-body-sm text-body-sm text-on-error-container"
            >
              当前没有可用的官方发布身份（未登记，或已全部被封禁）——
              无法发布官方局。
            </p>
          ) : (
            <div className="grid grid-cols-1 items-stretch gap-space-sm sm:grid-cols-2 lg:grid-cols-3">
              {officialHosts.map((host, index) => (
                <label
                  key={host.id}
                  title={`${host.nickname} · 信用分 ${host.creditScore} · 已发 ${host.publishedOfficialCount} 局官方局`}
                  className="group relative flex h-full cursor-pointer flex-col justify-between gap-space-xs rounded-DEFAULT bg-surface-container p-space-sm transition-all duration-200 hover:bg-surface-container-high has-[:checked]:bg-primary-container has-[:checked]:text-on-primary-container"
                >
                  <input
                    id={index === 0 ? "field-hostId" : undefined}
                    type="radio"
                    name="official-host"
                    value={host.id}
                    checked={hostId === host.id}
                    onChange={() => setHostId(host.id)}
                    className="sr-only"
                  />
                  {/* 标题区彻底干净：不放角标；最多两行、行高收紧（验收第四轮 #2 #3） */}
                  <div className="flex items-start gap-space-xs">
                    <HostMark
                      host={host}
                      icon={HOST_ICONS[index] ?? "verified"}
                    />
                    <span className="line-clamp-2 min-w-0 break-words font-label-md text-label-md font-bold leading-snug">
                      {host.nickname}
                    </span>
                  </div>
                  {/* 底部状态行贴底（卡片 h-full + justify-between，三卡底边对齐）：
                    左 = 真实活跃度，右 = 信用分 ⭐（从右上角挪进来，不再与标题打架）。
                    选中态（深紫底）用白/70 保对比度（验收第四轮 #1 #4） */}
                  <div className="flex items-center justify-between gap-space-xs">
                    <span className="flex min-w-0 items-center gap-1 font-body-sm text-body-sm text-on-surface-variant group-has-[:checked]:text-white/70">
                      <span className="material-symbols-outlined shrink-0 text-[14px]">
                        {host.publishedOfficialCount > 0
                          ? "event_available"
                          : "event_busy"}
                      </span>
                      <span className="truncate">
                        {host.publishedOfficialCount > 0
                          ? `已发 ${host.publishedOfficialCount} 局官方局`
                          : "尚未发过官方局"}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-0.5 font-label-sm text-label-sm text-on-surface-variant group-has-[:checked]:text-white/80">
                      <span className="material-symbols-outlined text-[12px] text-secondary group-has-[:checked]:text-white/80">
                        star
                      </span>
                      {host.creditScore}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          )}
          {errors.hostId ? (
            <FieldError field="hostId" message={errors.hostId} />
          ) : null}
        </div>
      </div>

      {/* 2. Basic Info + 规模（稿 04，2026-12-08 重构）——
          主题**独占一整行**（长标题不再被截断）；分类与招募规模同行各占一半 */}
      <div className="grid grid-cols-1 items-start gap-x-4 gap-y-6 md:grid-cols-2">
        <div className="relative flex min-w-0 flex-col gap-space-xs md:col-span-full">
          <FieldLabel label="活动主题名称" required />
          <div className="relative min-w-0">
            <input
              id="field-title"
              className={errors.title ? inputErrorClass : inputClass}
              value={title}
              maxLength={60}
              placeholder="【官方种子局】周六滨江日落羽毛球·初中级包场畅打"
              onChange={(e) => {
                setTitle(e.target.value);
                revalidate("title", titleErrorOf(e.target.value));
              }}
            />
            <FieldError field="title" message={errors.title} />
          </div>
        </div>
        <div className="relative flex min-w-0 flex-col gap-space-xs">
          <FieldLabel label="活动分类 (Category)" />
          <CustomSelect
            ariaLabel="活动分类"
            placeholder="请选择分类"
            value={category}
            onChange={(v) => setCategory(v as ActivityCategory)}
            options={CATEGORIES}
          />
        </div>
        <div className="relative flex min-w-0 flex-col gap-space-xs">
          <FieldLabel
            label="招募规模上限"
            required
            hint="推荐 4~8 人更易成局"
            tooltip={`平台规定，报名满 ${MinActivityCapacity} 人即记为成局。因此招募总人数不能低于 ${MinActivityCapacity} 人。`}
          />
          <div className="relative min-w-0">
            <div
              className={`${controlSurface} ${controlHover} ${controlHeight} flex min-w-0 items-center justify-between px-space-md ${
                errors.capacity ? boxErrorClass : controlFocusWithin
              }`}
            >
              <span className="shrink-0 font-body-md text-body-md text-on-surface">
                招募总人数
              </span>
              <div className="flex shrink-0 items-center gap-space-xs">
                {/* 到门槛就禁用减号 —— 人数下限是平台成局门槛，不是随便定的 */}
                <button
                  type="button"
                  aria-label="减少一人"
                  disabled={capacity <= MinActivityCapacity}
                  onClick={() => {
                    applyCapacity(Math.max(MinActivityCapacity, capacity - 1));
                    clearCapacityError();
                  }}
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-surface-container text-on-surface transition-colors hover:bg-surface-container-high disabled:cursor-not-allowed disabled:bg-surface-container-low disabled:text-on-surface-variant/40 disabled:hover:bg-surface-container-low"
                >
                  -
                </button>
                {/* 数字可直接改（`min` 就是门槛）；失焦时收敛，低于门槛重置为 3 并红字 */}
                <input
                  id="field-capacity"
                  type="number"
                  inputMode="numeric"
                  aria-label="招募总人数"
                  min={MinActivityCapacity}
                  max={500}
                  value={capacityText}
                  onChange={(e) => onCapacityInput(e.target.value)}
                  onBlur={onCapacityBlur}
                  className="w-14 bg-transparent px-1 text-center font-headline-sm text-headline-sm text-primary outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  aria-label="增加一人"
                  disabled={capacity >= 500}
                  onClick={() => {
                    applyCapacity(Math.min(500, capacity + 1));
                    clearCapacityError();
                  }}
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-surface-container text-on-surface transition-colors hover:bg-surface-container-high disabled:cursor-not-allowed disabled:bg-surface-container-low disabled:text-on-surface-variant/40 disabled:hover:bg-surface-container-low"
                >
                  +
                </button>
              </div>
            </div>
            <FieldError field="capacity" message={errors.capacity} />
          </div>
        </div>
      </div>

      {/* 3. Time（稿 04）—— 日期与时段各占一列。
          ⚠️ 验收第十七轮：原生 date/time 的面板是 Windows 系统渲染（深蓝高亮 + 黑边，
          CSS 定制不到），换成自封装的 CustomDatePicker / CustomTimePicker；
          触发器外壳与普通输入框同款，传值契约不变（`YYYY-MM-DD` / `HH:mm`） */}
      <div className="grid grid-cols-1 items-start gap-x-4 gap-y-6 md:grid-cols-2">
        <div className="relative flex min-w-0 flex-col gap-space-xs">
          <FieldLabel label="活动日期" required />
          <div className="relative min-w-0">
            <CustomDatePicker
              id="field-date"
              ariaLabel="活动日期"
              error={errors.date !== undefined}
              value={date}
              min={todayInputValue()}
              onChange={(v) => {
                setDate(v);
                revalidate("date", dateErrorOf(v, todayInputValue()));
              }}
              onBlur={onDateBlur}
            />
            <FieldError field="date" message={errors.date} />
          </div>
        </div>
        {/* 稿上这一格是「16:30 - 18:30」一个区间文本框 —— 照稿还原，
            时长由区间算出（契约要 `durationMinutes`），不另加稿上没有的下拉 */}
        <div className="relative flex min-w-0 flex-col gap-space-xs">
          <FieldLabel
            label="活动时段"
            required
            hint={humanSchedule(date, range) ?? undefined}
            hintClass="text-primary"
          />
          <div className="relative min-w-0">
            <div className="flex min-w-0 items-center gap-space-xs">
              <CustomTimePicker
                id="field-timeSlot"
                ariaLabel="开始时间"
                placeholder="开始时间"
                icon="schedule"
                error={errors.timeSlot !== undefined}
                value={startTime}
                onChange={(v) => {
                  setStartTime(v);
                  revalidate("timeSlot", timeSlotErrorOf(v, endTime));
                }}
                onBlur={onTimeBlur}
              />
              <span className="shrink-0 font-body-md text-body-md text-on-surface-variant">
                -
              </span>
              <CustomTimePicker
                ariaLabel="结束时间"
                placeholder="结束时间"
                error={errors.timeSlot !== undefined}
                value={endTime}
                onChange={(v) => {
                  setEndTime(v);
                  revalidate("timeSlot", timeSlotErrorOf(startTime, v));
                }}
                onBlur={onTimeBlur}
              />
            </div>
            <FieldError field="timeSlot" message={errors.timeSlot} />
          </div>
        </div>
      </div>

      {/* 地点（稿 04 的 Venue 格，高德选点不画）—— 独占一行，地址与区划都不挤 */}
      <div className="grid min-w-0 grid-cols-1 items-start gap-y-6">
        <div className="relative flex min-w-0 flex-col gap-space-xs">
          <FieldLabel label="活动地点 (Venue)" required />
          <div className="relative min-w-0">
            <span className={iconClass}>location_on</span>
            <div className="relative min-w-0">
              <input
                id="field-address"
                className={`${errors.address ? inputErrorClass : inputClass} w-full pl-10 pr-3`}
                value={address}
                maxLength={200}
                placeholder="详细地址，例如：滨江体育公园羽毛球馆 3 号场地"
                onChange={(e) => {
                  setAddress(e.target.value);
                  revalidate("address", addressErrorOf(e.target.value));
                }}
              />
            </div>
            <FieldError field="address" message={errors.address} />
          </div>
        </div>
        <div className="grid min-w-0 grid-cols-2 gap-space-xs">
          <CustomSelect
            ariaLabel="城市"
            placeholder="请选择城市"
            value={city}
            onChange={(v) => {
              setCity(v);
              setDistrict("");
            }}
            options={cities.map((c) => ({ value: c.name, label: c.name }))}
          />
          <div id="field-district" className="relative min-w-0">
            <CustomSelect
              ariaLabel="区 / 县"
              placeholder="请选择区 / 县"
              value={district}
              onChange={setDistrict}
              options={districts.map((d) => ({ value: d.name, label: d.name }))}
            />
            {/* ⚠️ 0013：**去掉了「不限区域」选项** —— 区域现在是发局必填项，
                留着一个空值选项就等于「可以不选」 */}
            <FieldError field="district" message={errors.district} />
          </div>
        </div>
      </div>

      {/* 4. Cost（稿 04）—— 人数已上移与「活动分类」同行；
          稿上「成局最低门槛」那一格**删掉**：逐活动门槛契约里没有，
          而平台口径（报名满 3 人记为成局，看板「成局率 (≥3人)」同源）
          改由「招募规模上限」Label 上的 `?` 气泡说明，不再占一个格子 */}
      <div className="grid grid-cols-1 items-start gap-x-4 gap-y-6 md:grid-cols-2">
        <div className="relative flex min-w-0 flex-col gap-space-xs md:col-span-2">
          <FieldLabel
            label="费用分摊形式 (合规AA制)"
            required
            hint="线下自行结算"
            hintClass="text-tertiary"
          />
          {/* 稿上是**一个**带 payments 图标的浅色输入框；契约要 feeMode + feeCents
              两个字段，所以把模式下拉嵌进同一个盒子（左段 + 竖分隔线 + 金额），
              视觉上仍是稿上那一格 */}
          <div className="relative min-w-0">
            <div
              className={`${controlSurface} ${controlHover} ${controlHeight} relative flex min-w-0 items-center pl-10 pr-space-xs ${
                errors.feeCents ? boxErrorClass : controlFocusWithin
              }`}
            >
              <span className={iconClass}>payments</span>
              {/* 原生 select 退役（验收第十九轮）：Windows 系统深蓝高亮与整页两套语言，
                下拉列表还会把下方表单遮出一块系统样式。改嵌 CustomSelect 的
                **embedded** 变体 —— 描边与聚焦光环由外壳给，不框里套框 */}
              <div className="h-full w-36 shrink-0">
                <CustomSelect
                  embedded
                  className="h-full"
                  ariaLabel="费用模式"
                  value={feeMode}
                  onChange={(v) => {
                    const next = v as FeeMode;
                    setFeeMode(next);
                    // 切到免费：金额框除了禁用还要**清空** —— 留着一个旧数字
                    // 会让人以为它还会生效（提交体里 free 恒传 null）；
                    // 清空的同时把这条金额错误也撤掉（否则红字挂在禁用框上）
                    if (next === "free") {
                      setFeeYuan("");
                      revalidate("feeCents", undefined);
                    }
                  }}
                  options={FEE_MODES}
                />
              </div>
              <span
                aria-hidden="true"
                className="h-5 shrink-0 border-l border-slate-300"
              />
              <input
                id="field-feeCents"
                className="h-full min-w-0 flex-1 bg-transparent px-space-xs font-body-md text-body-md text-on-surface outline-none placeholder:text-on-surface-variant/60 disabled:opacity-60"
                value={feeYuan}
                inputMode="decimal"
                disabled={feeMode === "free"}
                placeholder={
                  feeMode === "free" ? "免费局不用填" : "人均金额（元）"
                }
                onChange={(e) => {
                  setFeeYuan(e.target.value);
                  revalidate("feeCents", feeErrorOf(feeMode, e.target.value));
                }}
                onBlur={onFeeBlur}
              />
            </div>
            {/* 复合组件：红字要指向**右侧的金额输入框**（图标留白 40px + 模式下拉 144px） */}
            <FieldError
              field="feeCents"
              message={errors.feeCents}
              left="left-[184px]"
            />
          </div>
        </div>
      </div>

      {/* 5. Cover Poster（稿 04） */}
      <div className="relative flex flex-col gap-space-xs">
        <label className="flex items-center justify-between gap-space-sm px-1 font-label-md text-label-md text-on-surface">
          <span className="truncate">官方品质封面海报 (Cover Visual)</span>
          <span className="flex shrink-0 items-center gap-1 font-label-sm text-label-sm text-tertiary">
            <span className="material-symbols-outlined text-[14px]">
              shield
            </span>
            发布前过封面图内容检测（规则层 + 视觉模型）
          </span>
        </label>
        <div className="flex items-center gap-space-md rounded-DEFAULT bg-surface-container-low p-space-sm">
          <div className="relative h-20 w-28 shrink-0 overflow-hidden rounded-DEFAULT bg-surface-container-high">
            {coverPreview ? (
              <img
                src={coverPreview}
                alt="封面图预览"
                className="h-full w-full object-cover"
                onError={() => setCoverPreview(null)}
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-on-surface-variant">
                <span className="material-symbols-outlined text-[24px]">
                  image
                </span>
              </span>
            )}
            {coverKey ? (
              <span className="absolute bottom-1 right-1 rounded-full bg-inverse-surface/80 px-1.5 py-0.5 font-label-sm text-[10px] text-inverse-on-surface">
                {coverDims ?? "已上传"}
              </span>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center">
            <span className="truncate font-label-md text-label-md text-on-surface">
              {coverFileName ?? "尚未选择封面图"}
            </span>
            <span className="font-body-sm text-body-sm text-on-surface-variant">
              {coverMetaText}
            </span>
            <div className="mt-1 flex items-center gap-space-sm">
              <button
                type="button"
                disabled={coverBusy}
                onClick={() => fileInputRef.current?.click()}
                className="font-label-sm text-label-sm text-primary hover:underline disabled:opacity-60"
              >
                {coverBusy ? "上传中…" : coverKey ? "重新上传" : "选择图片"}
              </button>
              {coverKey ? (
                <>
                  <span className="text-outline-variant">·</span>
                  <button
                    type="button"
                    className="font-label-sm text-label-sm text-secondary hover:underline"
                    onClick={() => {
                      setCoverKey(null);
                      setCoverPreview(null);
                      setCoverFileName(null);
                      setCoverDims(null);
                      setCoverSizeKb(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                  >
                    移除
                  </button>
                </>
              ) : null}
            </div>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept={CoverContentType.join(",")}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              readImageMeta(file);
              void onPickCover(file);
            }}
          />
        </div>
      </div>

      {/* 6. AI Copywriter（稿 04 —— GPT-4o 标签不画，项目不是 GPT-4o） */}
      <div className="relative overflow-hidden rounded-DEFAULT bg-gradient-to-br from-surface-container-high via-surface-container-low to-surface-container-highest p-space-md">
        <div className="mb-space-sm flex flex-wrap items-center justify-between gap-space-sm">
          <div className="flex min-w-0 items-center gap-space-xs">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-secondary-container text-on-secondary-container shadow-sm">
              <span className="material-symbols-outlined text-[16px]">
                neurology
              </span>
            </div>
            <span className="truncate font-headline-sm text-headline-sm text-on-surface">
              ✨ AI 智能文案与行程安排
            </span>
          </div>
          <button
            type="button"
            onClick={onGenerateCopy}
            disabled={copyBusy}
            className="flex shrink-0 items-center gap-space-xs rounded-full bg-primary px-space-sm py-1.5 font-label-md text-label-md text-on-primary shadow-sm transition-all hover:bg-primary-container active:scale-95 disabled:opacity-60"
          >
            <span
              className={
                copyBusy
                  ? "material-symbols-outlined animate-spin text-[16px]"
                  : "material-symbols-outlined text-[16px]"
              }
            >
              {copyBusy ? "progress_activity" : "magic_button"}
            </span>
            {copyBusy ? "生成中…" : "一键生成年轻化破冰文案"}
          </button>
        </div>

        <div className="flex min-w-0 flex-col gap-space-sm">
          <textarea
            className={`${controlSurface} ${controlHover} ${controlFocus} w-full resize-none px-3 py-2 font-body-sm text-body-sm leading-relaxed text-on-surface placeholder:text-on-surface-variant/60`}
            rows={5}
            maxLength={2000}
            value={description}
            placeholder="活动介绍、行程安排、注意事项……（最长 2000 字，会参与发布前的合规检测）"
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="flex flex-wrap items-center justify-between gap-space-xs pt-1">
            <div className="flex items-center gap-space-xs font-body-sm text-body-sm text-on-surface-variant">
              <span className="material-symbols-outlined text-[15px] text-tertiary">
                check
              </span>
              <span>
                发布前会过文本合规检测（规则层 + 语义层）· {description.length}
                /2000
              </span>
            </div>
            <button
              type="button"
              onClick={onGenerateCopy}
              disabled={copyBusy}
              className="font-label-sm text-label-sm text-secondary hover:underline disabled:opacity-60"
            >
              重新生成
            </button>
          </div>
        </div>
      </div>

      {/* 标签 / 联系方式（短，两列）；场地 / 装备 / 集合特征（长，独占整行，
          placeholder 不允许被截断） */}
      <div className="grid grid-cols-1 items-start gap-x-4 gap-y-6 md:grid-cols-2">
        <div className="relative flex min-w-0 flex-col gap-space-xs">
          <FieldLabel label="活动标签" hint="逗号分隔，最多 10 个" />
          <input
            className={inputClass}
            value={tagsInput}
            placeholder="例如：羽毛球、新手、周末"
            onChange={(e) => setTagsInput(e.target.value)}
          />
        </div>
        <div className="relative flex min-w-0 flex-col gap-space-xs">
          <FieldLabel
            label="团长联系方式"
            required
            hint="仅该活动的报名者可见"
          />
          <div className="relative min-w-0">
            <input
              id="field-hostContactPhone"
              className={errors.hostContactPhone ? inputErrorClass : inputClass}
              value={hostContactPhone}
              inputMode="numeric"
              maxLength={11}
              placeholder="领队的手机号"
              onChange={(e) => {
                setHostContactPhone(e.target.value);
                revalidate(
                  "hostContactPhone",
                  phoneFormatErrorOf(e.target.value),
                );
              }}
              onBlur={onPhoneBlur}
            />
            <FieldError
              field="hostContactPhone"
              message={errors.hostContactPhone}
            />
          </div>
        </div>
        <div className="relative flex min-w-0 flex-col gap-space-xs md:col-span-full">
          <FieldLabel label="场地设施说明" />
          <input
            className={inputClass}
            value={venueNotes}
            maxLength={200}
            placeholder="例如：配备中央空调、淋浴更衣室及地下停车场"
            onChange={(e) => setVenueNotes(e.target.value)}
          />
        </div>
        <div className="relative flex min-w-0 flex-col gap-space-xs md:col-span-full">
          <FieldLabel label="装备清单" />
          <input
            className={inputClass}
            value={equipmentNotes}
            maxLength={200}
            placeholder="例如：需自备球拍；官方提供羽毛球与创口贴"
            onChange={(e) => setEquipmentNotes(e.target.value)}
          />
        </div>
        {/* ⚠️ 稿上叫「暗号集合」—— 暗号机制已在 0006b 整套删除，这里叫「集合特征」 */}
        <div className="relative flex min-w-0 flex-col gap-space-xs md:col-span-full">
          <FieldLabel label="集合特征" tooltip="线下相认的依据" />
          <input
            className={inputClass}
            value={meetingFeature}
            maxLength={200}
            placeholder="例如：穿蓝色冲锋衣，在 3 号场门口等"
            onChange={(e) => setMeetingFeature(e.target.value)}
          />
        </div>
      </div>

      {/* 8. Action Footer（稿 04 —— 「预览小程序端卡片」不画） */}
      <div className="flex flex-wrap items-center justify-between gap-space-sm border-t border-surface-container-low pt-space-md">
        <div className="flex items-center gap-space-xs">
          <button
            type="button"
            disabled={submitting !== null || noOfficialHost}
            onClick={() => void submit("draft")}
            className="rounded-DEFAULT border border-slate-300 bg-white px-space-md py-2.5 font-label-md text-label-md text-on-surface transition-colors hover:bg-surface-container-low disabled:opacity-60"
          >
            {submitting === "draft" ? "保存中…" : "暂存为草稿模板"}
          </button>
        </div>
        <button
          type="button"
          disabled={submitting !== null || noOfficialHost}
          onClick={() => void submit("open")}
          className="flex items-center gap-space-xs rounded-DEFAULT bg-gradient-to-r from-primary to-secondary px-space-xl py-2.5 font-label-lg text-label-lg text-on-primary transition-all hover:shadow-lg hover:brightness-105 active:scale-95 disabled:opacity-60"
        >
          <span className="material-symbols-outlined text-[20px]">
            rocket_launch
          </span>
          {submitting === "open" ? "发布中…" : "立即发布上线官方局"}
        </button>
      </div>

      {/* 发布确认 —— 浮层 z-[60]，符合布局规范 §3（浮层 ≥ z-50） */}
      <ConfirmDialog
        open={confirmOpen}
        title="确认发布这条官方局？"
        description="发布后它会立刻出现在 C 端广场与检索结果里，并带官方认证标记。如需撤回，可以到「活动审核与风控」页强制下架。"
        confirmLabel="确认发布"
        busy={submitting === "open"}
        error={submitError}
        onConfirm={() => void submit("open")}
        onCancel={() => {
          setConfirmOpen(false);
          setSubmitError("");
        }}
      />
    </div>
  );
}
