import { redirect } from "next/navigation";
import type { AdminDashboard } from "@citybuddy/shared";
import { apiFetch, ApiError } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { DashboardCards } from "@/components/dashboard-cards";
import {
  DashboardCategoryCard,
  DashboardTrendCard,
} from "@/components/dashboard-charts";
import { ErrorBanner } from "@/components/error-banner";

/**
 * 取数失败时的占位 —— **不是 NaN、不是空白**，页面结构要完整。
 *
 * ⚠️ **趋势补足 30 项**是为了满足契约（`z.array(...).length(30)`），
 * 但**这些 0 一个都不显示** —— 失败时图表区给的是失败占位，不是「全是 0 的曲线」。
 * 画一条全 0 的线等于说「这 30 天没有任何活动」，那是**编造**。
 */
const EMPTY: AdminDashboard = {
  dau: 0,
  dauYesterday: 0,
  publishedToday: 0,
  publishedThisWeek: 0,
  formedRate: 0,
  officialSeedCount: 0,
  aiMatchSuccessRate: 0,
  aiDegradeRate: 0,
  avgLatencyMs: 0,
  pendingReports: 0,
  creditAdjustments: 0,
  trend: Array.from({ length: 30 }, (_, i) => ({
    // 占位日期：失败时这个数组不会被渲染（走失败占位分支）
    date: `1970-01-${String(i + 1).padStart(2, "0")}`,
    matchUsers: 0,
    publishedActivities: 0,
  })),
  categoryDistribution: [],
};

/**
 * 运营看板（设计稿 B02）—— Server Component，服务端取数直接渲染。
 *
 * ⚠️ **取数失败不 throw** —— 白屏比「显示 0 + 一条错误提示」糟糕得多；
 * 但**必须同时给出错误提示**，否则运营会把占位 0 当成真实数据。
 *
 * ⚠️ **趋势大图与品类环图（0011）**：数据全部来自 `GET /admin/dashboard`
 * 的真实聚合（近 30 天按日趋势 + 品类分布）。
 * 设计稿的「通道健康度」与「官方种子局运营卡」仍需要契约里没有的聚合 →
 * **不画**。种子局运营归 `0007c`，通道监控另议。
 */
export default async function AdminHomePage() {
  let stats = EMPTY;
  let failed = false;

  try {
    stats = await apiFetch<AdminDashboard>(adminPaths.dashboard);
  } catch (error) {
    // 会话失效 → 回登录页（规格：会话失效后回到登录页）
    if (error instanceof ApiError && error.status === 401) redirect("/login");
    failed = true;
  }

  return (
    <>
      {failed ? (
        <ErrorBanner message="看板数据加载失败 —— 下方数字是占位值，不代表真实情况。" />
      ) : null}
      <DashboardCards stats={stats} />
      {/* ⚠️ **12 栏栅格（8 + 4）** —— 设计稿 B02 的中部比例；
          两栏**底部对齐**（grid 行拉满 + 卡片 `h-full`）。 */}
      <div className="mt-space-lg grid grid-cols-1 gap-space-lg lg:grid-cols-12">
        <div className="lg:col-span-8">
          <DashboardTrendCard trend={stats.trend} failed={failed} />
        </div>
        <div className="lg:col-span-4">
          <DashboardCategoryCard
            distribution={stats.categoryDistribution}
            failed={failed}
          />
        </div>
      </div>
    </>
  );
}
