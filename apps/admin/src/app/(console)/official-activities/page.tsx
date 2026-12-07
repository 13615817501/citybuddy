import Link from "next/link";
import { redirect } from "next/navigation";
import type { AdministrativeDivision, OfficialHost } from "@citybuddy/shared";
import { apiFetch, ApiError } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { ACTIVITY_STATUS_LABELS, labelOf } from "@/lib/labels";
import { ErrorBanner } from "@/components/error-banner";
import { OfficialActivityForm } from "./publish-form";
import { PublishDraftButton } from "./publish-draft-button";
import { RefreshButton } from "./refresh-button";

/**
 * 官方种子活动发布（设计稿 B04）。
 *
 * 左栏（60%）= 发布表单，右栏（40%）= 官方种子池的真实运行数据。
 * 栅格、卡片圆角（`rounded-lg` 在 B 端 = 2rem）、配色、封面图、进度条
 * **全部照抄设计稿的类名** —— admin 的 tailwind config 就是设计稿内嵌的那套 token。
 *
 * ## 与设计稿的差异：只砍「会编数字 / 假装有不存在能力」的那一类
 * （用户 2026-12-07 拍板：第三类不画，其余 1:1）
 *
 * 右栏稿上画了三项数字 + 一个环形健康度，库里只算得出两项：
 * - ✅ 进行中官方局、今日新增官方局
 * - ❌ 平均满员耗时 4.2h / 提速 34% —— 库里只有 `enrolledCount` 当前值，**没有满员时刻**
 * - ❌ 带动真实新用户 68 人 / 占新增 52% —— **没有注册来源归因链路**
 * - ❌ 成局转化健康度 88% / 目标 80% / 履约报到率 98.2% —— **没有目标值配置，也没有健康度定义**
 *
 * 三项 → 两项后网格从 `grid-cols-3` 收成 `grid-cols-2`；环形图那一格换成
 * **同结构的「统计口径」说明块**（保留 `rounded-DEFAULT bg-surface-container p-space-sm`
 * + 左侧 12×12 圆形 + 右侧标题/副文案的版式，只把假数字换成真口径）。
 *
 * 同样不画：报名者头像墙（B 端没有读报名名单的端点）、「导出群名单」
 * （撞 PRD 合规红线，平台没有「群」的概念）、「置顶权重」「管理搭子」「归档」「批量管理」、
 * CSV 批量导入卡片。
 *
 * ⚠️ 顶部横幅右侧那两颗状态灯**不是装饰**：左边那句是如实的合规口径，
 * 右边的「禁词拦截器」数字来自 `/admin/sensitive-words` 里**真实启用**的词条数。
 *
 * ⚠️ 布局遵循 `harness/conventions/b-end-layout.md`：页面级自然滚动（body 唯一滚动条），
 * 不写 `h-screen`、不写嵌套 `overflow-y-auto`；浮层（确认弹窗）z-[60] ≥ z-50。
 */

interface OfficialActivityRow {
  id: string;
  title: string;
  status: string;
  category: string;
  coverUrl: string | null;
  city: string | null;
  district: string | null;
  address: string | null;
  scheduledAt: string;
  capacity: number;
  enrolledCount: number;
  isOfficial: boolean;
  createdAt: string;
  host: { nickname: string; isOfficialHost: boolean };
}

interface Stats {
  ongoingOfficial: number;
  todayNewOfficial: number;
}

interface SensitiveWordRow {
  id: string;
  word: string;
  enabled: boolean;
}

const CATEGORY_LABELS: Record<string, string> = {
  SPORTS: "运动",
  FOOD: "美食",
  OUTDOOR: "户外",
  CULTURE: "文化",
  BOARDGAME: "桌游",
  STUDY: "学习",
  OTHER: "其他",
};

/**
 * 监控卡的视觉皮肤 —— **全部由真实字段推出来**，不引入稿上那种拍脑袋的「热度」。
 *
 * 稿上用「即将成局 / 报名中 / 已满员成局」三种角标区分卡片状态，这三种在本项目里
 * 都能算：草稿、满员（`enrolledCount >= capacity`）、招募过半（≥60%）、其余报名中。
 */
interface CardSkin {
  /** 封面图左上角的角标 */
  corner: string;
  cornerClass: string;
  /** 卡片容器 */
  cardClass: string;
  /** 封面图（已满员/已结束的要褪色，与稿一致） */
  imgClass: string;
  /** 进度条填充 */
  barClass: string;
  /** 进度数字与百分比的颜色 */
  accentClass: string;
  /** 底部那行左侧的说明 */
  footnote: string;
}

function skinOf(row: OfficialActivityRow): CardSkin {
  const percent =
    row.capacity > 0
      ? Math.min(100, Math.round((row.enrolledCount / row.capacity) * 100))
      : 0;
  const isFull = row.capacity > 0 && row.enrolledCount >= row.capacity;
  const live =
    "relative overflow-hidden rounded-DEFAULT bg-surface p-space-md shadow-sm transition-all duration-200 hover:shadow-md";
  const muted =
    "relative overflow-hidden rounded-DEFAULT bg-surface-container-low p-space-md opacity-85";

  if (row.status === "DRAFT") {
    return {
      corner: "草稿",
      cornerClass:
        "bg-surface-container-highest text-on-surface-variant font-label-sm text-[10px]",
      cardClass: muted,
      imgClass: "grayscale",
      barClass: "bg-surface-container-highest",
      accentClass: "text-on-surface-variant",
      footnote: "草稿未公开 · C 端看不到，还无人能报名",
    };
  }
  if (isFull || row.status === "FULL") {
    return {
      corner: "已满员成局",
      cornerClass:
        "bg-inverse-surface text-inverse-on-surface font-label-sm text-[10px]",
      cardClass: muted,
      imgClass: "grayscale contrast-125",
      barClass: "bg-tertiary",
      accentClass: "text-tertiary",
      footnote: `${row.enrolledCount} / ${row.capacity} 人已满，不再接受报名`,
    };
  }
  if (["COMPLETED", "CANCELLED", "OFFLINE"].includes(row.status)) {
    return {
      corner: labelOf(ACTIVITY_STATUS_LABELS, row.status),
      cornerClass:
        "bg-surface-container-highest text-on-surface-variant font-label-sm text-[10px]",
      cardClass: muted,
      imgClass: "grayscale",
      barClass: "bg-outline-variant",
      accentClass: "text-on-surface-variant",
      footnote: `${labelOf(ACTIVITY_STATUS_LABELS, row.status)} · ${percent}% 招募`,
    };
  }
  if (percent >= 60) {
    return {
      corner: "即将成局",
      cornerClass: "bg-tertiary text-on-tertiary font-label-sm text-[10px]",
      cardClass: live,
      imgClass: "",
      barClass: "bg-gradient-to-r from-primary to-secondary",
      accentClass: "text-primary",
      footnote: `还差 ${Math.max(0, row.capacity - row.enrolledCount)} 人成局`,
    };
  }
  return {
    corner: "报名中",
    cornerClass: "bg-secondary text-on-secondary font-label-sm text-[10px]",
    cardClass: live,
    imgClass: "",
    barClass: "bg-secondary",
    accentClass: "text-secondary",
    footnote: `还差 ${Math.max(0, row.capacity - row.enrolledCount)} 人成局`,
  };
}

/** 封面图 —— 加载失败落到图标，不留破图（与 `activities/cover-thumb.tsx` 同一条规矩）。 */
function MonitorCover({ url, alt }: { url: string | null; alt: string }) {
  if (!url) {
    return (
      <span className="flex h-full w-full items-center justify-center bg-surface-container-high text-on-surface-variant">
        <span className="material-symbols-outlined text-[24px]">image</span>
      </span>
    );
  }
  // Server Component 里不能用 onError → 失败时浏览器会显示破图占位，
  // 但 `alt` 会兜住语义；这里宁可留空 alt 也不写假描述。
  return <img src={url} alt={alt} className="h-full w-full object-cover" />;
}

/** 取数失败不白屏：返回占位值 + 一个 failed 标记，页面上明确说「这些数字不是真的」。 */
async function safe<T>(
  run: () => Promise<T>,
  fallback: T,
): Promise<{ value: T; failed: boolean }> {
  try {
    return { value: await run(), failed: false };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/login");
    return { value: fallback, failed: true };
  }
}

export default async function OfficialActivitiesPage() {
  const [hosts, rows, stats, divisions, words] = await Promise.all([
    safe(() => apiFetch<OfficialHost[]>(adminPaths.officialHosts), []),
    safe(
      () =>
        apiFetch<OfficialActivityRow[]>(
          `${adminPaths.activities}?isOfficial=true`,
        ),
      [],
    ),
    safe(() => apiFetch<Stats>(adminPaths.officialActivityStats), {
      ongoingOfficial: 0,
      todayNewOfficial: 0,
    }),
    safe(() => apiFetch<AdministrativeDivision[]>(adminPaths.geoDistricts), []),
    safe(
      () => apiFetch<SensitiveWordRow[]>(adminPaths.sensitiveWords),
      [] as SensitiveWordRow[],
    ),
  ]);

  const listFailed = rows.failed || hosts.failed;
  const enabledWords = words.failed
    ? null
    : words.value.filter((w) => w.enabled).length;

  return (
    <>
      {/* 顶部横幅（稿 04 Top Operational Banner） */}
      <div className="relative overflow-hidden rounded-lg bg-gradient-to-r from-primary-container via-primary to-secondary p-space-lg text-on-primary shadow-xl">
        <div className="relative z-10 flex flex-col items-start justify-between gap-space-md md:flex-row md:items-center">
          <div className="flex items-center gap-space-md">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-DEFAULT bg-surface-container-lowest/15 text-on-primary backdrop-blur-md">
              <span
                className="material-symbols-outlined text-[28px]"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                local_fire_department
              </span>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-space-xs">
                <span className="font-headline-lg text-headline-lg tracking-tight">
                  官方冷启动种子局工作台
                </span>
                <span className="rounded-full bg-tertiary-fixed px-space-xs py-0.5 font-label-sm text-label-sm text-on-tertiary-fixed">
                  PRD §4.2 运营中枢
                </span>
              </div>
              <p className="mt-0.5 font-body-sm text-body-sm text-on-primary-container opacity-90">
                以官方高信誉身份发包官方局，带动真实用户破冰组队，提升冷启动期首页成局率与广场稠密度。
              </p>
            </div>
          </div>
          {/* 稿上这两颗灯是装饰（「pgvector: Ready」并没有探测）——
              这里换成真能核实的两句：合规口径 + 敏感词库真实启用条数 */}
          <div className="flex shrink-0 flex-wrap items-center gap-space-sm rounded-full bg-surface-container-lowest/10 px-space-md py-space-xs backdrop-blur-md">
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 animate-ping rounded-full bg-tertiary-fixed" />
              <span className="font-label-sm text-label-sm text-tertiary-fixed">
                官方内容与用户内容走同一套合规检测，不豁免
              </span>
            </div>
            <div className="h-3 w-px bg-white/20" />
            <span className="font-label-sm text-label-sm text-on-primary-container">
              {enabledWords === null
                ? "禁词拦截器：词库读取失败"
                : `禁词拦截器：${enabledWords} 个启用词`}
            </span>
          </div>
        </div>
      </div>

      {stats.failed ? (
        <ErrorBanner message="官方种子池统计加载失败 —— 下面的数字是占位 0，不是「今天真没有」。" />
      ) : null}
      {listFailed ? (
        <ErrorBanner message="官方局列表或官方身份加载失败 —— 下面是空列表，不是「没有官方局」。" />
      ) : null}

      {/* 主工作区（稿 04 Main 2-Column Split Workspace） */}
      <div className="grid grid-cols-1 items-start gap-space-xl lg:grid-cols-12">
        {/* 左栏：发布表单（60%） */}
        <div className="flex flex-col gap-space-lg lg:col-span-7">
          <OfficialActivityForm
            officialHosts={hosts.value}
            divisions={divisions.value}
          />
        </div>

        {/* 右栏：种子池实时监控（40%） */}
        <div className="flex flex-col gap-space-lg lg:col-span-5">
          {/* Top Metrics Dashboard（稿 04） */}
          <div className="flex flex-col gap-space-md rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-space-xs">
                <div className="h-6 w-2.5 rounded-full bg-secondary" />
                <h3 className="font-headline-sm text-headline-sm text-on-surface">
                  官方种子池运行大盘
                </h3>
              </div>
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                实时计算中
              </span>
            </div>

            {/* 稿上是 3 格 —— 第 2、3 格（平均满员耗时 / 带动新用户）库里算不出来，
                按红线不画，剩下两格用 grid-cols-2 铺满同一行 */}
            <div className="grid grid-cols-2 gap-space-xs">
              <div className="flex flex-col rounded-DEFAULT bg-surface-container-low p-space-sm">
                <span className="font-body-sm text-body-sm text-on-surface-variant">
                  进行中官方局
                </span>
                <span className="mt-1 font-display-stat text-display-stat text-primary">
                  {stats.value.ongoingOfficial}
                  <span className="ml-0.5 text-body-sm font-normal text-on-surface-variant">
                    场
                  </span>
                </span>
                <span className="mt-1 flex items-center gap-0.5 font-label-sm text-label-sm text-tertiary">
                  <span className="material-symbols-outlined text-[12px]">
                    trending_up
                  </span>
                  +{stats.value.todayNewOfficial} 今日新增
                </span>
              </div>
              <div className="flex flex-col rounded-DEFAULT bg-surface-container-low p-space-sm">
                <span className="font-body-sm text-body-sm text-on-surface-variant">
                  今日新增官方局
                </span>
                <span className="mt-1 font-display-stat text-display-stat text-secondary">
                  {stats.value.todayNewOfficial}
                  <span className="ml-0.5 text-body-sm font-normal text-on-surface-variant">
                    场
                  </span>
                </span>
                <span className="mt-1 flex items-center gap-0.5 font-label-sm text-label-sm text-tertiary">
                  <span className="material-symbols-outlined text-[12px]">
                    schedule
                  </span>
                  东八区 00:00 起算
                </span>
              </div>
            </div>

            {/* 稿上这一格是「成局转化健康度 88%」环形图 —— 没有健康度定义也没有目标值，
                不编数字；版式照留，内容换成真实的统计口径说明 */}
            <div className="flex items-center gap-space-md rounded-DEFAULT bg-surface-container p-space-sm">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-on-surface-variant">
                <span className="material-symbols-outlined text-[22px]">
                  query_stats
                </span>
              </div>
              <div className="flex min-w-0 flex-col">
                <div className="flex items-center justify-between gap-space-sm">
                  <span className="font-label-md text-label-md font-semibold text-on-surface">
                    统计口径
                  </span>
                  <span className="shrink-0 font-label-sm text-label-sm text-tertiary">
                    与运营看板一致
                  </span>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  「进行中」=
                  报名中或已满员、且尚未到结束时间；「今日新增」按东八区 00:00
                  起算（不是 UTC 日界）。
                </p>
              </div>
            </div>
          </div>

          {/* Seed Activities List & Live Recruitment Monitor（稿 04） */}
          <div className="flex flex-col gap-space-md rounded-lg bg-surface-container-lowest p-space-lg shadow-sm">
            <div className="flex items-center justify-between gap-space-sm">
              <div className="flex min-w-0 items-center gap-space-xs">
                <span className="truncate font-headline-sm text-headline-sm text-on-surface">
                  成局招募实时监控
                </span>
                <span className="shrink-0 rounded-full bg-primary-fixed px-2 py-0.5 font-label-sm text-label-sm text-on-primary-fixed">
                  {rows.failed ? "—" : `${rows.value.length} 场官方活动`}
                </span>
              </div>
              {/* 稿上右边的「批量管理」没有对应端点 → 不画；刷新是真能刷新的 */}
              <RefreshButton />
            </div>

            {!rows.failed && rows.value.length === 0 ? (
              <p className="rounded-DEFAULT bg-surface-container-low px-space-md py-space-lg text-center font-body-sm text-body-sm text-on-surface-variant">
                暂无官方局 —— 用左侧表单发布第一条。
              </p>
            ) : (
              <div className="flex flex-col gap-space-md">
                {rows.value.map((row) => {
                  const skin = skinOf(row);
                  const isDraft = row.status === "DRAFT";
                  // 草稿还没公开，`enrolledCount` 一律按 0 展示（不会有报名）
                  const enrolled = isDraft ? 0 : row.enrolledCount;
                  const percent =
                    row.capacity > 0
                      ? Math.min(
                          100,
                          Math.round((enrolled / row.capacity) * 100),
                        )
                      : 0;
                  const place = [row.city, row.district, row.address]
                    .filter(Boolean)
                    .join(" ");
                  return (
                    <div key={row.id} className={skin.cardClass}>
                      <div className="flex gap-space-md">
                        <div
                          className={`relative h-24 w-24 shrink-0 overflow-hidden rounded-DEFAULT ${skin.imgClass}`}
                        >
                          <MonitorCover url={row.coverUrl} alt="" />
                          <span
                            className={`absolute left-1 top-1 rounded-full px-1.5 py-0.5 ${skin.cornerClass}`}
                          >
                            {skin.corner}
                          </span>
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col justify-between">
                          <div>
                            <div className="flex items-center justify-between gap-space-sm">
                              <span className="shrink-0 rounded-full bg-primary-fixed px-1.5 py-0.5 font-label-sm text-[10px] text-on-primary-fixed">
                                官方认证
                              </span>
                              <span className="truncate font-body-sm text-body-sm text-on-surface-variant">
                                {new Date(row.scheduledAt).toLocaleString(
                                  "zh-CN",
                                )}
                              </span>
                            </div>
                            <h4 className="mt-1 truncate font-label-lg text-label-lg text-on-surface">
                              {row.title}
                            </h4>
                            <p className="mt-0.5 truncate font-body-sm text-body-sm text-on-surface-variant">
                              {place || "尚未填写地点"}
                            </p>
                          </div>

                          {/* 招募进度 —— `enrolledCount` 与 `capacity` 都是契约里的真实字段 */}
                          <div className="mt-2 flex flex-col gap-1">
                            <div className="flex items-center justify-between font-label-sm text-label-sm">
                              <span className="text-on-surface-variant">
                                招募进度{" "}
                                <strong
                                  className={`font-bold ${skin.accentClass}`}
                                >
                                  {enrolled} / {row.capacity}
                                </strong>{" "}
                                人
                                {isDraft
                                  ? "（草稿）"
                                  : enrolled >= row.capacity && row.capacity > 0
                                    ? "（已满）"
                                    : `（还差 ${Math.max(0, row.capacity - enrolled)} 人）`}
                              </span>
                              <span className={`font-bold ${skin.accentClass}`}>
                                {percent}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container-high">
                              <div
                                className={`h-full rounded-full ${skin.barClass}`}
                                style={{ width: `${percent}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Bottom Micro Tools（稿 04）——
                          头像墙不画（B 端没有读报名名单的端点）、
                          「导出群名单」「置顶权重」「管理搭子」「归档」不画（没有对应端点，
                          且导出群名单撞 PRD 合规红线） */}
                      <div className="mt-space-sm flex items-center justify-between gap-space-sm pt-space-sm">
                        <span className="truncate font-body-sm text-body-sm text-on-surface-variant">
                          {labelOf(CATEGORY_LABELS, row.category)} ·{" "}
                          {skin.footnote}
                        </span>
                        {isDraft ? (
                          <PublishDraftButton id={row.id} title={row.title} />
                        ) : (
                          <Link
                            href={`/activities?status=${encodeURIComponent(row.status)}`}
                            className="flex shrink-0 items-center gap-1 rounded-DEFAULT bg-surface-container-high px-space-xs py-1 font-label-sm text-label-sm text-on-surface transition-colors hover:bg-surface-container-highest"
                          >
                            <span className="material-symbols-outlined text-[14px]">
                              fact_check
                            </span>
                            <span>去审核页</span>
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
