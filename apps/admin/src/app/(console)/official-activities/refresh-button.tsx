"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

/**
 * 「刷新流」按钮（设计稿 B04 监控卡右上角那个 sync 图标）。
 *
 * ⚠️ 必须是**真能刷新**的控件 —— 死控件是 0007 的 T2 教训。
 * 这里调 `router.refresh()` 重新拉服务端数据（统计 + 招募进度）。
 */
export function RefreshButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [spinning, setSpinning] = useState(false);

  return (
    <button
      type="button"
      title="刷新流"
      aria-label="刷新官方局数据"
      disabled={pending || spinning}
      onClick={() => {
        setSpinning(true);
        startTransition(() => {
          router.refresh();
          // 转场结束后再停图标，避免「转一下就没了」看不出有没有生效
          setTimeout(() => setSpinning(false), 400);
        });
      }}
      className="rounded-DEFAULT p-1 text-on-surface-variant transition-colors hover:bg-surface-container disabled:opacity-60"
    >
      <span
        className={
          spinning
            ? "material-symbols-outlined animate-spin text-[18px]"
            : "material-symbols-outlined text-[18px]"
        }
      >
        sync
      </span>
    </button>
  );
}
