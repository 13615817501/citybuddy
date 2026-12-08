"use client";

import { useEffect, useRef, useState } from "react";
import { CustomSelect } from "./CustomSelect";
import {
  controlFocus,
  controlHeight,
  controlHover,
  controlSurface,
  controlText,
} from "./control-styles";

/**
 * 自定义时间选择器（验收第十七轮：替掉原生 `type="time"`）。
 *
 * ## 构造
 *
 * - 触发器外壳与普通输入框**逐字同款**（`control-styles`），左侧时钟图标；
 *   它是个**文本输入**：可以直接敲 `HH:mm`，点击 / 聚焦弹自己的 Popover；
 * - Popover 里**复用 `CustomSelect`**：一个选小时（00–23）、一个选分钟
 *   （默认步长 5）；当前分钟若不在步长格子上（比如手敲的 16:37），
 *   临时把这一格补进选项里，避免下拉显示成 placeholder 骗人说「没选」；
 * - 失焦收敛：敲了非法值就回退到父组件真值（与人数 / 日期输入同一手法）。
 *
 * ⚠️ **传值契约不变**：对外仍是 `HH:mm` 字符串，后端字段一个字没动。
 */

const HH_MM = /^([01]\d|2[0-3]):([0-5]\d)$/;

const pad = (n: number) => `${n}`.padStart(2, "0");

/** 分钟选项：0 到 59 按步长取；当前值不在格子上就临时补一格。 */
function minuteOptions(current: string, step: number) {
  const base: string[] = [];
  for (let m = 0; m < 60; m += step) base.push(pad(m));
  if (current && !base.includes(current)) base.push(current);
  base.sort();
  return base.map((m) => ({ value: m, label: m }));
}

const HOURS = Array.from({ length: 24 }, (_, h) => ({
  value: pad(h),
  label: pad(h),
}));

export function CustomTimePicker({
  value,
  onChange,
  ariaLabel,
  placeholder = "请选择",
  minuteStep = 5,
}: {
  /** `HH:mm`；空串 = 未填 */
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  minuteStep?: 5 | 15;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(value);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setText(value);
  }, [value]);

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

  /**
   * 失焦收敛：非法 / 空 → 显示回退到父组件真值。
   *
   * ⚠️ 焦点移进 Popover（两个 CustomSelect）时**不能关** —— 触发器是 input，
   * 点下拉的 mousedown 会先触发 blur；无条件关闭会让面板在 click 落地前卸载，
   * 用户永远选不中小时/分钟（与 CustomDatePicker 同一个坑）。
   */
  function onBlur(event: React.FocusEvent<HTMLInputElement>) {
    const next = event.relatedTarget as Node | null;
    if (next && rootRef.current?.contains(next)) return;
    setOpen(false);
    setText(value);
  }

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <div className="relative min-w-0">
        <span
          aria-hidden="true"
          className="material-symbols-outlined pointer-events-none absolute left-3 top-2.5 text-on-surface-variant text-[18px]"
        >
          schedule
        </span>
        <input
          aria-label={ariaLabel}
          inputMode="numeric"
          placeholder={placeholder}
          value={text}
          onChange={(e) => {
            const raw = e.target.value;
            setText(raw);
            if (HH_MM.test(raw.trim())) onChange(raw.trim());
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={onBlur}
          className={`${controlSurface} ${controlHover} ${controlFocus} ${controlHeight} w-full pl-10 pr-3 ${controlText}`}
        />
      </div>

      {open ? (
        <div className="animate-select-in absolute left-0 top-full z-50 mt-1.5 w-56 rounded-lg border border-slate-100 bg-white p-space-sm shadow-xl shadow-slate-200/50">
          {/* 时 : 分 排成一个整体（验收第十九轮），中间灰冒号对齐触发器中线 */}
          <div className="flex items-end gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="px-1 font-label-sm text-label-sm text-on-surface-variant">
                小时
              </span>
              <CustomSelect
                ariaLabel={`${ariaLabel}小时`}
                placeholder="请选择"
                value={hour}
                onChange={(h) => onChange(`${h}:${minute || "00"}`)}
                options={HOURS}
              />
            </div>
            <span
              aria-hidden="true"
              className="pb-3 font-body-md text-body-md text-slate-400"
            >
              :
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="px-1 font-label-sm text-label-sm text-on-surface-variant">
                分钟
              </span>
              <CustomSelect
                ariaLabel={`${ariaLabel}分钟`}
                placeholder="请选择"
                value={minute}
                onChange={(m) => onChange(`${hour || "00"}:${m}`)}
                options={minuteOptions(minute, minuteStep)}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
