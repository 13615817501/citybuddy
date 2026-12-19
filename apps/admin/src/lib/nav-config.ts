/**
 * B 端侧边栏的**菜单配置** —— 侧边栏与面包屑的**唯一事实源**。
 *
 * ## 为什么单独一个模块
 *
 * 面包屑此前在顶栏里**手写了一张路径 → 标题的表**（`TITLES`），
 * 侧边栏另有一份菜单数组。两份各写各的 →
 * 侧边栏加了一个二级菜单，面包屑不会跟着变（层级对不上）。
 *
 * 现在两边都从**这一份**配置推导：
 * - 侧边栏：直接渲染 `NAV`；
 * - 面包屑：`breadcrumbFor(pathname)` 按 `NAV` 的层级生成。
 *
 * ⚠️ **面包屑不许 `path.split("/")` 硬拼** —— 那会把 URL 的路径段
 * 当成菜单层级（`/official-activities` 会变成「official-activities」）。
 */

/** 二级菜单项。 */
export interface NavChild {
  href: string;
  label: string;
  /** badge 数字的来源 */
  badge?: "reports";
}

/** 一级菜单项（有 `children` 即为可折叠父级）。 */
export interface NavItem {
  href: string;
  label: string;
  icon: string;
  /** 有子菜单 → 这是可折叠父级 */
  children?: NavChild[];
}

/**
 * 一级菜单（**5 个**）——顺序即展示顺序。
 *
 * ⚠️ 「举报处理」与「敏感词库」原是一级菜单，现在收进
 * 「活动审核与风控」下面（它们本来就是同一块业务）。
 */
export const NAV: NavItem[] = [
  { href: "/", label: "运营与数据看板", icon: "dashboard" },
  {
    href: "/activities",
    label: "活动审核与风控",
    icon: "verified_user",
    children: [
      { href: "/activities", label: "活动列表审核" },
      { href: "/reports", label: "举报处理", badge: "reports" },
      { href: "/sensitive-words", label: "敏感词库" },
    ],
  },
  {
    href: "/official-activities",
    label: "官方种子活动发布",
    icon: "add_circle",
  },
  { href: "/users", label: "用户管理与信用纠偏", icon: "group" },
  { href: "/ai-debug", label: "AI 意图检索调试台", icon: "neurology" },
];

/** 面包屑的一节。 */
export interface Crumb {
  label: string;
  /** 可点（进这一级页面）；`null` = 当前页，不可点 */
  href: string | null;
}

/** 路径是否命中某个菜单项的 href（含其子路由）。 */
function matches(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * 按当前路径生成面包屑 —— **层级与侧边栏完全一致**。
 *
 * 规则：
 * - 命中二级 → `父级 > 子级`（父级可点，末级不可点）；
 * - 命中一级 → 只有一级（看板页**不硬拼「控制台 >」**）；
 * - 命中不到 → 空数组（不在导航里的页面不硬补节点）。
 *
 * ⚠️ **父级的 href 指向它自己的第一个子页面**
 * （「活动审核与风控」没有独立页面，它就是「活动列表审核」）——
 * 点父级不能是死链接。
 */
export function breadcrumbFor(pathname: string): Crumb[] {
  // 先看二级（更具体的优先）
  for (const item of NAV) {
    if (!item.children) continue;
    const child = item.children.find((c) => matches(pathname, c.href));
    if (child) {
      return [
        { label: item.label, href: item.href },
        { label: child.label, href: null },
      ];
    }
  }
  // 再看一级
  for (const item of NAV) {
    if (matches(pathname, item.href)) {
      return [{ label: item.label, href: null }];
    }
  }
  return [];
}
