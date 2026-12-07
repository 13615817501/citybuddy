"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 轻量级自定义 Select（验收第十一轮：替掉原生 `<select>`）。
 *
 * ## 为什么要手搓
 *
 * 原生 `<select>` 在 Windows 上是系统渲染：深蓝高亮、下拉列表宽度跟触发器对不齐、
 * 边框样式不受 Tailwind 控制 —— B 端没法接受。这个组件用 `div/button/ul` 复刻
 * 触发器 + 下拉面板，样式全部走项目 token。
 *
 * ## 与项目约定的对齐
 *
 * - 圆角用 `rounded-DEFAULT`（= 1rem）而不是字面的 `rounded-lg` —— 本项目的
 *   `tailwind.config.ts` **覆盖**了 borderRadius 刻度（DEFAULT 1rem / lg 2rem /
 *   xl 3rem），写 `rounded-lg` 会得到 2rem 的大圆角，和别的输入框不一致；
 * - 下拉面板是浮层，层级 `z-50`（`harness/conventions/b-end-layout.md` §3：浮层 ≥ z-50）；
 * - 面板 `max-h-60 overflow-y-auto` 只在**组件文件**里 —— 布局守卫只扫
 *   `app/(console)` 下的源码，浮层的局部滚动不算「页面嵌套滚动」；
 * - 触发器是 `<button type="button">`：键盘可达、Enter/Space 可开合，
 *   并补了 Escape 关闭与点击外部关闭（`mousedown` 监听）。
 *
 * ⚠️ 选项 label 原样渲染 —— 分类那种带 emoji 的文案（「🏸 运动活力 (Sports)」）
 * 不需要特殊处理，就是普通文本。
 */

export interface CustomSelectOption {
  value: string;
  label: string;
}

export function CustomSelect({
  value,
  onChange,
  options,
  placeholder = "请选择",
  ariaLabel,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  options: CustomSelectOption[];
  placeholder?: string;
  ariaLabel: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // 点击组件外部自动关闭
  useEffect(() => {
    if (!open) return;
    function onDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // Escape 关闭
  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const selected = options.find((o) => o.value === value);

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="flex h-11 w-full items-center justify-between gap-2 rounded-DEFAULT border border-slate-300 bg-white px-3 py-2 text-left font-body-md text-body-md text-on-surface transition-colors hover:border-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
      >
        <span className={selected ? "truncate" : "truncate text-slate-400"}>
          {selected ? selected.label : placeholder}
        </span>
        <span
          className={`material-symbols-outlined shrink-0 text-[18px] text-slate-400 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        >
          expand_more
        </span>
      </button>

      {open ? (
        <ul
          role="listbox"
          aria-label={ariaLabel}
          className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-DEFAULT border border-slate-200 bg-white py-1 shadow-lg"
        >
          {options.map((option) => {
            const active = option.value === value;
            return (
              <li key={option.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center px-3 py-2 text-left font-body-md text-body-md transition-colors hover:bg-slate-100 ${
                    active
                      ? "bg-indigo-50 font-semibold text-indigo-600"
                      : "text-on-surface"
                  }`}
                >
                  <span className="truncate">{option.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
