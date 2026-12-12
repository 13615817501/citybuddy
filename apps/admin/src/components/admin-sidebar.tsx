"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { logout } from "@/app/(console)/actions";
import type { AdminProfile } from "@/lib/session";

/**
 * 左侧导航（设计稿 B02 的 `aside`，w-72 固定）。
 *
 * ⚠️ **Client Component 只为拿 `usePathname` 做选中态** ——
 * 数据（badge 数、运营资料）全部由服务端 layout 传入。
 *
 * ⚠️ **导航里的每一项都有真页面** —— 「AI 意图检索调试台」在 `0010a` 落地，
 * 这一项是那时补上的（此前它刻意不在名单里：放进来就是**死导航项**，
 * 看起来能点、点了没页面）。
 *
 * ## 一级菜单保持 5 个（用户 2026-12-10 指令）
 *
 * 「活动审核与风控」是**可折叠的父级**：展开后是三个子菜单
 * （活动列表审核 / 举报处理 / 敏感词库）。
 *
 * ⚠️ **父级的「高亮展开」是两件事**：
 * - **高亮**：父级容器用 `bg-primary-container` 底色（与选中态一致）；
 * - **展开**：箭头朝下 + 子菜单可见。
 *
 * ⚠️ **选中子菜单时父级自动展开** —— 否则运营点了「敏感词库」，
 * 侧边栏却显示「活动审核与风控」是收起的，看着像跳错了地方。
 * 这里用 `useEffect` 跟随 `pathname` 自动展开（用户可以再手动收起）。
 */

interface NavChild {
  href: string;
  label: string;
  /** badge 数字的来源 */
  badge?: "reports";
}

interface NavItem {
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
const NAV: NavItem[] = [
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

export function AdminSidebar({
  pendingReports,
  profile,
}: {
  /** 待处理举报数（看板接口拿的**真实值**）；取不到时不显示 badge */
  pendingReports: number | null;
  profile: AdminProfile | null;
}) {
  const pathname = usePathname();
  const [expanded, setExpanded] = useState<string | null>(null);

  // 选中任一子菜单时，父级自动展开并保持高亮
  useEffect(() => {
    const parent = NAV.find((item) =>
      item.children?.some((child) => pathname.startsWith(child.href)),
    );
    if (parent) setExpanded(parent.href);
  }, [pathname]);

  return (
    /* 布局规范 §2.1：侧边栏 fixed left-0 top-0 h-screen（设计稿 B02：w-64） */
    <aside className="fixed top-0 left-0 z-40 flex h-screen w-64 flex-col justify-between bg-surface-container-low p-space-lg shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
      <div className="flex flex-col gap-space-lg">
        {/* 品牌区 */}
        <div className="flex items-center justify-between px-3">
          <div className="flex items-center gap-space-sm">
            <div className="flex h-10 w-10 items-center justify-center rounded bg-gradient-to-tr from-primary to-secondary text-on-primary shadow-sm">
              <span className="material-symbols-outlined text-[22px]">
                diversity_3
              </span>
            </div>
            <div>
              <div className="font-headline-sm text-headline-sm tracking-tight text-on-surface">
                CityBuddy
              </div>
              <div className="font-label-sm text-label-sm text-on-surface-variant">
                运营中台 · Admin
              </div>
            </div>
          </div>
          <span className="rounded-full bg-primary-fixed px-space-xs py-0.5 font-label-sm text-label-sm text-on-primary-fixed">
            v3.1
          </span>
        </div>

        {/* 导航（验收第十七轮）：菜单整体内缩 `px-3`，选中/悬浮背景不再贴死侧边栏边缘。
            ⚠️ 圆角用 `rounded-md`（6px）而不是字面的 `rounded-lg` —— 本项目 borderRadius
            被设计稿覆盖（DEFAULT 1rem / lg 2rem / xl 3rem）：`rounded`（=1rem）在 36px 高的
            菜单行上就是用户说的「两端全圆胶囊」，lg/xl 只会更圆；6px 才是 AntD 菜单的弧度 */}
        <nav className="flex flex-col gap-space-xs px-3">
          {NAV.map((item) => {
            const children = item.children;
            if (!children) {
              // ---- 普通一级菜单
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={
                    active
                      ? "flex w-full items-center justify-between gap-3 bg-primary-container px-space-md py-space-sm font-headline-sm text-white shadow-sm transition-all duration-200"
                      : "flex w-full items-center justify-between gap-3 px-space-md py-space-sm text-on-surface-variant transition-all duration-200 hover:bg-slate-100 hover:text-on-surface"
                  }
                >
                  <span className="flex items-center gap-space-md">
                    <span className="material-symbols-outlined text-[20px]">
                      {item.icon}
                    </span>
                    <span className="font-label-lg text-label-lg">
                      {item.label}
                    </span>
                  </span>
                </Link>
              );
            }

            // ---- 可折叠父级
            const isOpen = expanded === item.href;
            /**
             * ⚠️ **Ant Design Pro 的折叠父级**（用户 2026-12-12 给的参考图）：
             * - **有子菜单被选中** → 父级**深紫实心底 + 白字 + 白色图标**
             *   （告诉用户「你当前在这个模块下」），箭头朝上；
             * - **没有子菜单被选中**（含收起态）→ 父级是**普通样式**
             *   （透明底 + 深色文字 + 深色图标），箭头朝下。
             *
             * ⚠️ 底色用 `bg-primary-container`（= `#4f46e5`，与 Tailwind 的
             * `indigo-600` 同值）—— 用 token 名守住 `tailwind.config.ts`
             * 的「不要手改色值」。
             */
            const activeChild = children.find((child) =>
              pathname.startsWith(child.href),
            );
            const parentFilled = Boolean(activeChild);

            return (
              <div key={item.href} className="flex flex-col gap-space-xs">
                <button
                  type="button"
                  onClick={() => setExpanded(isOpen ? null : item.href)}
                  aria-expanded={isOpen}
                  aria-current={activeChild ? undefined : "page"}
                  className={
                    parentFilled
                      ? "flex w-full items-center justify-between gap-3 bg-primary-container px-space-md py-space-sm font-headline-sm text-white shadow-sm transition-all duration-200"
                      : "flex w-full items-center justify-between gap-3 px-space-md py-space-sm text-on-surface transition-all duration-200 hover:bg-slate-100 hover:text-on-surface"
                  }
                >
                  <span className="flex items-center gap-space-md">
                    <span className="material-symbols-outlined text-[20px]">
                      {item.icon}
                    </span>
                    <span className="font-label-lg text-label-lg">
                      {item.label}
                    </span>
                  </span>
                  <span
                    className={`material-symbols-outlined text-[18px] transition-transform duration-200 ${
                      isOpen ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  >
                    expand_more
                  </span>
                </button>

                {isOpen ? (
                  /*
                   * ⚠️ **Ant Design Pro 的二级菜单**（用户 2026-12-12 参考图 + 三轮调整）：
                   * - **没有 bullet 小圆点**、**没有选中底色** ——
                   *   选中态**只靠文字颜色**区分（紫 vs 灰），这是 AntD 的做法；
                   * - **字号与纵向间距跟一级同级项一致**（`text-label-lg` 14px /
                   *   `py-space-sm` 8px）—— 二级若比一级小一号又更扁，
                   *   会显得「又小又挤」；同字号同间距才和谐（用户 2026-12-12）。
                   * - 父级（可折叠那一级）仍是 18px 的 `font-headline-sm`，
                   *   它是「大标题」，与子项的层级差靠**字号**体现。
                   * - ⚠️ **二级文字与一级文字左缘对齐**（用户 2026-12-12）：
                   *   一级文字起点 = px(12) + 图标(20) + 间距(12) = **44px**，
                   *   所以二级用 `pl-11`（44px）—— 不是 `pl-10`（40px）。
                   */
                  <ul className="flex flex-col">
                    {children.map((child) => {
                      const active = pathname.startsWith(child.href);
                      const badge =
                        child.badge === "reports" ? pendingReports : null;
                      return (
                        <li key={child.href}>
                          <Link
                            href={child.href}
                            aria-current={active ? "page" : undefined}
                            className={
                              active
                                ? "flex w-full items-center justify-between gap-2 py-space-sm pl-11 pr-space-md font-label-lg text-label-lg text-primary transition-colors duration-200"
                                : "flex w-full items-center justify-between gap-2 py-space-sm pl-11 pr-space-md font-label-lg text-label-lg text-on-surface-variant transition-colors duration-200 hover:bg-slate-100 hover:text-on-surface"
                            }
                          >
                            <span className="truncate">{child.label}</span>
                            {badge !== null && badge > 0 ? (
                              <span className="rounded-full bg-error-container px-space-xs py-0.5 font-label-sm text-label-sm text-on-error-container">
                                {badge}
                              </span>
                            ) : null}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </nav>
      </div>

      {/* 底部：运营资料卡 + 退出 */}
      <div className="flex flex-col gap-space-md pt-space-md">
        <div className="flex items-center justify-between px-3">
          <div className="flex items-center gap-space-sm">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary">
              <span className="material-symbols-outlined text-[18px] text-on-primary">
                person
              </span>
            </div>
            <div className="flex flex-col">
              <span className="font-label-md text-label-md font-semibold text-on-surface">
                {profile?.nickname ?? "运营人员"}
              </span>
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                {profile?.roles?.includes("admin") ? "平台管理员" : "平台运营"}
              </span>
            </div>
          </div>
          <form action={logout}>
            <button
              type="submit"
              title="退出登录"
              className="flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-highest hover:text-on-surface"
            >
              <span className="material-symbols-outlined text-[18px]">
                logout
              </span>
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}
