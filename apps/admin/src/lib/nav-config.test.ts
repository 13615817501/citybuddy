import { describe, expect, it } from "vitest";
import { NAV, breadcrumbFor } from "./nav-config";

/**
 * 面包屑与侧边栏的层级一致性（0011 合并前验收修复）。
 *
 * ⚠️ 面包屑此前是顶栏里**手写的标题表** → 侧边栏加二级菜单时它不跟着变。
 * 现在两边共用 `NAV`，这里守的就是「同一份配置、同一套层级」。
 */

describe("breadcrumbFor", () => {
  it("看板页**只有一级**（不硬拼「控制台 >」）", () => {
    expect(breadcrumbFor("/")).toEqual([
      { label: "运营与数据看板", href: null },
    ]);
  });

  it("二级页面 = `父级 > 子级`（父级可点、末级不可点）", () => {
    expect(breadcrumbFor("/activities")).toEqual([
      { label: "活动审核与风控", href: "/activities" },
      { label: "活动列表审核", href: null },
    ]);
    expect(breadcrumbFor("/reports")).toEqual([
      { label: "活动审核与风控", href: "/activities" },
      { label: "举报处理", href: null },
    ]);
    expect(breadcrumbFor("/sensitive-words")).toEqual([
      { label: "活动审核与风控", href: "/activities" },
      { label: "敏感词库", href: null },
    ]);
  });

  it("没有二级的页面 → 只有一级", () => {
    expect(breadcrumbFor("/users")).toEqual([
      { label: "用户管理与信用纠偏", href: null },
    ]);
    expect(breadcrumbFor("/official-activities")).toEqual([
      { label: "官方种子活动发布", href: null },
    ]);
    expect(breadcrumbFor("/ai-debug")).toEqual([
      { label: "AI 意图检索调试台", href: null },
    ]);
  });

  it("动态详情路由**保留父级**面包屑", () => {
    expect(breadcrumbFor("/activities/123")).toEqual([
      { label: "活动审核与风控", href: "/activities" },
      { label: "活动列表审核", href: null },
    ]);
  });

  it("不在导航里的页面 → 空（不硬补节点）", () => {
    expect(breadcrumbFor("/not-in-nav")).toEqual([]);
  });

  it("父级可点，但**不是死链接**（指向自己的第一个子页面）", () => {
    const parent = NAV.find((item) => item.children);
    expect(parent?.href).toBe(parent?.children?.[0].href);
  });
});
