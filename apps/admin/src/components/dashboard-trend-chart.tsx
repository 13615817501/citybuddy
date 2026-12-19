"use client";

import type { AdminTrendPoint } from "@citybuddy/shared";
import { LineChart } from "@citybuddy/ui";

/**
 * 趋势图（客户端壳）—— 近 30 天的两条序列。
 *
 * ## 为什么单独拎一个客户端组件
 *
 * `packages/ui` 的 `LineChart` 带 `"use client"`（悬浮提示要 `useState` 记 hover 到哪天），
 * 而 **Server Component 不能把函数当 props 传给 Client Component** ——
 * `LineChart` 的 `format` / `tip` 就是函数，直接在服务端组件里用会 500：
 * 「Functions cannot be passed directly to Client Components」。
 *
 * 所以拆成两层：
 * - 服务端组件（`dashboard-charts.tsx`）只把**纯数据**（`trend` 数组）传下来；
 * - 这里（客户端）再补上格式化函数。
 *
 * ⚠️ **趋势点一个都不能少**：横轴恒 30 个日刻度，无数据的日期计 0（后端补零）。
 */
export function DashboardTrendChart({ trend }: { trend: AdminTrendPoint[] }) {
  return (
    <LineChart
      ariaLabel="近 30 天趋势：匹配用户数与新发布活动数"
      ticks={trend.map((point) => ({
        key: point.date,
        // `12/18` —— 30 个全画会糊成一片
        short: `${point.date.slice(5, 7)}/${point.date.slice(8, 10)}`,
        label: point.date,
      }))}
      series={[
        {
          key: "matchUsers",
          name: "匹配用户数",
          colorClass: "text-chart-1",
          values: trend.map((point) => point.matchUsers),
        },
        {
          key: "publishedActivities",
          name: "新发布活动数",
          colorClass: "text-chart-2",
          values: trend.map((point) => point.publishedActivities),
        },
      ]}
      format={(value) => String(Math.round(value))}
    />
  );
}
