/**
 * 看板 KPI 卡片（设计稿 B02 Section 1 的卡片样式）。
 *
 * ⚠️ **只显示契约里有的数据**（`GET /admin/dashboard` 的 5 个指标）——
 * 设计稿卡片里的「环比昨日 +1,582」「sparkline 走势」「成局率 74.2%」
 * 契约里**没有**对应字段，一律不画（画了就是前端编数字）。
 * 视觉结构（label-sm 大写小标 + display-stat 大数 + 右侧图标圆底）按稿还原。
 */

export interface DashboardStats {
  /** 当日有匹配行为的用户数 */
  dau: number;
  /** 今日发布活动数 */
  publishedToday: number;
  /** AI 匹配成功率（百分比整数） */
  aiMatchSuccessRate: number;
  /** AI 降级率（百分比整数） */
  aiDegradeRate: number;
  /** 待处理举报数 */
  pendingReports: number;
}

function KpiCard({
  caption,
  value,
  unit,
  icon,
  iconClass,
  children,
}: {
  caption: string;
  value: number | string;
  unit?: string;
  icon: string;
  iconClass: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="group relative flex flex-col justify-between overflow-hidden rounded bg-surface-container-lowest p-space-lg shadow-sm transition-shadow hover:shadow-md">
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
          </div>
        </div>
        <div
          className={`flex h-10 w-10 items-center justify-center rounded-full ${iconClass}`}
        >
          <span className="material-symbols-outlined text-[20px]">{icon}</span>
        </div>
      </div>
      {children ? (
        <div className="mt-space-md grid grid-cols-2 gap-space-xs pt-space-xs">
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** 卡片底部的小指标块（设计稿 KPI 2 的「成局率」小格样式）。 */
function SubStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded bg-surface-container-low px-space-sm py-1.5">
      <span className="block font-label-sm text-label-sm text-on-surface-variant">
        {label}
      </span>
      <span className="font-label-md text-label-md font-bold text-primary">
        {value}
      </span>
    </div>
  );
}

export function DashboardCards({ stats }: { stats: DashboardStats }) {
  return (
    <section className="grid grid-cols-1 gap-space-lg md:grid-cols-2 xl:grid-cols-4">
      <KpiCard
        caption="今日活跃用户 · Daily Active"
        value={stats.dau.toLocaleString("en-US")}
        unit="人"
        icon="group"
        iconClass="bg-primary-fixed text-primary"
      />
      <KpiCard
        caption="今日活动发布量 · Events"
        value={stats.publishedToday.toLocaleString("en-US")}
        unit="局"
        icon="celebration"
        iconClass="bg-secondary-fixed text-secondary"
      />
      <KpiCard
        caption="AI 匹配成功率 · Retrieval"
        value={`${stats.aiMatchSuccessRate}%`}
        icon="neurology"
        iconClass="bg-tertiary-fixed text-on-tertiary-fixed"
      >
        <SubStat
          label="成功率（AI 链路）"
          value={`${stats.aiMatchSuccessRate}%`}
        />
        <SubStat label="降级率（条件筛选）" value={`${stats.aiDegradeRate}%`} />
      </KpiCard>
      <KpiCard
        caption="待处理举报 · Disputes"
        value={stats.pendingReports.toLocaleString("en-US")}
        unit="单"
        icon="gavel"
        iconClass="bg-error-container text-on-error-container"
      />
    </section>
  );
}
