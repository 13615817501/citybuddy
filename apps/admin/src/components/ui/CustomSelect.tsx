"use client";

import { useEffect, useRef, useState } from "react";
import {
  controlActive,
  controlFocus,
  controlHeight,
  controlHover,
  controlSurface,
  controlText,
} from "./control-styles";

/**
 * 轻量级自定义 Select（验收第十一轮引入，第十四轮后按 AntD / Element Plus 的
 * 质感规范重做：阴影、聚焦光环、chevron 旋转、面板入场动画、选中对勾）。
 *
 * ## 为什么要手搓
 *
 * 原生 `<select>` 在 Windows 上是系统渲染：深蓝高亮、下拉列表宽度跟触发器对不齐、
 * 边框样式不受 Tailwind 控制 —— B 端没法接受。这个组件用 `div/button/ul` 复刻
 * 触发器 + 下拉面板，不引任何第三方 UI 库。
 *
 * ## 与项目约定的对齐
 *
 * - **圆角不写字面的 `rounded-lg`**：本项目的 `tailwind.config.ts` 覆盖了
 *   borderRadius 刻度（DEFAULT 1rem / lg 2rem / xl 3rem），写 `rounded-lg` 会得到
 *   2rem 的大圆角，和同排 1rem 的输入框打架。触发器与面板用 `rounded-DEFAULT`
 *   （= 1rem，与表单其它输入框同刻度），选项用默认刻度的 `rounded-md`（6px）——
 *   「面板圆角 > 选项圆角 + 面板内留 p-1」正是 Element Plus 的做法；
 * - 下拉面板是浮层，层级 `z-50`（`harness/conventions/b-end-layout.md` §3：浮层 ≥ z-50）；
 * - 面板 `max-h-60 overflow-y-auto` + `overscroll-contain` 只在**组件文件**里 ——
 *   布局守卫只扫 `app/(console)` 下的源码，浮层的局部滚动不算「页面嵌套滚动」；
 *   `overscroll-contain` 保证滚到底不会把外层页面带着滚；
 * - 触发器是 `<button type="button">`：键盘可达、Enter/Space 可开合，
 *   并补了 Escape 关闭与点击外部关闭（`mousedown` 监听）；
 * - chevron 与对勾都是**手写内联 SVG**，不用字体连字图标 —— 连字原文会被读进
 *   accessible name（0007c 的 e2e 就栽在这上面），SVG 没有这个问题。
 *
 * 面板入场动画走 tailwind config 里 extend 的 `animate-select-in`
 * （淡入 + 4px 下落，200ms）—— 不装 tailwindcss-animate 之类的插件。
 */

export interface CustomSelectOption {
  value: string;
  label: string;
}

/** 手绘 chevron —— 比字体图标线条更细更稳，旋转动画也不会抖。 */
function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ease-out ${
        open ? "rotate-180" : ""
      }`}
    >
      <path
        d="M4 6l4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 选中项右侧的小对勾（手写 SVG，项目没有图标库）。 */
function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-600"
    >
      <path
        d="M3.5 8.5l3 3 6-6.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CustomSelect({
  value,
  onChange,
  options,
  placeholder = "请选择",
  ariaLabel,
  disabled = false,
  embedded = false,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  options: CustomSelectOption[];
  placeholder?: string;
  ariaLabel: string;
  disabled?: boolean;
  /**
   * 嵌入复合控件（如「费用模式 | 金额」盒）时用：外壳已经提供了白底/描边/聚焦光环，
   * 触发器就不再画自己的边框与阴影，高度撑满外壳（`h-full`），避免框里套框。
   */
  embedded?: boolean;
  /** 根节点附加类（嵌入复合控件时传 `h-full` 让触发器与外壳同高）。 */
  className?: string;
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
    <div ref={rootRef} className={`relative min-w-0 ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={
          embedded
            ? // 嵌在复合外壳里：边框/阴影/光环都由外壳给，这里只留排版与高度撑满
              `flex h-full w-full items-center justify-between gap-2 px-3 py-2 text-left outline-none ${controlText} disabled:cursor-not-allowed disabled:opacity-60`
            : `${controlSurface} ${controlHeight} flex w-full items-center justify-between gap-2 px-3 py-2 text-left ${controlText} disabled:cursor-not-allowed disabled:opacity-60 disabled:shadow-none ${
                // 展开 = 聚焦：边框与光环必须和原生输入框聚焦时逐字一致
                open ? controlActive : `${controlHover} ${controlFocus}`
              }`
        }
      >
        <span
          className={`truncate ${selected ? "text-on-surface" : "text-slate-400"}`}
        >
          {selected ? selected.label : placeholder}
        </span>
        <ChevronIcon open={open} />
      </button>

      {open ? (
        <ul
          role="listbox"
          aria-label={ariaLabel}
          className="animate-select-in absolute z-50 mt-1.5 max-h-60 w-full min-w-[7rem] overflow-y-auto overscroll-contain rounded-DEFAULT border border-slate-100 bg-white p-1 shadow-lg shadow-slate-200/50"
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
                  className={`relative flex w-full items-center rounded-md px-3 py-2 text-left font-body-md text-body-md transition-colors duration-150 hover:bg-slate-100 ${
                    active
                      ? "bg-indigo-50 font-medium text-indigo-600 hover:bg-indigo-50"
                      : "text-slate-700"
                  }`}
                >
                  {/* 不截断（验收第十九轮：窄触发器下「0…」太丑）—— 面板有 min-w，
                      标签再长也只是把面板撑宽，不会出省略号 */}
                  <span className="whitespace-nowrap pr-6">{option.label}</span>
                  {active ? <CheckIcon /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
