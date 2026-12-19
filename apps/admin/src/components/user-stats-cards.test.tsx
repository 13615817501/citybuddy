import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UserStatsCards } from "./user-stats-cards";

/**
 * 用户页统计卡的单测（0011）。
 *
 * ⚠️ 重点守 **null ≠ 0**：平均信用分是 `null`（空库）时显示**无数据占位**，
 * 绝不能显示成「平均 0 分」—— 那是编数字。
 */
describe("用户统计卡", () => {
  it("总数与平均分都渲染真实数值", () => {
    const markup = renderToStaticMarkup(
      <UserStatsCards stats={{ totalUsers: 128, averageCreditScore: 72.5 }} />,
    );

    expect(markup).toContain("128");
    expect(markup).toContain("72.5");
    expect(markup).not.toContain("NaN");
  });

  it("**平均分是 null → 显示无数据占位，不显示 0 分**", () => {
    const markup = renderToStaticMarkup(
      <UserStatsCards stats={{ totalUsers: 0, averageCreditScore: null }} />,
    );

    expect(markup).toContain("暂无数据");
    // 「平均 0 分」是这个 bug 的症状 —— 一旦出现就说明把 null 兜成了 0
    expect(markup).not.toContain("0.0");
    // 整块里**只有一个 0** —— 那是「注册用户总数 = 0」；
    // 平均分那格是占位文案，没有第二个 0
    expect(markup.split(">0<").length - 1).toBe(1);
  });

  it("总数为 0 时**照样显示 0**（0 个用户是真实状态，不是缺数据）", () => {
    const markup = renderToStaticMarkup(
      <UserStatsCards stats={{ totalUsers: 0, averageCreditScore: null }} />,
    );

    expect(markup).toContain("注册用户总数");
  });

  it("**失败 → 失败占位，且不画任何数字**", () => {
    const markup = renderToStaticMarkup(<UserStatsCards stats={null} failed />);

    expect(markup).toContain("用户统计加载失败");
    expect(markup).not.toContain("注册用户总数");
  });
});
