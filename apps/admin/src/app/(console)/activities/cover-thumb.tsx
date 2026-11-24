"use client";

import { useState } from "react";

/**
 * 活动封面缩略图 —— **加载失败落到占位块**（图标 + 底色），不留破图。
 *
 * ⚠️ 种子数据的封面指向本地 MinIO，环境没起时必然 404 ——
 * 破图图标比占位块糟糕得多（C 端广场的同款规矩）。
 */
export function CoverThumb({ url }: { url: string | null }) {
  const [broken, setBroken] = useState(false);

  if (!url || broken) {
    return (
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-surface-container">
        <span className="material-symbols-outlined text-[20px] text-on-surface-variant">
          imagesmode
        </span>
      </div>
    );
  }

  return (
    <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded bg-surface-container">
      <img
        src={url}
        alt=""
        className="h-full w-full object-cover"
        onError={() => setBroken(true)}
      />
    </div>
  );
}
