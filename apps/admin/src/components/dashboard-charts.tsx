import type {
  AdminCategoryDistributionItem,
  AdminTrendPoint,
} from "@citybuddy/shared";
import { Card, CardHeader, DonutChart, LineChart } from "@citybuddy/ui";
import { CATEGORY_LABELS, labelOf } from "@/lib/labels";

/**
 * 看板的两张图表卡（0011 · 设计稿 B02）。
 *
 * ⚠️ **只画有真数的图**：
 * - 趋势：30 个日刻度全部来自 `GET /admin/dashboard` 的真实聚合，
 *   **无数据的日期是 0**（后端补零），不跳点、不补一条假线；
 * - 环图：只包含**库里真实存在活动**的品类，各扇区数量之和 = 活动总数；
 *   **一个活动都没有时给空态占位，不画空环**。
 *
 * ⚠️ **取数失败给失败占位** —— 不画任何编造的曲线/扇区，
 * 也不把占位 0 说成「今天没有活动」。
 *
 * ⚠️ **颜色由这里决定**（`fillByGroup`），ui 包不内置业务语义色。
 */

/** 品类 → 填充色（Tailwind 类名，跟 B 端设计 token 走）。 */
const CATEGORY_FILL_CLASSES: Record<string, string> = {
  SPORTS: "fill-primary",
  FOOD: "fill-secondary",
  OUTDOOR: "fill-tertiary",
  CULTURE: "fill-primary-fixed-dim",
  BOARDGAME: "fill-secondary-fixed-dim",
  STUDY: "fill-tertiary-fixed-dim",
  OTHER: "fill-surface-container-highest",
};

/** `2026-12-18` → `12/18`（横轴刻度文字；30 个全画会糊成一片）。 */
function shortDate(date: string): string {
  const [, month, day] = date.split("-");
  return `${month}/${day}`;
}

/** 图例里的一小方色块 + 名字。 */
function LegendItem({
  colorClass,
  name,
  value,
}: {
  colorClass: string;
  name: string;
  value: string;
}) {
  return (
    <span className="flex items-center gap-1.5 font-body-sm text-body-sm text-on-surface-variant">
      <span
        className={`inline-block h-2.5 w-2.5 rounded-sm ${colorClass}`}
        aria-hidden="true"
      />
      {name}
      <strong className="font-semibold text-on-surface">{value}</strong>
    </span>
  );
}

/** 卡片内的失败占位（沿用 `ErrorBanner` 的口径，但放在卡片里）。 */
function FailedHint({ what }: { what: string }) {
  return (
    <div
      role="alert"
      className="flex items-center gap-space-sm rounded bg-error-container/60 px-space-lg py-space-md font-label-md text-label-md text-on-error-container"
    >
      <span className="material-symbols-outlined text-[18px]">error</span>
      {what}加载失败 —— 下方没有图表，数据不代表真实情况。
    </div>
  );
}

/** 趋势卡 —— 近 30 天的两条序列。 */
export function DashboardTrendCard({
  trend,
  failed = false,
}: {
  trend: AdminTrendPoint[];
  failed?: boolean;
}) {
  const matchTotal = trend.reduce((acc, point) => acc + point.matchUsers, 0);
  const publishedTotal = trend.reduce(
    (acc, point) => acc + point.publishedActivities,
    0,
  );

  return (
    <div data-chart="trend">
      <Card>
        <CardHeader
          icon="timeline"
          title="近 30 天趋势 · Activity Trend"
          subtitle="匹配用户数与新发布活动数（按东八区自然日；无数据的日期计 0）"
        />
        <div className="mt-space-md">
          {failed ? (
            <FailedHint what="趋势" />
          ) : (
            <>
              <LineChart
                ariaLabel="近 30 天趋势：匹配用户数与新发布活动数"
                ticks={trend.map((point) => ({
                  key: point.date,
                  short: shortDate(point.date),
                  label: point.date,
                }))}
                series={[
                  {
                    key: "matchUsers",
                    name: "匹配用户数",
                    strokeClass: "stroke-primary",
                    values: trend.map((point) => point.matchUsers),
                  },
                  {
                    key: "publishedActivities",
                    name: "新发布活动数",
                    strokeClass: "stroke-secondary",
                    values: trend.map((point) => point.publishedActivities),
                  },
                ]}
                format={(value) => String(Math.round(value))}
                legend={
                  <div className="mt-space-sm flex flex-wrap items-center gap-space-lg">
                    <LegendItem
                      colorClass="bg-primary"
                      name="匹配用户数"
                      value={`${matchTotal} 人次`}
                    />
                    <LegendItem
                      colorClass="bg-secondary"
                      name="新发布活动数"
                      value={`${publishedTotal} 局`}
                    />
                  </div>
                }
              />
            </>
          )}
        </div>
      </Card>
    </div>
  );
}

/** 品类环图卡 —— 活动按品类的数量分布。 */
export function DashboardCategoryCard({
  distribution,
  failed = false,
}: {
  distribution: AdminCategoryDistributionItem[];
  failed?: boolean;
}) {
  const total = distribution.reduce((acc, item) => acc + item.count, 0);
  const segments = distribution.map((item) => ({
    key: item.category,
    label: labelOf(CATEGORY_LABELS, item.category),
    value: item.count,
    fillClass: CATEGORY_FILL_CLASSES[item.category] ?? "fill-primary-fixed-dim",
  }));

  return (
    <div data-chart="category">
      <Card>
        <CardHeader
          icon="donut_large"
          title="活动品类分布 · Category Mix"
          subtitle="各品类活动数量之和 = 活动总数（只统计库里真实存在的品类）"
        />
        <div className="mt-space-md">
          {failed ? (
            <FailedHint what="品类分布" />
          ) : segments.length === 0 ? (
            <p className="rounded bg-surface-container-low px-space-lg py-space-lg font-body-sm text-body-sm text-on-surface-variant">
              库里还没有活动 —— 品类分布为空，暂无可展示的分布。
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-space-xl">
              <DonutChart
                className="w-[180px] shrink-0"
                ariaLabel="活动品类分布环图"
                segments={segments}
                fillByGroup={Object.fromEntries(
                  segments.map((segment) => [
                    segment.key,
                    CATEGORY_FILL_CLASSES[segment.key] ??
                      "fill-primary-fixed-dim",
                  ]),
                )}
                total={total}
                centerCaption="活动总数"
              />
              <ul className="flex flex-col gap-space-xs">
                {segments.map((segment) => (
                  <li key={segment.key}>
                    <LegendItem
                      colorClass={
                        CATEGORY_FILL_CLASSES[segment.key] ??
                        "fill-primary-fixed-dim"
                      }
                      name={segment.label}
                      value={`${segment.value} 局`}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
