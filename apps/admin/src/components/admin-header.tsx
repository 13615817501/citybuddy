"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * 顶栏（设计稿 B02 的 `header`，fixed top-0 left-72）。
 *
 * ⚠️ 设计稿顶栏里有**全局搜索框**与**设置（tune）按钮** ——
 * 全局搜索没有对应接口、设置没有对应页面，放进来就是死控件 → **不渲染**。
 * 通知铃铛**真跳**举报处理页（红点 = 有待处理举报，数据由 layout 传入）。
 */

const TITLES: Record<string, string> = {
  "/": "运营全景",
  "/activities": "活动审核与风控",
  "/users": "用户管理与信用纠偏",
  "/reports": "举报处理",
  "/sensitive-words": "敏感词库",
};

export function AdminHeader({
  pendingReports,
  nickname,
}: {
  pendingReports: number | null;
  nickname: string;
}) {
  const pathname = usePathname();
  const title = TITLES[pathname] ?? "运营全景";

  return (
    /* 布局规范 §2.1：顶栏 sticky top-0 z-50 吸顶（随主内容列自然流动，不 fixed） */
    <header className="sticky top-0 z-50 flex h-16 items-center justify-between bg-surface/80 px-space-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)] backdrop-blur-xl">
      <div className="flex items-center gap-space-md">
        <div className="flex items-center gap-space-xs font-label-md text-label-md text-on-surface-variant">
          <span>控制台</span>
          <span className="material-symbols-outlined text-[14px]">
            chevron_right
          </span>
          <span className="font-semibold text-on-surface">{title}</span>
        </div>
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
