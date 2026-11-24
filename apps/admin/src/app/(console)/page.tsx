import { redirect } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import {
  DashboardCards,
  type DashboardStats,
} from "@/components/dashboard-cards";
import { ErrorBanner } from "@/components/error-banner";

/** 取数失败时的占位 —— **不是 NaN、不是空白**，页面结构要完整。 */
const EMPTY: DashboardStats = {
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
};

/**
 * 运营看板（设计稿 B02）—— Server Component，服务端取数直接渲染。
 *
 * ⚠️ **取数失败不 throw** —— 白屏比「显示 0 + 一条错误提示」糟糕得多；
 * 但**必须同时给出错误提示**，否则运营会把占位 0 当成真实数据。
 *
 * ⚠️ 设计稿的 30 天趋势大图 / 品类环图 / AI 通道健康度 / 官方种子局运营卡
 * **需要契约里没有的聚合**（30 天时间序列、品类分布、每通道健康度）——
 * 按「设计稿与契约冲突一律不显示、不编数字」的规矩，本轮不画。
 * 趋势与通道监控归 `0010a`，种子局运营归 `0007c`。
 */
export default async function AdminHomePage() {
  let stats = EMPTY;
  let failed = false;

  try {
    stats = await apiFetch<DashboardStats>(adminPaths.dashboard);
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
    </>
  );
}
