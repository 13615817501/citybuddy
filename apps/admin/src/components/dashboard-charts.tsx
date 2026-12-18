import type {
  AdminCategoryDistributionItem,
  AdminTrendPoint,
} from "@citybuddy/shared";
import { Card, CardHeader, DonutChart } from "@citybuddy/ui";
import { CATEGORY_LABELS, labelOf } from "@/lib/labels";
import { DashboardTrendChart } from "@/components/dashboard-trend-chart";

/**
 * 看板的两张图表卡（0011 · 设计稿 B02 · UI 收口 2026-12-18）。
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
 * ⚠️ **颜色由这里决定**（`colorByGroup`），ui 包不内置业务语义色。
 *
 * ⚠️ **设计稿里有、但没有真实聚合的模块一律不画**：
 * 「峰值成局率 / AI 意图转化率 / 平均组队达成耗时」三条指标带、
 * 「费用模式分布」条、「种子局批量冷启动注入」标注 —— 契约里都没有对应的聚合，
 * 画出来就是编数字（Owner 2026-12-18 明确要求不画）。
 */

/**
 * 环图配色：**只突出 top3**，其余品类弱化成灰色。
 *
 * ⚠️ **不合并成「其他」** —— 规格（`b-end-admin-console`）要求
 * 「环图展示**每个品类**及其活动数量，且各品类数量之和等于活动总数」，
 * 合并掉就违约了。所以改成「其余品类照样逐个列出，只是用灰色弱化」。
 *
 * ⚠️ 色随**排名**走（同一个品类这周是前 3、下周不是，颜色会变）：
 * 这是「突出重点」的代价 —— 换来的是一眼能看到主要构成。
 *
 * ⚠️ 类名都是**字面量**写在源码里的：Tailwind 只扫得到写出来的类名，
 * 拼出来的（`bg-chart-${n}`）不会进产物 → 圆点没有颜色。
 */
const TOP_COLORS: { ring: string; dot: string }[] = [
  { ring: "text-chart-1", dot: "bg-chart-1" }, // 靛蓝
  { ring: "text-chart-2", dot: "bg-chart-2" }, // 蓝
  { ring: "text-chart-3", dot: "bg-chart-3" }, // 青
];

/** 非 top3 品类的弱化色（灰）。 */
const REST_COLOR = { ring: "text-chart-6", dot: "bg-chart-6" };

/** `2026-12-18` → `12/18`（区间药丸用）。 */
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
  value?: string;
}) {
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap font-body-sm text-body-sm text-on-surface-variant">
      <span
        className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${colorClass}`}
        aria-hidden="true"
      />
      {name}
      {value ? (
        <strong className="font-semibold tabular-nums text-on-surface">
          {value}
        </strong>
      ) : null}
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
  // 标题旁的药丸写**真实区间**（不写「过去 30 天」这种跟标题重复的话）
  const range =
    trend.length > 0
      ? `${shortDate(trend[0].date)} – ${shortDate(trend[trend.length - 1].date)}`
      : "";

  return (
    <div data-chart="trend" className="h-full">
      <Card className="flex h-full flex-col border border-outline-variant/50">
        <CardHeader
          title={
            <span className="flex flex-wrap items-center gap-space-xs">
              <span>活动与匹配趋势 · Activity Trend</span>
              {range ? (
                <span className="rounded-full bg-surface-container-high px-space-xs py-0.5 font-label-sm text-label-sm font-normal text-on-surface-variant">
                  {range}
                </span>
              ) : null}
            </span>
          }
          subtitle="匹配用户数与新发布活动数（东八区自然日；无数据的日期计 0）"
          actions={
            <div className="flex flex-wrap items-center gap-space-lg">
              <LegendItem
                colorClass="bg-chart-1"
                name="匹配用户数"
                value={`${matchTotal} 人次`}
              />
              <LegendItem
                colorClass="bg-chart-2"
                name="新发布活动数"
                value={`${publishedTotal} 局`}
              />
            </div>
          }
        />
        <div className="mt-space-md flex-1">
          {failed ? (
            <FailedHint what="趋势" />
          ) : (
            <DashboardTrendChart trend={trend} />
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
  // ⚠️ **按数量从大到小排**（**只是展示顺序，不是口径**）：接口按枚举字母序返回，
  // 设计稿的环图是「最大的一段从 12 点方向开始」—— 排序只改画的先后，
  // 各扇区数量之和不变（e2e 断言的就是和）。
  const ordered = [...distribution].sort((a, b) => b.count - a.count);
  const segments = ordered.map((item, index) => {
    // 只突出 top3，其余弱化成灰（不合并 —— 规格要求逐个品类列出）
    const color = index < TOP_COLORS.length ? TOP_COLORS[index] : REST_COLOR;
    return {
      key: item.category,
      label: labelOf(CATEGORY_LABELS, item.category),
      value: item.count,
      colorClass: color.ring,
      dotClass: color.dot,
    };
  });

  return (
    <div data-chart="category" className="h-full">
      <Card className="flex h-full flex-col border border-outline-variant/50">
        <CardHeader
          title="活动品类分布 · Category Mix"
          subtitle="各品类数量之和 = 活动总数"
        />
        <div className="mt-space-md flex-1">
          {failed ? (
            <FailedHint what="品类分布" />
          ) : segments.length === 0 ? (
            <p className="rounded bg-surface-container-low px-space-lg py-space-lg font-body-sm text-body-sm text-on-surface-variant">
              库里还没有活动 —— 品类分布为空，暂无可展示的分布。
            </p>
          ) : (
            /* ⚠️ **明确的左右分栏**：左环 `shrink-0`（宽度随卡片伸缩，
               160–180px），右图例 `flex-1 min-w-0` —— 图例挤掉/被裁切
               就是因为两边宽度没分清。 */
            <div className="flex h-full items-center gap-space-lg">
              <DonutChart
                className="w-[50%] max-w-[180px] min-w-[120px] shrink-0"
                ariaLabel="活动品类分布环图"
                segments={segments}
                colorByGroup={Object.fromEntries(
                  segments.map((segment) => [segment.key, segment.colorClass]),
                )}
                total={total}
                centerCaption="活动总数"
              />
              {/* 图例：色点 + 品类 + 数量 + 百分比。
                  ⚠️ 品类多时用**两列网格**（不是内部滚动 ——
                  B 端布局规范禁止主内容区里的嵌套滚动容器）。 */}
              <ul className="grid min-w-0 flex-1 grid-cols-1 gap-x-4 gap-y-1 min-[1800px]:grid-cols-2">
                {segments.map((segment) => (
                  <li
                    key={segment.key}
                    className="flex min-w-0 items-center justify-between gap-2"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${segment.dotClass}`}
                        aria-hidden="true"
                      />
                      <span
                        className="truncate font-body-sm text-body-sm text-on-surface-variant"
                        title={segment.label}
                      >
                        {segment.label}
                      </span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap font-body-sm text-body-sm tabular-nums text-on-surface-variant">
                      <strong className="font-semibold text-on-surface">
                        {segment.value}
                      </strong>{" "}
                      局 ·{" "}
                      {total > 0
                        ? Math.round((segment.value / total) * 100)
                        : 0}
                      %
                    </span>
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
