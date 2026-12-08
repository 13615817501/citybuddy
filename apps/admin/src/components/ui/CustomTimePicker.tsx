"use client";

import { useEffect, useRef, useState } from "react";
import {
  controlFocusWithin,
  controlHeight,
  controlHover,
  controlSurface,
} from "./control-styles";

/**
 * 自定义时间选择器（验收第十七轮引入，第二十轮极简重构）。
 *
 * ## 形态（第二十轮定稿）
 *
 * - 触发器 = 与普通输入框同款外壳里的 **`[时 : 分]` 两段**：未选时是浅灰单字
 *   「时」「分」（**不显示 `00`** —— 会误导成半夜；也不写「请选择」—— 太占地方），
 *   点选后变成具体数字；点任一段弹面板；
 * - 面板 = **两列数字滚轮**（左 00–23、右 00–59，经典 TimePicker 形态），
 *   没有「小时/分钟」文字标签（两列本身自明）；列宽 `w-20` 刚好容纳两位数 +
 *   `max-h-48` 滚动（`overscroll-contain` 不滚穿外层）；
 * - 点某个数字只填对应段、**面板不关**（还要选另一段），点外面 / Escape 才关。
 *
 * ## 历史
 *
 * - 十七轮：替掉原生 `type="time"`（Windows 系统面板 CSS 定制不到）；
 * - 十九轮：Popover 里复用 CustomSelect 两列 —— 嵌套触发器 + 标签太臃肿；
 * - 二十轮：去掉中间层，直接双列滚轮（本文件）。
 *
 * ⚠️ **传值契约不变**：对外仍是 `HH:mm` 字符串，后端字段一个字没动。
 * ⚠️ 不提供手敲 —— 时间就是点选的（日期那个控件保留手敲，格式更复杂）。
 */

const HH_MM = /^([01]\d|2[0-3]):([0-5]\d)$/;

const pad = (n: number) => `${n}`.padStart(2, "0");

const HOURS = Array.from({ length: 24 }, (_, h) => pad(h));
const MINUTES = Array.from({ length: 60 }, (_, m) => pad(m));

/** 数字滚轮里的一格。 */
function columnButtonClass(active: boolean): string {
  return `flex w-full items-center justify-center rounded-md py-1.5 font-body-md text-body-md transition-colors duration-150 hover:bg-slate-100 ${
    active ? "bg-indigo-50 font-medium text-indigo-600" : "text-slate-700"
  }`;
}

export function CustomTimePicker({
  value,
  onChange,
  ariaLabel,
  onBlur: onBlurProp,
}: {
  /** `HH:mm`；空串 = 未填 */
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  /** 焦点离开整个控件时触发（表单在失焦时校验时间区间，见 b-end-form-validation.md §2） */
  onBlur?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const matched = HH_MM.exec(value);
  const hour = matched?.[1] ?? "";
  const minute = matched?.[2] ?? "";

  /** 触发器里的段：未选 = 浅灰单字占位，选中 = 数字。 */
  function segmentClass(picked: boolean): string {
    return `w-8 rounded-md py-1 text-center font-body-md text-body-md outline-none transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-indigo-500/20 ${
      picked ? "text-on-surface" : "text-slate-400"
    }`;
  }

  /** 焦点**离开整个控件**（在两段之间移动不算）→ 通知表单做失焦校验。 */
  function onSegmentBlur(event: React.FocusEvent<HTMLButtonElement>) {
    const next = event.relatedTarget as Node | null;
    if (next && rootRef.current?.contains(next)) return;
    onBlurProp?.();
  }

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <div
        className={`${controlSurface} ${controlHover} ${controlFocusWithin} ${controlHeight} relative flex w-full items-center justify-center gap-1 px-3`}
      >
        <span
          aria-hidden="true"
          className="material-symbols-outlined pointer-events-none absolute left-3 top-2.5 text-on-surface-variant text-[18px]"
        >
          schedule
        </span>
        <button
          type="button"
          aria-label={`${ariaLabel}小时`}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          onBlur={onSegmentBlur}
          className={segmentClass(hour !== "")}
        >
          {hour || "时"}
        </button>
        <span aria-hidden="true" className="font-body-md text-slate-400">
          :
        </span>
        <button
          type="button"
          aria-label={`${ariaLabel}分钟`}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          onBlur={onSegmentBlur}
          className={segmentClass(minute !== "")}
        >
          {minute || "分"}
        </button>
      </div>

      {open ? (
        <div className="animate-select-in absolute left-0 top-full z-50 mt-1.5 flex items-stretch gap-1 rounded-lg border border-slate-100 bg-white p-1 shadow-xl shadow-slate-200/50">
          <ul
            role="listbox"
            aria-label={`${ariaLabel}小时`}
            className="max-h-48 w-20 overflow-y-auto overscroll-contain py-1"
          >
            {HOURS.map((h) => (
              <li key={h}>
                <button
                  type="button"
                  role="option"
                  aria-selected={h === hour}
                  onClick={() => onChange(`${h}:${minute || "00"}`)}
                  className={columnButtonClass(h === hour)}
                >
                  {h}
                </button>
              </li>
            ))}
          </ul>
          <span
            aria-hidden="true"
            className="self-center font-body-md text-slate-400"
          >
            :
          </span>
          <ul
            role="listbox"
            aria-label={`${ariaLabel}分钟`}
            className="max-h-48 w-20 overflow-y-auto overscroll-contain py-1"
          >
            {MINUTES.map((m) => (
              <li key={m}>
                <button
                  type="button"
                  role="option"
                  aria-selected={m === minute}
                  onClick={() => onChange(`${hour || "00"}:${m}`)}
                  className={columnButtonClass(m === minute)}
                >
                  {m}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
