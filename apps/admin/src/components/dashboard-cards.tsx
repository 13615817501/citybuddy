/**
 * 看板 KPI 卡（设计稿 B02 Section 1）。
 *
 * ⚠️ **只显示契约里有的数据**：
 * - 设计稿 KPI 4 右下角的「敏感拦截 N 次」**没有落库**（被拦的活动压根不建行）
 *   → 那一项**不显示**，不编数字；
 * - 设计稿的趋势大图 / 品类环图需要 30 天聚合与分布查询，
 *   契约里没有 → 本轮不画（`0010a` / `0007c` 的范围）。
 *
 * 其余子项全部接真实聚合（`GET /admin/dashboard`）：
 * 环比昨日 / 本周发布量 / 成局率 / 官方种子局 / 平均延迟 / 静默降级率 / 信用纠偏单数。
 */

export interface DashboardStats {
  /** 当日有匹配行为的用户数 */
  dau: number;
  /** 昨日同期（环比用） */
  dauYesterday: number;
  /** 今日发布活动数 */
  publishedToday: number;
  /** 本周发布活动数（设计稿 KPI 2 口径） */
  publishedThisWeek: number;
  /** 成局率（报名 ≥3 人的活动占比，%） */
  formedRate: number;
  /** 官方种子局数（本周） */
  officialSeedCount: number;
  /** AI 匹配成功率（%） */
  aiMatchSuccessRate: number;
  /** AI 降级率（%） */
  aiDegradeRate: number;
  /** 平均延迟（毫秒） */
  avgLatencyMs: number;
  /** 待处理举报数 */
  pendingReports: number;
  /** 今日信用纠偏单数 */
  creditAdjustments: number;
}

function KpiCard({
  caption,
  value,
  unit,
  icon,
  iconClass,
  trend,
  children,
}: {
  caption: string;
  value: string | number;
  unit?: string;
  icon: string;
  iconClass: string;
  trend?: { text: string; className: string };
  children?: React.ReactNode;
}) {
  return (
    <div className="group relative flex flex-col justify-between overflow-hidden rounded-DEFAULT bg-surface-container-lowest p-space-lg shadow-sm transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between">
        <div>
          <span className="block font-label-sm text-label-sm tracking-wider text-on-surface-variant uppercase">
            {caption}
          </span>
          <div className="mt-space-xs flex items-baseline gap-space-xs">
            <span className="font-display-stat text-display-stat text-on-surface">
              {value}
            </span>
            {unit ? (
              <span className="font-label-md text-label-md text-on-surface-variant">
                {unit}
              </span>
            ) : null}
            {trend ? (
              <span
                className={`flex items-center font-label-sm text-label-sm font-bold ${trend.className}`}
              >
                {trend.text}
              </span>
            ) : null}
          </div>
        </div>
        <div
          className={`flex h-10 w-10 items-center justify-center rounded-full ${iconClass}`}
        >
          <span className="material-symbols-outlined text-[20px]">{icon}</span>
        </div>
      </div>
      {children ? (
        <div className="mt-space-md flex items-end justify-between pt-space-xs">
          {children}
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

export function DashboardCards({ stats }: { stats: DashboardStats }) {
  // 环比昨日：昨日为 0 时不显示百分比（除零没意义）
  const dauDelta = stats.dau - stats.dauYesterday;
  const dauDeltaPct =
    stats.dauYesterday > 0
      ? Math.round((dauDelta / stats.dauYesterday) * 1000) / 10
      : null;

  return (
    <section className="grid grid-cols-1 gap-space-lg md:grid-cols-2 xl:grid-cols-4">
      {/* KPI 1：平台活跃 */}
      <KpiCard
        caption="平台活跃 · Daily Active"
        value={stats.dau.toLocaleString("en-US")}
        icon="group"
        iconClass="bg-primary-fixed text-primary"
        trend={
          dauDeltaPct === null
            ? undefined
            : {
                text: `${dauDeltaPct >= 0 ? "+" : ""}${dauDeltaPct}%`,
                className: "text-tertiary-container",
              }
        }
      >
        <div className="flex flex-col">
          <span className="font-label-sm text-label-sm text-on-surface-variant">
            环比昨日
          </span>
          <span className="font-body-sm text-body-sm font-semibold text-on-surface">
            {dauDelta >= 0 ? "+" : ""}
            {dauDelta.toLocaleString("en-US")} 用户
          </span>
        </div>
      </KpiCard>

      {/* KPI 2：本周活动发布量 */}
      <KpiCard
        caption="本周活动发布量 · Events"
        value={stats.publishedThisWeek.toLocaleString("en-US")}
        unit="局"
        icon="celebration"
        iconClass="bg-secondary-fixed text-secondary"
      >
        <div className="grid grid-cols-2 gap-space-xs">
          <SubStat label="成局率 (≥3人)" value={`${stats.formedRate}%`} />
          <SubStat
            label="官方种子局"
            value={`${stats.officialSeedCount} 场`}
            className="text-secondary"
          />
        </div>
      </KpiCard>

      {/* KPI 3：AI 检索召回与降级 */}
      <KpiCard
        caption="AI 检索召回与降级 · Vector Health"
        value={`${stats.aiMatchSuccessRate}%`}
        icon="neurology"
        iconClass="bg-surface-container-high text-primary"
        trend={{
          text: stats.aiMatchSuccessRate >= 90 ? "稳定" : "波动",
          className: "text-tertiary-container",
        }}
      >
        <div className="flex items-center gap-1 font-body-sm text-body-sm text-on-surface-variant">
          <span>平均延迟:</span>
          <span className="font-label-md text-label-md font-semibold text-on-surface">
            {stats.avgLatencyMs}ms
          </span>
        </div>
        <div className="flex items-center gap-1 font-body-sm text-body-sm text-on-surface-variant">
          <span>静默降级:</span>
          <span className="font-label-md text-label-md font-semibold text-tertiary-container">
            {stats.aiDegradeRate}%{" "}
            <span className="font-normal text-on-surface-variant">
              (&lt;10%)
            </span>
          </span>
        </div>
      </KpiCard>

      {/* KPI 4：风控与争议工单 */}
      <KpiCard
        caption="风控与争议工单 · Active Tasks"
        value={stats.pendingReports.toLocaleString("en-US")}
        unit="篇待人工审"
        icon="gavel"
        iconClass="bg-error-container text-on-error-container"
      >
        {/* ⚠️ 「敏感拦截 N 次」**不显示** —— 拦截没有落库，无可数记录，不编数字 */}
        <span className="flex items-center gap-1 font-body-sm text-body-sm text-on-surface-variant">
          信用纠偏:{" "}
          <strong className="font-semibold text-on-secondary-fixed-variant">
            {stats.creditAdjustments}单
          </strong>
        </span>
      </KpiCard>
    </section>
  );
}
