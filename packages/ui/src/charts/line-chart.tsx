import type { ReactNode } from "react";

/**
 * 双序列折线图（SVG）—— B 端共享组件（0011）。
 *
 * ## 为什么手写而不引图表库
 *
 * `packages/ui` 已有先例：`charts/grouped-bar-chart.tsx`（0010a 的评测快照）
 * 是**手写 SVG、零图表依赖**的。这张图沿用同一条路线 ——
 * 引入 recharts/echarts 会带来包体与供应链成本，而 MVP 只需要「两条折线 + 30 个日刻度」。
 *
 * ## 几何对齐
 *
 * 画布尺寸、四边留白、网格线数、字号**与 `grouped-bar-chart` 同一套常量**
 * —— 两张图放在同一页上看起来是同一套东西，不是「重新设计了一个差不多的」。
 *
 * ## 悬浮提示
 *
 * 用 SVG 原生 `<title>`（零 JS、键盘可达、读屏能念出来），与
 * `grouped-bar-chart` 同一做法。不自绘 tooltip div（那要挂 mousemove 监听，
 * 还会把组件变成必须 `"use client"`）。
 *
 * ## 数据属性
 *
 * 每个数据点都带 `data-point` / `data-series` / `data-value` ——
 * e2e 能直接断言「第几天是几个人」，不用去解析 SVG 文本。
 */

/** 横轴上的一个刻度（一天）。 */
export interface LineChartTick {
  /** 稳定标识（`data-tick` 与 tooltip 用），一般是 `YYYY-MM-DD` */
  key: string;
  /** 轴上的短标签（留空则不画文字，只留刻度线） */
  short?: string;
  /** tooltip 里的完整标签 */
  label: string;
}

/** 一条折线（一个序列）。 */
export interface LineChartSeries {
  key: string;
  name: string;
  /**
   * 折线的描边色 —— **Tailwind 类名**（如 `stroke-primary`）。
   *
   * ⚠️ 传类名而不是 hex：类名能进 Tailwind 的 content 扫描，
   * 颜色跟 B 端 token 保持一致；硬编码 hex 就是第二套配色。
   */
  strokeClass: string;
  /** 每个刻度上的取值（与 `ticks` 等长） */
  values: number[];
  /** 自定义 tooltip 文案；不给就用「序列名 · 刻度：值」 */
  tip?: (tickKey: string, value: number) => string;
}

export interface LineChartProps {
  ticks: LineChartTick[];
  series: LineChartSeries[];
  /** 无障碍标签（读屏念这个） */
  ariaLabel: string;
  /** y 轴上限；不给则取数据最大值 × 1.18 */
  max?: number;
  /** 数值格式化 */
  format?: (value: number) => string;
  /** 图例 */
  legend?: ReactNode;
  className?: string;
}

// ---- 几何常量（与 grouped-bar-chart 对齐） -------------------------
const W = 420;
const H = 210;
const PAD_L = 34;
const PAD_R = 10;
const PAD_T = 12;
const PAD_B = 46;
const PLOT_W = W - PAD_L - PAD_R;
const PLOT_H = H - PAD_T - PAD_B;
/** 网格线数量（0 → max 之间分几段） */
const GRID_STEPS = 4;
/** 数据点圆点半径 */
const DOT_R = 2.2;
/** 刻度线长度 */
const TICK_LEN = 4;
/**
 * **每隔几个刻度画一次文字标签** —— 30 个日标签全画会糊成一片。
 *
 * ⚠️ 刻度线与 `data-tick` **一个不少**（30 个都在），
 * 只是文字抽稀 —— 横轴刻度仍是 30 天。
 */
const LABEL_EVERY = 5;

export function LineChart({
  ticks,
  series,
  ariaLabel,
  max,
  format,
  legend,
  className = "",
}: LineChartProps) {
  const fmt = format ?? ((value: number) => String(value));
  const values = series.flatMap((s) => s.values);
  const scaleMax = max ?? (Math.max(...values, 0) * 1.18 || 1);
  const n = ticks.length;
  // 单点时把它放在中间（分母不能是 0）
  const step = n > 1 ? PLOT_W / (n - 1) : 0;
  const x = (i: number) => PAD_L + (n > 1 ? step * i : PLOT_W / 2);
  const y = (value: number) => PAD_T + PLOT_H - (value / scaleMax) * PLOT_H;

  return (
    <div className={className}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
        className="block w-full overflow-visible"
      >
        {/* 网格 + y 轴刻度 */}
        {Array.from({ length: GRID_STEPS + 1 }, (_, i) => {
          const value = (scaleMax / GRID_STEPS) * i;
          const yy = y(value);
          return (
            <g key={`grid-${i}`}>
              <line
                x1={PAD_L}
                y1={yy}
                x2={W - PAD_R}
                y2={yy}
                strokeWidth="1"
                className="stroke-outline-variant"
              />
              <text
                x={PAD_L - 6}
                y={yy + 3.5}
                textAnchor="end"
                className="fill-on-surface-variant text-[10px] tabular-nums"
              >
                {fmt(value)}
              </text>
            </g>
          );
        })}

        {/* 横轴刻度（**一个不少** —— 30 天就是 30 个 `data-tick`） */}
        <g data-chart-ticks="true">
          {ticks.map((tick, i) => (
            <g key={tick.key} data-tick={tick.key}>
              <line
                x1={x(i)}
                y1={PAD_T + PLOT_H}
                x2={x(i)}
                y2={PAD_T + PLOT_H + TICK_LEN}
                strokeWidth="1"
                className="stroke-outline-variant"
              />
              {(i % LABEL_EVERY === 0 || i === n - 1) && tick.short ? (
                <text
                  x={x(i)}
                  y={H - PAD_B + 16}
                  textAnchor="middle"
                  className="fill-on-surface-variant text-[10px] tabular-nums"
                >
                  {tick.short}
                </text>
              ) : null}
            </g>
          ))}
        </g>

        {/* 折线 + 数据点 */}
        {series.map((s) => (
          <g key={s.key}>
            <polyline
              points={s.values
                .map((value, i) => `${x(i)},${y(value)}`)
                .join(" ")}
              fill="none"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              className={s.strokeClass}
            />
            {s.values.map((value, i) => {
              const tick = ticks[i];
              const tip =
                s.tip?.(tick.key, value) ??
                `${s.name} · ${tick.label}：${fmt(value)}`;
              return (
                <g
                  key={`${s.key}-${tick.key}`}
                  data-point={tick.key}
                  data-series={s.key}
                  data-value={value}
                >
                  <title>{tip}</title>
                  <circle
                    cx={x(i)}
                    cy={y(value)}
                    r={DOT_R}
                    className={s.strokeClass}
                  />
                </g>
              );
            })}
          </g>
        ))}

        {/* 基线 */}
        <line
          x1={PAD_L}
          y1={PAD_T + PLOT_H}
          x2={W - PAD_R}
          y2={PAD_T + PLOT_H}
          strokeWidth="1"
          className="stroke-outline"
        />
      </svg>
      {legend}
    </div>
  );
}
