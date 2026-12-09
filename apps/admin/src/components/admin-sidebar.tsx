"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/(console)/actions";
import type { AdminProfile } from "@/lib/session";

/**
 * 左侧导航（设计稿 B02 的 `aside`，w-72 固定）。
 *
 * ⚠️ **Client Component 只为拿 `usePathname` 做选中态** ——
 * 数据（badge 数、运营资料）全部由服务端 layout 传入。
 *
 * ⚠️ **导航里没有「AI 意图检索调试台」** —— 设计稿画了，但它归 `0010a`；
 * 现在放进来就是**死导航项**（看起来能点、点了没页面）。等那个 change 落地时再加。
 * （「官方种子活动发布」原本也在这份名单里，`0007c` 已落地，导航项已补上。）
 */

interface NavItem {
  href: string;
  label: string;
  icon: string;
  /** badge 数字的来源 */
  badge?: "reports";
}

const NAV: NavItem[] = [
  { href: "/", label: "运营与数据看板", icon: "dashboard" },
  { href: "/activities", label: "活动审核与风控", icon: "verified_user" },
  {
    href: "/official-activities",
    label: "官方种子活动发布",
    icon: "add_circle",
  },
  { href: "/users", label: "用户管理与信用纠偏", icon: "group" },
  { href: "/reports", label: "举报处理", icon: "flag", badge: "reports" },
  { href: "/sensitive-words", label: "敏感词库", icon: "spellcheck" },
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
            const active = pathname === item.href;
            const badge = item.badge === "reports" ? pendingReports : null;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "flex w-full items-center justify-between gap-3 rounded-md bg-primary-container px-space-md py-space-sm font-headline-sm text-on-primary-container shadow-sm transition-all duration-200"
                    : "flex w-full items-center justify-between gap-3 rounded-md px-space-md py-space-sm text-on-surface-variant transition-all duration-200 hover:bg-slate-100 hover:text-on-surface"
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
                {badge !== null && badge > 0 ? (
                  <span className="rounded-full bg-error-container px-space-xs py-0.5 font-label-sm text-label-sm text-on-error-container">
                    {badge}
                  </span>
                ) : null}
              </Link>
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
