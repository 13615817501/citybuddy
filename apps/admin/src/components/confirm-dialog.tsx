"use client";

import { useEffect } from "react";
import {
  controlFocus,
  controlHeight,
  controlHover,
  controlSurface,
  controlText,
} from "@/components/ui/control-styles";

/**
 * 确认弹窗 —— **不可逆操作统一走它**（设计语言按 B 端设计稿 token）。
 *
 * ⚠️ **为什么单独一个组件**：下架 / 封禁 / 停用 / 纠偏这几类操作
 * 各带各的表单字段，但「先确认、再执行」的交互是一样的。
 * 抽出来 = 每处操作都自动带上确认，不会漏。
 *
 * ⚠️ **确认前不执行任何操作** —— 打开弹窗本身没有副作用，
 * 只有点「确认」才真的调 Server Action。
 */
export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** 后果说明 —— 写清「点了会发生什么」，别让运营靠猜 */
  description?: string;
  confirmLabel?: string;
  /** 危险操作（封禁 / 下架 / 停用）用 error 色 */
  danger?: boolean;
  busy?: boolean;
  /** 操作失败时的错误（就地显示，不关弹窗） */
  error?: string;
  /** 表单内容（放输入框） */
  children?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "确认",
  danger = false,
  busy = false,
  error,
  children,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  // Esc 关闭
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onCancel();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      /* ⚠️ **`whitespace-normal`** —— `white-space` 是**继承**属性，
         弹窗常常挂在某个 `whitespace-nowrap` 的容器里（比如表格的操作列：
         那一列要「按钮不换行」，于是整列 nowrap）—— 弹窗的正文会**继承**它，
         结果整段说明文字挤成一行、顶出弹窗边界。
         弹窗自己决定自己的排版，不吃挂载点的 nowrap。 */
      className="fixed inset-0 z-[60] flex items-center justify-center whitespace-normal bg-inverse-surface/40 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded bg-surface-container-lowest p-space-xl shadow-2xl">
        <h2 className="font-headline-sm text-headline-sm text-on-surface">
          {title}
        </h2>
        {description ? (
          <p className="mt-space-sm font-body-sm text-body-sm leading-relaxed text-on-surface-variant">
            {description}
          </p>
        ) : null}

        {children ? (
          <div className="mt-space-lg flex flex-col gap-space-md">
            {children}
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="mt-space-lg flex items-center gap-space-xs rounded bg-error-container px-space-md py-space-sm font-body-sm text-body-sm text-on-error-container"
          >
            <span className="material-symbols-outlined text-[16px]">error</span>
            {error}
          </p>
        ) : null}

        <div className="mt-space-xl flex justify-end gap-space-sm">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-full bg-surface-container-high px-space-lg py-space-sm font-label-md text-label-md text-on-surface transition-colors hover:bg-surface-container-highest disabled:opacity-60"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`flex items-center gap-space-xs rounded-full px-space-lg py-space-sm font-label-md text-label-md text-white shadow-sm transition-all active:scale-95 disabled:opacity-60 ${
              danger
                ? "bg-error hover:opacity-90"
                : "bg-primary hover:opacity-90"
            }`}
          >
            {busy ? (
              <>
                <span className="material-symbols-outlined animate-spin text-[16px]">
                  progress_activity
                </span>
                处理中…
              </>
            ) : (
              confirmLabel
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 文本输入 —— 弹窗里的表单字段统一用它（样式一致）。 */
export function DialogField({
  label,
  hint,
  ...input
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
}) {
  return (
    <label className="flex flex-col gap-space-xs">
      <span className="font-label-md text-label-md text-on-surface-variant">
        {label}
      </span>
      <input
        className={`${controlSurface} ${controlHover} ${controlFocus} ${controlHeight} w-full px-space-md ${controlText}`}
        {...input}
      />
      {hint ? (
        <span className="font-body-sm text-body-sm text-on-surface-variant">
          {hint}
        </span>
      ) : null}
    </label>
  );
}
