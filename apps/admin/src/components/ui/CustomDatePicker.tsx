"use client";

import { useEffect, useRef, useState } from "react";
import { format, isValid, parseISO } from "date-fns";
import { zhCN } from "date-fns/locale";
import { DayPicker } from "react-day-picker";
import {
  controlFocus,
  controlHeight,
  controlHover,
  controlSurface,
  controlText,
} from "./control-styles";

/**
 * 自定义日期选择器（验收第十七轮：替掉原生 `type="date"`）。
 *
 * ## 为什么不用原生控件
 *
 * Windows 上原生日历面板是系统渲染：深蓝高亮 + 黑边，CSS 深度定制不到，
 * 和 B 端的白底紫调完全两套语言。这里用**无头**库 `react-day-picker`
 * （只出结构与语义，样式全由我们给）+ `date-fns` 做解析与中文文案。
 *
 * ## 交互约定
 *
 * - 触发器外壳与普通输入框**逐字同款**（`control-styles` 同一套配方），
 *   左侧日历图标；它是个**文本输入**：可以直接敲 `YYYY-MM-DD`，
 *   点击 / 聚焦则弹自己的 Popover（不唤起任何原生面板）；
 * - 失焦收敛：敲了非法值就回退到父组件的真值（与人数输入框同一手法），
 *   「日期不合法」的红字仍由表单 `validate()` 统一给；
 * - 面板 `z-50`（浮层规范）、`rounded-lg`（= B 端卡片圆角 2rem，与表单卡同刻度；
 *   不是字面意义的「小圆角」—— 本项目 borderRadius 被设计稿覆盖过）、
 *   `shadow-lg shadow-slate-200/50`、入场动画复用 `animate-select-in`；
 * - 选中日 = `bg-indigo-600` 白字（不是系统蓝）；今天 = 浅紫描边 + 加粗紫字；
 * - 月份切换箭头用 Material Symbols 的 chevron（覆盖 `components.Chevron`），
 *   比库自带的细线 SVG 更贴合全站图标语言；
 * - `min` 之外的日期禁用（`disabled`），点不动也看得出点不动。
 *
 * ⚠️ **传值契约不变**：对外仍是 `YYYY-MM-DD` 字符串，后端字段一个字没动。
 */

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `YYYY-MM-DD` → Date；非法返回 null。 */
function parseDay(value: string): Date | null {
  if (!ISO_DAY.test(value.trim())) return null;
  const parsed = parseISO(value.trim());
  return isValid(parsed) ? parsed : null;
}

const navButtonClass =
  "flex h-8 w-8 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-slate-100 hover:text-on-surface disabled:cursor-not-allowed disabled:opacity-40";

/**
 * react-day-picker v10 的样式表 —— 键名是库的 `UI / DayFlag / SelectionState` 枚举值。
 * ⚠️ `selected` / `today` 这些**修饰类挂在日期格（cell）上**，按钮是它的子节点，
 * 所以用 `[&>button]:…` 任意变体把样式递进去。
 */
const pickerClassNames = {
  root: "relative",
  months: "flex",
  month: "relative flex flex-col gap-2",
  month_caption: "flex h-9 items-center justify-center",
  caption_label: "font-body-md text-body-md font-semibold text-on-surface",
  nav: "absolute inset-x-1 top-0 flex items-center justify-between",
  button_previous: navButtonClass,
  button_next: navButtonClass,
  month_grid: "w-full border-collapse",
  weekdays: "grid grid-cols-7",
  weekday:
    "pb-1 text-center font-label-sm text-label-sm text-on-surface-variant",
  weeks: "grid",
  week: "grid grid-cols-7",
  day: "p-0.5 text-center",
  day_button:
    "mx-auto flex h-9 w-9 items-center justify-center rounded-md font-body-md text-body-md text-on-surface transition-colors hover:bg-slate-100",
  selected:
    "[&>button]:bg-indigo-600 [&>button]:text-white [&>button]:hover:bg-indigo-600",
  // 今天（未被选中时）：**实心浅紫方底 + 紫字加粗**，不用细描边圈（验收第十八轮
  // 嫌圈太弱）。不给深紫是因为「选中日」才是唯一的深紫 —— 否则选了别的日期时
  // 面板上会出现两块深紫，看不出到底选了哪天
  today:
    "[&>button]:bg-indigo-50 [&>button]:font-semibold [&>button]:text-indigo-600",
  outside: "[&>button]:text-slate-300",
  disabled:
    "[&>button]:cursor-not-allowed [&>button]:text-slate-300 [&>button]:hover:bg-transparent",
} as const;

export function CustomDatePicker({
  value,
  onChange,
  min,
  ariaLabel,
  id,
  error = false,
  onBlur: onBlurProp,
  placeholder = "请选择日期",
}: {
  /** `YYYY-MM-DD`；空串 = 未选 */
  value: string;
  onChange: (value: string) => void;
  /** 最早可选日期（`YYYY-MM-DD`），省略 = 不限 */
  min?: string;
  ariaLabel: string;
  /** 输入框 id（表单用它做「聚焦到第一个报错字段」） */
  id?: string;
  /** 报错态：红边 + 红晕（规范 §4「输入框报错态」） */
  error?: boolean;
  /** 失焦回调（表单在失焦时做格式校验，见 b-end-form-validation.md §2） */
  onBlur?: () => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(value);
  const rootRef = useRef<HTMLDivElement>(null);

  // 父组件的真值变了（比如失焦收敛、重置表单）→ 显示跟着回真值
  useEffect(() => {
    setText(value);
  }, [value]);

  // 点击外部关闭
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

  const selectedDate = parseDay(value);
  const minDate = min ? parseDay(min) : null;

  /**
   * 失焦收敛：非法 / 空 → 显示回退到父组件真值（真值合法性由表单 validate 判）。
   *
   * ⚠️ **焦点移进 Popover 时不能关**（e2e 截图抓到的真 bug）：触发器是 input，
   * 点日格/月份箭头的 mousedown 会先触发 input 的 blur；若在这里无条件 setOpen(false)，
   * 面板在 click 落地前就卸载了 —— 用户永远选不中日期。`relatedTarget` 落在
   * 本组件内（日格按钮、箭头）就说明焦点是进了面板，放行。
   */
  function onBlur(event: React.FocusEvent<HTMLInputElement>) {
    const next = event.relatedTarget as Node | null;
    if (next && rootRef.current?.contains(next)) return;
    setOpen(false);
    setText(value);
    onBlurProp?.();
  }

  return (
    <div ref={rootRef} className="relative min-w-0">
      <div className="relative min-w-0">
        <span
          aria-hidden="true"
          className="material-symbols-outlined pointer-events-none absolute left-3 top-2.5 text-on-surface-variant text-[18px]"
        >
          calendar_today
        </span>
        <input
          id={id}
          aria-label={ariaLabel}
          inputMode="numeric"
          placeholder={placeholder}
          value={text}
          onChange={(e) => {
            const raw = e.target.value;
            setText(raw);
            const parsed = parseDay(raw);
            if (parsed) onChange(format(parsed, "yyyy-MM-dd"));
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={onBlur}
          className={`${controlSurface} ${controlHover} ${controlHeight} w-full pl-10 pr-3 ${controlText} ${
            // 报错态替换聚焦态的紫（两个 focus:border-* 同时挂着谁生效不可靠）
            error
              ? "border-rose-500 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20"
              : controlFocus
          }`}
        />
      </div>

      {open ? (
        <div className="animate-select-in absolute left-0 top-full z-50 mt-1.5 rounded-lg border border-slate-100 bg-white p-space-md shadow-xl shadow-slate-200/50">
          <DayPicker
            mode="single"
            locale={zhCN}
            selected={selectedDate ?? undefined}
            defaultMonth={selectedDate ?? new Date()}
            disabled={minDate ? { before: minDate } : undefined}
            onSelect={(day) => {
              if (!day) return;
              onChange(format(day, "yyyy-MM-dd"));
              setOpen(false);
            }}
            formatters={{
              formatCaption: (month) =>
                format(month, "y 年 M 月", { locale: zhCN }),
              formatWeekdayName: (day) =>
                format(day, "EEEEEE", { locale: zhCN }),
            }}
            components={{
              Chevron: ({ orientation }) => (
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined text-[18px]"
                >
                  {orientation === "left" ? "chevron_left" : "chevron_right"}
                </span>
              ),
            }}
            classNames={pickerClassNames}
          />
        </div>
      ) : null}
    </div>
  );
}
