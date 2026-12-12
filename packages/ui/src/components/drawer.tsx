"use client";

import { useEffect, useRef } from "react";

/**
 * 抽屉（B 端共享组件）—— 从右侧滑出的面板。
 *
 * ## 它从哪来
 *
 * 视觉照 `docs/eval/index.html` 的卡片语言（白底 + 微阴影 + 圆角），
 * 但**布局**按 B 端规范来：
 *
 * ⚠️ **抽屉是「浮层」不是「页面」** —— 规范 §3 的层级契约规定全局浮层
 * 必须 `z-50` 及以上（顶栏 z-30 / 侧边栏 z-40）。这里用 `z-[60]`，
 * 比确认弹窗的 `z-[60]` 同级但 DOM 顺序在后。
 *
 * ⚠️ **面板内部可以滚动，但主内容区不能有嵌套滚动**（规范 §2.1）——
 * 抽屉是脱离主内容列的浮层，它自己的滚动不受那条约束。
 */
export function Drawer({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = "max-w-2xl",
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  /** 底部固定区（放分页器等） */
  footer?: React.ReactNode;
  /** 面板宽度（Tailwind 类） */
  width?: string;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  // Esc 关闭
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  /**
   * **滚动锁定**（用户 2026-12-11 指令）—— 抽屉打开时背景页面不许跟着滚。
   *
   * ⚠️ **为什么要 `position: fixed` 而不是 `overflow: hidden`**：
   * `overflow: hidden` 锁不住 **iOS Safari** 的滚动，而且会让背景**跳回顶部**
   * （滚动位置丢失）。业界标准做法是把 body 固定住并用 `top` 记录偏移，
   * 关闭时还原并 `window.scrollTo` 回原位。
   */
  useEffect(() => {
    if (!open) return;
    const { body } = document;
    const scrollY = window.scrollY;
    const previous = {
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
    };
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    return () => {
      body.style.position = previous.position;
      body.style.top = previous.top;
      body.style.width = previous.width;
      window.scrollTo(0, scrollY);
    };
  }, [open]);

  // 打开时把焦点移进面板（键盘用户不会迷失在背景里）
  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      {/* 遮罩 */}
      <div
        className="absolute inset-0 bg-inverse-surface/40 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      {/* 面板 */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`relative flex h-full w-full ${width} flex-col bg-surface-container-lowest shadow-2xl outline-none`}
      >
        {/*
         * 抽屉的标题区。
         *
         * ⚠️ **`shrink-0` 是必须的**（2026-12-12 实测踩过）：flex 列里内容一高，
         * 标题区会被**压扁**（默认 `flex-shrink: 1`）→ 而表头是吸在**滚动容器顶部**
         * 的（`top-0`），压扁后的标题区就与表头**重叠**，滚动中的行还会
         * 透上来（标题区没有不透明底色时）。
         *
         * ⚠️ **`relative z-10` + 不透明底色** —— 标题区必须**压住**内容区。
         * 内容区是 `relative z-0`（自成层叠上下文），所以表头的 `z-20` 关在
         * 内容区里，**永远盖不到标题区上**。
         */}
        <div className="relative z-10 flex shrink-0 items-start justify-between gap-space-md border-b border-surface-container bg-surface-container-lowest px-space-xl py-space-lg">
          <div className="min-w-0">
            <h2 className="font-headline-sm text-headline-sm text-on-surface">
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 font-body-sm text-body-sm text-on-surface-variant">
                {subtitle}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            title="关闭"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-highest hover:text-on-surface"
          >
            <span
              className="material-symbols-outlined text-[18px]"
              aria-hidden="true"
            >
              close
            </span>
          </button>
        </div>

        {/*
          内容区：只有这里可滚动。
          ⚠️ **`overscroll-contain` 阻断滚动链**（用户 2026-12-11 指令）：
          抽屉内滚到底后继续滚，**背景主页面不许跟着滚**（滚动穿透）。
          `overscroll-behavior: contain` 告诉浏览器「滚到底就别把滚动事件
          传给父级」—— 与上面的 body 滚动锁定是**双保险**：
          前者断滚动链，后者锁住背景。
          ⚠️ **`relative z-0`** —— 自成层叠上下文，把表头的 `z-20` 关在里面，
          表头就永远盖不到抽屉标题区上（否则 `z-20` 会越级压住 `z-10` 的标题）。
        */}
        <div className="relative z-0 min-h-0 flex-1 overflow-y-auto overscroll-contain px-space-xl py-space-lg">
          {children}
        </div>

        {footer ? (
          <div className="border-t border-surface-container px-space-xl py-space-md">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
