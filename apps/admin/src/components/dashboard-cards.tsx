/**
 * 看板 KPI 卡（设计稿 B02 Section 1 · UI 收口 2026-12-18）。
 *
 * ⚠️ **只显示契约里有的数据**：
 * - 设计稿 KPI 4 右下角的「敏感拦截 N 次」**没有落库**（被拦的活动压根不建行）
 *   → 那一项**不显示**，不编数字；
 * - 设计稿的「通道健康度」需要每通道的独立聚合，契约里没有 → 不显示。
 *
 * 其余子项全部接真实聚合（`GET /admin/dashboard`）：
 * 环比昨日 / 本周发布量 / 成局率 / 官方种子局 / 平均延迟 / 静默降级率 / 信用纠偏单数。
 *
 * ⚠️ **类型来自 `packages/shared`**（0011）—— 此前这个接口在本地手写了一份
 * （`DashboardStats`），是「跨端字段只在 shared 定义」这条约定的破口。
 * 手写的那份只声明了 11 个标量，后端加字段时**编译不报错** ——
 * 页面照旧按旧字段渲染，看起来正常，实际是漏了新的聚合。
 *
 * ## 版式约定（用户 2026-12-18 要求，别改回去）
 *
 * 1. **四卡等高、底部区域同一条基线** —— 同一行 grid 拉满 + `h-full`，
 *    底部指标区统一 `min-h` 高度，内容都贴底对齐；
 * 2. **标题永不截断**：中文主标题完整显示；英文副标是装饰，
 *    放不下时（窄屏）**整个隐掉**而不是截一半（`min-[1440px]:inline`）；
 *    完整中英文挂在 `title` 上，悬停能看全；
 * 3. **同一张卡里「环比」只出现一次** —— 百分比和绝对值是同一个环比，
 *    两个都画就是重复（用户 2026-12-18 指出）；
 * 4. **底部指标一行**（`whitespace-nowrap`）—— 「平均延迟」「静默降级」
 *    曾经被压成「平均延 迟:」这样的三字换行，看着像坏了。
 *    窄屏时**整块换行**（`flex-wrap`），也不把词拆开。
 */
import type { AdminDashboard } from "@citybuddy/shared";

/** 静默降级的目标线（设计稿：降级率应 < 10%）。 */
const DEGRADE_TARGET = 10;

/** KPI 卡的「涨跌」小标。 */
interface KpiTrend {
  text: string;
  /** 涨绿跌红 */
  className: string;
  /** 可选的 Material Symbols 图标名 */
  icon?: string;
}

function KpiCard({
  caption,
  captionEn,
  value,
  unit,
  valueClass = "text-on-surface",
  icon,
  iconClass,
  trend,
  footer,
}: {
  /** 中文主标题（**完整显示，永不截断**） */
  caption: string;
  /** 英文副标（装饰；窄屏放不下就整体隐掉） */
  captionEn: string;
  value: string | number;
  unit?: string;
  /** 主数字的颜色（KPI 4 是待办数，用 error 色） */
  valueClass?: string;
  icon: string;
  iconClass: string;
  trend?: KpiTrend;
  /** 卡片底部的一行小指标 */
  footer?: React.ReactNode;
}) {
  return (
    <div className="flex h-full min-h-[150px] flex-col justify-between rounded-DEFAULT border border-outline-variant/50 bg-surface-container-lowest p-space-lg shadow-sm transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-space-sm">
        <div className="min-w-0">
          <span
            className="block truncate whitespace-nowrap text-on-surface-variant"
            title={`${caption} · ${captionEn}`}
          >
            <span className="font-label-md text-label-md uppercase">
              {caption}
            </span>{" "}
            {/* ⚠️ 英文副标只在**放得下**时出现（≥1440px 视口）：
                窄屏下它会被截成「AI 检索召回与降级 · VECTOR HEA…」——
                宁可整体不显示，也不显示一半。 */}
            <span className="hidden font-label-sm text-label-sm uppercase min-[1440px]:inline">
              · {captionEn}
            </span>
          </span>
          <div className="mt-space-xs flex items-baseline gap-1">
            <span
              className={`font-display-stat text-display-stat ${valueClass}`}
            >
              {value}
            </span>
            {unit ? (
              <span className="font-body-sm text-body-sm text-on-surface-variant">
                {unit}
              </span>
            ) : null}
          </div>
          {/* 涨跌小标**单独一行**（用户 2026-12-18 给的参照图：
              主数字一行 → 涨跌一行 → 底部指标一行，三层各归各的） */}
          {trend ? (
            <div
              className={`mt-1 flex items-center gap-1 font-label-md text-label-md font-bold ${trend.className}`}
            >
              {trend.icon ? (
                <span className="material-symbols-outlined text-[14px]">
                  {trend.icon}
                </span>
              ) : null}
              {trend.text}
            </div>
          ) : null}
        </div>
        {/* 浅色圆形图标徽章（右上角） */}
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${iconClass}`}
        >
          <span className="material-symbols-outlined text-[20px]">{icon}</span>
        </div>
      </div>
      {/* ⚠️ 底部指标区：**统一高度**（`min-h`）+ 贴底对齐 ——
          四张卡的底部内容在同一条基线上，不会一张高一张矮。 */}
      {footer ? (
        <div className="mt-space-md flex min-h-[44px] items-end gap-x-4 pt-space-xs">
          {footer}
        </div>
      ) : null}
    </div>
  );
}

/** 卡片底部的小指标块（设计稿 KPI 2 的「成局率 / 官方种子局」样式）。 */
function SubStat({
  label,
  value,
  className = "text-primary",
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className="rounded-DEFAULT bg-surface-container-low px-space-sm py-1.5">
      <span className="block font-label-sm text-label-sm text-on-surface-variant">
        {label}
      </span>
      <span className={`font-label-md text-label-md font-bold ${className}`}>
        {value}
      </span>
    </div>
  );
}

/**
 * 底部一行小指标的通用外壳。
 *
 * ⚠️ `flex-wrap` + 每项 `whitespace-nowrap`：窄屏时**整块换行**，
 * 但「平均延迟: 820ms」这种词组**永远不会被拆成三行**。
 */
function FooterRow({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-body-sm text-body-sm text-on-surface-variant">
      {children}
    </div>
  );
}

export function DashboardCards({ stats }: { stats: AdminDashboard }) {
  // 环比昨日：昨日为 0 时不显示百分比（除零没意义）
  const dauDelta = stats.dau - stats.dauYesterday;
  const dauDeltaPct =
    stats.dauYesterday > 0
      ? Math.round((dauDelta / stats.dauYesterday) * 1000) / 10
      : null;
  // ⚠️ **静默降级超过目标线 → 警示色 + 标「异常」**（用户 2026-12-18）——
  // 100% 的降级率还画成绿色正常态，是在骗人。
  const degradeAbnormal = stats.aiDegradeRate >= DEGRADE_TARGET;

  return (
    <section className="grid grid-cols-1 gap-space-lg sm:grid-cols-2 xl:grid-cols-4">
      {/* KPI 1：平台活跃
          ⚠️ 排版按**设计稿最开始的排法**（用户 2026-12-18）：
          百分比小标贴在主数字右边，底部是「较昨日 / -2 用户」两层。 */}
      <KpiCard
        caption="平台活跃"
        captionEn="Daily Active"
        value={stats.dau.toLocaleString("en-US")}
        icon="group"
        iconClass="bg-primary-fixed text-primary"
        trend={
          dauDeltaPct === null
            ? undefined
            : {
                text: `${dauDeltaPct >= 0 ? "+" : ""}${dauDeltaPct}%`,
                className:
                  dauDeltaPct >= 0 ? "text-tertiary-container" : "text-error",
                icon: dauDeltaPct >= 0 ? "trending_up" : "trending_down",
              }
        }
        footer={
          /* ⚠️ 底部一行：标签 + 数值**并排**（用户 2026-12-18 的参照图），
             涨跌百分比在上面的独立一行，不在这里重复。 */
          <FooterRow>
            <span className="whitespace-nowrap">较昨日</span>
            <span
              className={`whitespace-nowrap font-label-md text-label-md font-semibold ${
                dauDelta >= 0 ? "text-tertiary-container" : "text-error"
              }`}
            >
              {dauDelta >= 0 ? "+" : ""}
              {dauDelta.toLocaleString("en-US")} 用户
            </span>
          </FooterRow>
        }
      />

      {/* KPI 2：本周活动发布量
          ⚠️ 两个灰子块**统一样式**（同圆角 / 同内距 / 同字号），别一个胖一个瘦。 */}
      <KpiCard
        caption="本周活动发布量"
        captionEn="Events"
        value={stats.publishedThisWeek.toLocaleString("en-US")}
        unit="局"
        icon="celebration"
        iconClass="bg-secondary-fixed text-secondary"
        footer={
          <div className="grid w-full grid-cols-2 gap-x-4 gap-y-1">
            <SubStat label="成局率 (≥3人)" value={`${stats.formedRate}%`} />
            <SubStat
              label="官方种子局"
              value={`${stats.officialSeedCount} 场`}
              className="text-secondary"
            />
          </div>
        }
      />

      {/* KPI 3：AI 检索召回与降级
          ⚠️ 主数字必须**写明是什么指标**（"0%" 单独一个数没人看得懂）。 */}
      <KpiCard
        caption="AI 检索召回与降级"
        captionEn="Vector Health"
        value={`${stats.aiMatchSuccessRate}%`}
        unit="匹配成功率"
        icon="neurology"
        iconClass="bg-surface-container-high text-primary"
        trend={{
          text: stats.aiMatchSuccessRate >= 90 ? "稳定" : "波动",
          className:
            stats.aiMatchSuccessRate >= 90
              ? "text-tertiary-container"
              : "text-error",
        }}
        footer={
          <FooterRow>
            <span className="whitespace-nowrap">
              平均延迟:{" "}
              <strong className="font-label-md text-label-md font-semibold text-on-surface">
                {stats.avgLatencyMs}ms
              </strong>
            </span>
            <span className="whitespace-nowrap">
              静默降级:{" "}
              <strong
                className={`font-label-md text-label-md font-semibold ${
                  degradeAbnormal ? "text-error" : "text-tertiary-container"
                }`}
              >
                {stats.aiDegradeRate}%
              </strong>{" "}
              {degradeAbnormal ? (
                <span className="text-error">异常</span>
              ) : (
                <span className="font-normal">(&lt;{DEGRADE_TARGET}%)</span>
              )}
            </span>
          </FooterRow>
        }
      />

      {/* KPI 4：待审核举报
          ⚠️ 标题**跟内容同一个口径**：`pendingReports` 数的是
          **待处理举报**（`Report.status = PENDING`），不是活动 ——
          标题写「风控与审核待办」、内容写「N 条待审核举报」是**两回事**，
          用户 2026-12-18 指出过这个不一致。口径统一成「待审核举报」。
          ⚠️ 也**不再出现「争议工单 / 申诉流」** —— 那条线已被 Owner 2026-12-13
          永久砍掉（产品域模型里没有「申诉」实体），文案不许把它带回来。 */}
      <KpiCard
        caption="待审核举报"
        captionEn="Pending Reports"
        value={stats.pendingReports.toLocaleString("en-US")}
        unit="条"
        valueClass="text-error"
        icon="gavel"
        iconClass="bg-error-container text-on-error-container"
        footer={
          <FooterRow>
            {/* ⚠️ 「敏感拦截 N 次」**不显示** —— 拦截没有落库，无可数记录，不编数字 */}
            <span className="whitespace-nowrap">
              信用纠偏:{" "}
              <strong className="font-label-md text-label-md font-semibold text-on-secondary-fixed-variant">
                {stats.creditAdjustments}单
              </strong>
            </span>
          </FooterRow>
        }
      />
    </section>
  );
}
