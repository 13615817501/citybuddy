"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { breadcrumbFor } from "@/lib/nav-config";

/**
 * 顶栏（设计稿 B02 的 `header`，fixed top-0 left-72）。
 *
 * ⚠️ 设计稿顶栏里有**全局搜索框**与**设置（tune）按钮** ——
 * 全局搜索没有对应接口、设置没有对应页面，放进来就是死控件 → **不渲染**。
 * 通知铃铛**真跳**举报处理页（红点 = 有待处理举报，数据由 layout 传入）。
 *
 * ## 面包屑：**按侧边栏层级生成**（`lib/nav-config.ts`）
 *
 * ⚠️ 此前是「控制台 > <手写的标题表>」：
 * - 「控制台」这个根前缀**没有任何页面**（点了没地方去）→ 去掉；
 * - 标题表是**手写的**第二份菜单配置 → 侧边栏加二级菜单时它不跟着变。
 *
 * 现在面包屑由**侧边栏同一份配置**推导（`breadcrumbFor(pathname)`）：
 * - 看板页只有一级（「运营与数据看板」），**不硬拼「控制台 >」**；
 * - 二级页面是「父级 > 子级」，父级可点（进它的第一个子页面，不是死链接），
 *   末级**不可点**且深色加粗；
 * - 分隔符统一 `>`，长名字 `truncate` + `title` 悬停。
 */

export function AdminHeader({
  pendingReports,
  nickname,
}: {
  pendingReports: number | null;
  nickname: string;
}) {
  const pathname = usePathname();
  const crumbs = breadcrumbFor(pathname);

  return (
    /* 布局规范 §2.1：顶栏 sticky top-0 吸顶（设计稿 B02：z-30） */
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between bg-surface/90 px-space-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)] backdrop-blur">
      <div className="flex min-w-0 items-center gap-space-md">
        {/* ⚠️ 面包屑：不换行、不撑破布局（长名字 truncate + title 悬停） */}
        <nav
          aria-label="面包屑"
          className="flex min-w-0 items-center gap-space-xs font-label-md text-label-md"
        >
          {crumbs.map((crumb, index) => (
            <span
              key={`${crumb.label}-${index}`}
              className="flex min-w-0 items-center gap-space-xs"
            >
              {index > 0 ? (
                <span aria-hidden="true" className="text-on-surface-variant">
                  &gt;
                </span>
              ) : null}
              {crumb.href ? (
                <Link
                  href={crumb.href}
                  className="truncate text-on-surface-variant transition-colors hover:text-on-surface"
                  title={crumb.label}
                >
                  {crumb.label}
                </Link>
              ) : (
                /* 末级 = 当前页：**不可点** + 深色加粗 */
                <span
                  aria-current="page"
                  className="truncate font-semibold text-on-surface"
                  title={crumb.label}
                >
                  {crumb.label}
                </span>
              )}
            </span>
          ))}
        </nav>
      </div>
      <div className="flex items-center gap-space-md">
        <Link
          href="/reports"
          title="待处理举报"
          className="relative rounded-full p-space-xs text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
        >
          <span className="material-symbols-outlined text-[20px]">
            notifications
          </span>
          {pendingReports !== null && pendingReports > 0 ? (
            <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-error" />
          ) : null}
        </Link>
        <div className="h-4 w-px bg-outline-variant" />
        <div
          className="flex h-8 w-8 items-center justify-center rounded-full bg-primary"
          title={nickname}
        >
          <span className="material-symbols-outlined text-[18px] text-on-primary">
            person
          </span>
        </div>
      </div>
    </header>
  );
}
