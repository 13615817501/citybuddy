import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AdminTrendPoint } from "@citybuddy/shared";
import { DashboardCategoryCard, DashboardTrendCard } from "./dashboard-charts";

/**
 * 看板两张图表卡的单测（0011）。
 *
 * 走 `renderToStaticMarkup` —— 纯组件，断言渲染结果就够。
 *
 * 重点守三条：
 *   1. **趋势恒 30 个刻度**（少一个 → 横轴断一格）；
 *   2. **环图空态不画空环**（规格：库里没活动就空态占位）；
 *   3. **失败时不画任何图形**（不编造的曲线 / 扇区）。
 */

/** 30 天的趋势（数值全是 0 ——「无数据的日期计 0」）。 */
function trend(): AdminTrendPoint[] {
  return Array.from({ length: 30 }, (_, i) => ({
    date: `2026-11-${String(i + 19).padStart(2, "0")}`,
    matchUsers: 0,
    publishedActivities: 0,
  }));
}

/** 数一数渲染结果里某个属性出现的次数。 */
function count(markup: string, needle: string): number {
  return markup.split(needle).length - 1;
}

describe("趋势卡", () => {
  it("**渲染 30 个日刻度**", () => {
    const markup = renderToStaticMarkup(<DashboardTrendCard trend={trend()} />);

    expect(count(markup, 'data-tick="')).toBe(30);
  });

  it("两条序列各 30 个数据点（**每个点都带真实数值**）", () => {
    const markup = renderToStaticMarkup(<DashboardTrendCard trend={trend()} />);

    // 30 天 × 2 序列 = 60 个点
    expect(count(markup, "data-point=")).toBe(60);
    expect(count(markup, 'data-series="matchUsers"')).toBe(30);
    expect(count(markup, 'data-series="publishedActivities"')).toBe(30);
  });

  it("无数据的日期是 **0**（不是缺项、不是 NaN）", () => {
    const markup = renderToStaticMarkup(<DashboardTrendCard trend={trend()} />);

    expect(count(markup, 'data-value="0"')).toBe(60);
    expect(markup).not.toContain("NaN");
  });

  it("真实数值原样渲染（不加工、不四舍五入成别的口径）", () => {
    const points = trend();
    points[29] = {
      date: "2026-12-18",
      matchUsers: 7,
      publishedActivities: 3,
    };
    const markup = renderToStaticMarkup(<DashboardTrendCard trend={points} />);

    expect(markup).toContain('data-value="7"');
    expect(markup).toContain('data-value="3"');
  });

  it("**失败时给失败占位，一个图形都不画**", () => {
    const markup = renderToStaticMarkup(
      <DashboardTrendCard trend={trend()} failed />,
    );

    expect(markup).toContain("趋势加载失败");
    expect(markup).not.toContain("<svg");
    expect(markup).not.toContain("data-tick=");
  });
});

describe("品类环图卡", () => {
  it("**空数据 → 空态占位，不画空环**", () => {
    const markup = renderToStaticMarkup(
      <DashboardCategoryCard distribution={[]} />,
    );

    expect(markup).toContain("库里还没有活动");
    expect(markup).not.toContain("<svg");
    expect(markup).not.toContain("data-segment=");
  });

  it("有数据 → 每个品类一段，`data-value` 之和 = 活动总数", () => {
    const markup = renderToStaticMarkup(
      <DashboardCategoryCard
        distribution={[
          { category: "SPORTS", count: 12 },
          { category: "FOOD", count: 6 },
        ]}
      />,
    );

    expect(count(markup, "data-segment=")).toBe(2);
    expect(markup).toContain('data-value="12"');
    expect(markup).toContain('data-value="6"');
    // 中心总数 = 18
    expect(markup).toContain(">18<");
  });

  it("品类显示中文名（不是枚举原文）", () => {
    const markup = renderToStaticMarkup(
      <DashboardCategoryCard
        distribution={[{ category: "SPORTS", count: 1 }]}
      />,
    );

    expect(markup).toContain("运动");
  });

  it("**失败时给失败占位，不画扇区**", () => {
    const markup = renderToStaticMarkup(
      <DashboardCategoryCard
        distribution={[{ category: "SPORTS", count: 1 }]}
        failed
      />,
    );

    expect(markup).toContain("品类分布加载失败");
    expect(markup).not.toContain("<svg");
    expect(markup).not.toContain("data-segment=");
  });
});
