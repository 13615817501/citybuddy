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
  publishedToday: 0,
  aiMatchSuccessRate: 0,
  aiDegradeRate: 0,
  pendingReports: 0,
};

/**
 * 运营看板（设计稿 B02）—— Server Component，服务端取数直接渲染。
 *
 * ⚠️ **取数失败不 throw** —— 白屏比「显示 0 + 一条错误提示」糟糕得多；
 * 但**必须同时给出错误提示**，否则运营会把占位 0 当成真实数据。
 *
 * ⚠️ 设计稿的趋势大图、品类环图、RRF 通道监控、种子局运营等区块
 * **没有对应契约字段** —— 按「设计稿与契约冲突一律不显示」的规矩，
 * 本轮不画（画了就得编数字）。RRF 监控归 `0010a`，种子局归 `0007c`。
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
