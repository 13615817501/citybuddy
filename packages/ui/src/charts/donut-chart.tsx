import type { ReactNode } from "react";

/**
 * 环图（SVG）—— B 端共享组件（0011 · UI 收口 2026-12-18 重做配色与比例）。
 *
 * ## 空数据不画环
 *
 * `segments` 为空（或总值为 0）时**什么都不渲染** ——
 * 「没有活动」是一个真实状态，该由调用方给空态文案，而不是画一个空环。
 * 规格原话：不画空环图，也不显示编造的品类。
 *
 * ## 颜色由调用方决定
 *
 * 组件收 `colorByGroup` 映射（键是 segment 的 `key`），**不内置业务语义色** ——
 * ui 包不该知道「运动」该是紫色。调用方（admin）按自己的色板传进来。
 *
 * ⚠️ **必须传 `text-*`（文字色）类名，不是 `fill-*`**：
 * 环是**描边**出来的（`fill="none"` + `stroke="currentColor"`）。
 * 之前这版传的是 `fill-primary` —— CSS 类**盖过** `fill="none"` 这个呈现属性，
 * 圆环被填成了实心大饼（刺眼的荧光绿大圆就是这么来的）。
 * 传 `text-*` 才能让 `currentColor` 同时喂给描边和中心之外的元素。
 *
 * ## 悬浮提示
 *
 * SVG 原生 `<title>`，与 `grouped-bar-chart` / `line-chart` 同一做法。
 */

/** 环图里的一段（一个品类）。 */
export interface DonutSegment {
  /** 稳定标识（`data-segment` 与 tooltip 用） */
  key: string;
  /** 展示名（tooltip 与图例用） */
  label: string;
  /** 数量 */
  value: number;
  /** 兜底颜色（Tailwind 文字色类名）；`colorByGroup` 里没有这个 key 时用它 */
  colorClass?: string;
}

export interface DonutChartProps {
  segments: DonutSegment[];
  /**
   * **按段指定颜色**（可选）—— 键是 segment 的 `key`，值是 Tailwind **文字色**类名。
   *
   * ⚠️ 与 `grouped-bar-chart` 的 `fillByGroup` 同一约定：
   * 传类名而不是 hex，颜色跟 B 端 token 走。
   */
  colorByGroup?: Record<string, string>;
  /** 中心显示的总数；不给则用各段之和 */
  total?: number;
  /** 中心总数下方的说明文字 */
  centerCaption?: string;
  /** 无障碍标签（读屏念这个） */
  ariaLabel: string;
  /** 图例 */
  legend?: ReactNode;
  className?: string;
}

// ---- 几何常量 -------------------------------------------------------
const W = 200;
const H = 200;
const CX = W / 2;
const CY = H / 2;
/** 环的中半径（外半径 85 / 内半径 60 —— 设计稿比例） */
const R = 72.5;
/** 环的宽度 = 外半径 − 内半径 */
const STROKE_W = 25;
/** 段与段之间的缝隙（占周长的比例） */
const GAP_RATIO = 0.014;

export function DonutChart({
  segments,
  colorByGroup,
  total,
  centerCaption,
  ariaLabel,
  legend,
  className = "",
}: DonutChartProps) {
  const sum = segments.reduce((acc, segment) => acc + segment.value, 0);
  // ⚠️ **空数据 / 全 0 → 什么都不画** —— 空态由调用方渲染（规格：不画空环图）
  if (segments.length === 0 || sum <= 0) return null;

  const circumference = 2 * Math.PI * R;
  const gap = circumference * GAP_RATIO;
  let offset = 0;

  return (
    <div className={className}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
        className="block w-full"
      >
        {segments.map((segment) => {
          if (segment.value <= 0) return null;
          const length = (segment.value / sum) * circumference;
          // 每段都从「起点」画起，后一段用 dashoffset 往回挪
          const dash = Math.max(length - gap, 0.5);
          const currentOffset = offset;
          offset += length;
          const tip = `${segment.label}：${segment.value}`;
          return (
            <g
              key={segment.key}
              data-segment={segment.key}
              data-value={segment.value}
            >
              <title>{tip}</title>
              <circle
                cx={CX}
                cy={CY}
                r={R}
                fill="none"
                stroke="currentColor"
                strokeWidth={STROKE_W}
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-currentOffset}
                // 从 12 点方向开始画
                transform={`rotate(-90 ${CX} ${CY})`}
                className={
                  colorByGroup?.[segment.key] ??
                  segment.colorClass ??
                  "text-primary"
                }
              />
            </g>
          );
        })}

        {/* 中心总数 */}
        <text
          x={CX}
          y={CY - 2}
          textAnchor="middle"
          className="fill-on-surface text-[24px] font-semibold tabular-nums"
        >
          {total ?? sum}
        </text>
        {centerCaption ? (
          <text
            x={CX}
            y={CY + 17}
            textAnchor="middle"
            className="fill-on-surface-variant text-[12px]"
          >
            {centerCaption}
          </text>
        ) : null}
      </svg>
      {legend}
    </div>
  );
}
