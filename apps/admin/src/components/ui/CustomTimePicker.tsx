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
 * 自定义时间选择器（验收第十七轮引入，第二十轮极简重构，第二十二轮按 AntD
 * TimePicker 结构重写）。
 *
 * ## 形态（第二十二轮定稿）
 *
 * - 触发器 = **一个完整的输入框**（白底 + 细灰边 + 同款圆角阴影）：
 *   **纯文字** —— 未选时是传入的占位（区间里分别传「开始时间」「结束时间」，
 *   两个框都写「时 : 分」太重复），选过之后显示 `HH : mm`；
 *   时钟图标**只在区间里最左那个框内**（第二十四轮：Label 旁不放、两个框也不各放一个），
 *   框内绝对定位 + `pointer-events-none`，文字用 `pl-9` 让开；
 * - 面板 = 一个整体弹窗，内部**左右两列**（左 00–23、右 00–59），
 *   两列等宽、数字居中、各带一个极简表头（「时」「分」，`text-xs text-slate-400`），
 *   列内 `max-h-[200px] overflow-y-auto` 滚动；
 *   **两列之间没有悬空的冒号** —— 上一版那个 `self-center` 的冒号是渲染残留，
 *   现在列与列之间用一条细分隔线（`border-l border-slate-100`）；
 * - 点某个数字只填对应位、**面板不关**（还要选另一位），点外面 / Escape 才关。
 *
 * ## 与其它下拉一致
 *
 * 面板样式与 `CustomSelect` 逐项同款（白底、`border-slate-100`、
 * `shadow-lg shadow-slate-200/50`、入场动画 `animate-select-in`、`z-50`），
 * 触发器与普通输入框同一套 `control-styles` 配方。
 *
 * ⚠️ **传值契约不变**：对外仍是 `HH:mm` 字符串，后端字段一个字没动。
 */

const HH_MM = /^([01]\d|2[0-3]):([0-5]\d)$/;

const pad = (n: number) => `${n}`.padStart(2, "0");

const HOURS = Array.from({ length: 24 }, (_, h) => pad(h));
const MINUTES = Array.from({ length: 60 }, (_, m) => pad(m));

export function CustomTimePicker({
  value,
  onChange,
  ariaLabel,
  id,
  placeholder = "时 : 分",
  icon,
  error = false,
  onBlur: onBlurProp,
}: {
  /** `HH:mm`；空串 = 未填 */
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  /** 触发器 id（表单用它做「聚焦到第一个报错字段」） */
  id?: string;
  /** 未选择时的占位（区间里分别传「开始时间」「结束时间」——两个框都写「时 : 分」太重复） */
  placeholder?: string;
  /**
   * 触发器左侧的图标（Material Symbols 名）——
   * **只在区间里最左那个框放**，两个框各一个时钟图标太吵（第二十四轮）。
   */
  icon?: string;
  /** 报错态：红边 + 红晕（规范 §4「输入框报错态」） */
  error?: boolean;
  /** 焦点离开控件时触发（表单在失焦时校验时间区间，见 b-end-form-validation.md §2） */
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

  /** 数字滚轮里的一格（等宽居中）。 */
  function columnButtonClass(active: boolean): string {
    return `flex w-full items-center justify-center rounded-md py-1.5 font-body-md text-body-md transition-colors duration-150 hover:bg-slate-100 ${
      active ? "bg-indigo-50 font-medium text-indigo-600" : "text-slate-700"
    }`;
  }

  /** 一列（表头 + 滚轮）。 */
  function column(
    title: string,
    listLabel: string,
    values: string[],
    current: string,
    pick: (v: string) => void,
  ) {
    return (
      <div className="flex w-20 flex-col">
        <span className="pb-1 text-center text-xs text-slate-400">{title}</span>
        <ul
          role="listbox"
          aria-label={listLabel}
          className="max-h-[200px] w-20 overflow-y-auto overscroll-contain"
        >
          {values.map((v) => (
            <li key={v}>
              <button
                type="button"
                role="option"
                aria-selected={v === current}
                onClick={() => pick(v)}
                className={columnButtonClass(v === current)}
              >
                {v}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      {/* 触发器 = 一个完整输入框：**纯文字**（时钟图标不放框里 —— 区间里两个框
          各塞一个时钟图标太吵，图标统一放在「活动时段」标签旁） */}
      <button
        type="button"
        id={id}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onBlur={(event) => {
          const next = event.relatedTarget as Node | null;
          if (next && rootRef.current?.contains(next)) return;
          onBlurProp?.();
        }}
        className={`${controlSurface} ${controlHeight} relative flex w-full items-center gap-2 ${
          icon ? "pl-9 pr-3" : "px-3"
        } text-left ${controlText} ${
          open
            ? controlActive
            : error
              ? // 报错态替换聚焦态的紫（两个 focus:border-* 同时挂着谁生效不可靠）
                "border-rose-500 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20"
              : `${controlHover} ${controlFocus}`
        }`}
      >
        {icon ? (
          <span
            aria-hidden="true"
            className="material-symbols-outlined pointer-events-none absolute left-3 top-2.5 text-on-surface-variant text-[18px]"
          >
            {icon}
          </span>
        ) : null}
        <span
          className={`font-body-md text-body-md ${
            hour && minute ? "text-on-surface" : "text-slate-400"
          }`}
        >
          {hour && minute ? `${hour} : ${minute}` : placeholder}
        </span>
      </button>

      {open ? (
        <div className="animate-select-in absolute left-0 top-full z-50 mt-1.5 flex items-start gap-2 rounded-DEFAULT border border-slate-100 bg-white p-1 shadow-lg shadow-slate-200/50">
          {column("时", `${ariaLabel}小时`, HOURS, hour, (v) =>
            onChange(`${v}:${minute || "00"}`),
          )}
          {/* 两列之间一条细分隔线（不再有悬空的冒号） */}
          <span
            aria-hidden="true"
            className="h-40 w-px shrink-0 bg-slate-100"
          />
          {column("分", `${ariaLabel}分钟`, MINUTES, minute, (v) =>
            onChange(`${hour || "00"}:${v}`),
          )}
        </div>
      ) : null}
    </div>
  );
}
