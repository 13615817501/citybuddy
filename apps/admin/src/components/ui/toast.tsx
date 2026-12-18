"use client";

import { useEffect } from "react";

/**
 * 轻提示（Toast）—— **B 端共享组件**。
 *
 * ## 形态
 *
 * 右上角浮出一张小卡片（白底 + 圆角 + 阴影），几秒后自动消失。
 * 成功用绿色点、失败用红色点。
 *
 * ## 为什么要有它
 *
 * 此前 B 端的操作反馈只有两种：**弹窗里的错误条**（失败）与
 * 「列表刷新」（成功）。成功没有任何提示 —— 运营点了「解封」之后
 * 只能靠「列表里那行变了没有」来确认有没有生效，
 * **操作与结果之间断了一环**。
 */
export function Toast({
  message,
  tone = "success",
  onClose,
  /** 自动消失的毫秒数；0 = 不自动消失 */
  duration = 3200,
}: {
  message: string;
  tone?: "success" | "error";
  onClose: () => void;
  duration?: number;
}) {
  useEffect(() => {
    if (duration <= 0) return;
    const timer = setTimeout(onClose, duration);
    return () => clearTimeout(timer);
  }, [duration, onClose]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-20 right-6 z-[70] flex animate-select-in items-center gap-space-sm rounded bg-surface-container-lowest px-space-lg py-space-md font-body-sm text-body-sm text-on-surface shadow-xl"
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full ${
          tone === "success" ? "bg-tertiary-container" : "bg-error"
        }`}
      />
      {message}
    </div>
  );
}
