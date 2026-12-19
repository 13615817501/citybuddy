"use client";

import { useId, useState } from "react";
import type { ReactNode } from "react";

/**
 * 双序列折线图（SVG）—— B 端共享组件（0011 · UI 收口 2026-12-18 重做质感）。
 *
 * ## 为什么手写而不引图表库
 *
 * `packages/ui` 已有先例：`charts/grouped-bar-chart.tsx`（0010a 的评测快照）
 * 是**手写 SVG、零图表依赖**的。这张图沿用同一条路线 ——
 * 引入 recharts/echarts 会带来包体与供应链成本，而 MVP 只需要「两条折线 + 30 个日刻度」。
 *
 * ## 平滑曲线：Fritsch–Carlson 单调三次插值
 *
 * 设计稿的折线是 `Q/T` 贝塞尔曲线。手写贝塞尔要手调控制点，
 * 遇到「先升后降再升」的数据会**过冲出数据范围**（线跑到图表外）；
 * **单调三次插值（Fritsch–Carlson）**保证：
 *   1. 曲线**不过冲** —— 数值只会在相邻两点之间，不会凭空多出一个峰；
 *   2. 曲线**单调** —— 一段不升的数据不会插值出波浪。
 * 真实数据优先于「好看」：过冲的线等于画了一个不存在的数。
 *
 * ## 悬浮提示：自绘 tooltip（不是 SVG 原生 `<title>`）
 *
 * 原生 `<title>` 是浏览器默认的黄条气泡，样式不可控，也放不下「日期 + 两条序列」。
 * 这里改成**白底圆角阴影**的浮层（设计稿质感）：
 * - 每列一个透明 `<rect>` 热区 → 鼠标移到哪一天就提示哪一天（不用算 offsetX）；
 * - 位置按 viewBox 坐标换算成百分比 → 图表缩放时 tooltip 跟着走。
 *
 * ⚠️ **`"use client"`**：tooltip 需要 `useState` 记 hover 到哪一天。
 * `scripts/check-ui-client-boundary.mjs` 守着这条边界（有 hook 必须带标记）。
 *
 * ## 颜色：类名，不是 hex
 *
 * 序列传的是**文字色类名**（`text-chart-1`）—— 组件用 `stroke="currentColor"` /
 * `fill="currentColor"` 取色，所以颜色跟 B 端 token 走；硬编码 hex 就是第二套配色。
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
   * 折线的描边色 —— **Tailwind 文字色类名**（如 `text-chart-1`）。
   *
   * ⚠️ 传的是 `text-*` 而不是 `stroke-*`：组件内部用 `currentColor` 取色
   * （描边、圆点、渐变面积共用一个颜色），`text-*` 才能同时喂给三者。
   * 传类名而不是 hex：类名能进 Tailwind 的 content 扫描，
   * 颜色跟 B 端 token 保持一致；硬编码 hex 就是第二套配色。
   */
  colorClass: string;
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
const W = 760;
const H = 250;
const PAD_L = 46;
const PAD_R = 14;
const PAD_T = 16;
const PAD_B = 30;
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

/**
 * 一个数据点在画布上的位置。 */
interface Point {
  x: number;
  y: number;
}

/**
 * 「好看的」刻度步长 —— 1 / 1.5 / 2 / 2.5 / 3 / 4 / 5 / 7.5 / 10 × 10^k。
 *
 * ⚠️ **为什么要 nice 刻度**：按「最大值 × 1.18」取 y 轴上限会得到
 * `0 / 4.25 / 8.5 / 12.75 / 17` 这种**没人看的刻度** ——
 * 运营读不出「12.75 意味着什么」，还会以为图上多画了半格。
 * nice 刻度一律是整数（0 / 4 / 8 / 12 / 16），读得懂。
 */
function niceStep(raw: number): number {
  if (!(raw > 0)) return 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].find((s) => norm <= s) ?? 10;
  return step * mag;
}

/**
 * Fritsch–Carlson 单调三次插值 → SVG path 的 `C` 指令。
 *
 * 返回的是**三次贝塞尔**，但控制点由单调切线算出 —— 与设计稿的 `Q/T` 观感一致，
 * 却没有贝塞尔手调控制点的过冲问题。
 */
function monotonePath(points: Point[]): string {
  const n = points.length;
  if (n === 0) return "";
  if (n === 1) return `M ${points[0].x} ${points[0].y}`;

  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    dx[i] = points[i + 1].x - points[i].x;
    slope[i] = (points[i + 1].y - points[i].y) / (dx[i] || 1);
  }

  // 切线：端点取单边斜率，中间点按加权调和平均（权重 = 相邻区间长度）
  const tangent: number[] = new Array(n);
  tangent[0] = slope[0];
  tangent[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (slope[i - 1] * slope[i] <= 0) {
      // 局部极值：切线取 0 → 曲线在这里不产生新的峰/谷（单调性的关键）
      tangent[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangent[i] = (w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i]);
    }
  }

  // Fritsch–Carlson 限幅：切线过长时整体缩放，保证不过冲
  for (let i = 0; i < n - 1; i += 1) {
    if (slope[i] === 0) {
      tangent[i] = 0;
      tangent[i + 1] = 0;
      continue;
    }
    const a = tangent[i] / slope[i];
    const b = tangent[i + 1] / slope[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      tangent[i] = t * a * slope[i];
      tangent[i + 1] = t * b * slope[i];
    }
  }

  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const h = (dx[i] || 1) / 3;
    d += ` C ${p0.x + h} ${p0.y + tangent[i] * h}, ${p1.x - h} ${
      p1.y - tangent[i + 1] * h
    }, ${p1.x} ${p1.y}`;
  }
  return d;
}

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
  const dataMax = Math.max(...values, 0);
  // ⚠️ **nice 刻度**：步长取整、上限取整 —— 网格线落在 0 / 4 / 8 / 12 / 16 这种数上，
  // 不是 0 / 4.25 / 8.5 / 12.75 / 17。整数数据（人数、局数）强制步长 ≥ 1，
  // 否则「0.5 个人」这种刻度会被格式化函数四舍五入成重复的 0 / 1。
  const rawStep = niceStep(dataMax / GRID_STEPS);
  const tickStep =
    rawStep < 1 && values.every((v) => Number.isInteger(v)) ? 1 : rawStep;
  const intervals = Math.max(Math.ceil(dataMax / tickStep), GRID_STEPS);
  const scaleMax = max ?? tickStep * intervals;
  const gridValues =
    max === undefined
      ? Array.from({ length: intervals + 1 }, (_, i) => i * tickStep)
      : Array.from(
          { length: GRID_STEPS + 1 },
          (_, i) => (max / GRID_STEPS) * i,
        );
  const n = ticks.length;
  // 单点时把它放在中间（分母不能是 0）
  const step = n > 1 ? PLOT_W / (n - 1) : 0;
  const x = (i: number) => PAD_L + (n > 1 ? step * i : PLOT_W / 2);
  const y = (value: number) => PAD_T + PLOT_H - (value / scaleMax) * PLOT_H;

  // 悬浮提示：记住 hover 到第几天（`null` = 没 hover）
  const [hover, setHover] = useState<number | null>(null);
  // 渐变 id 必须**每张图唯一** —— 同页面两张图都用 `chart-1` 时会串色
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");

  const pointsOf = (values: number[]): Point[] =>
    values.map((value, i) => ({ x: x(i), y: y(value) }));

  // tooltip 的锚点：两条线在 hover 列的**最高点**（tooltip 浮在它上面）
  const hoverTop =
    hover === null
      ? 0
      : Math.max(
          0,
          Math.min(...series.map((s) => y(s.values[hover] ?? 0))) - 12,
        );

  return (
    <div className={`relative ${className}`}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
        className="block w-full overflow-visible"
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          {series.map((s) => (
            // 渐变里的 `currentColor` 继承自这里 —— 所以 defs 里要带上颜色类
            <g key={`def-${s.key}`} className={s.colorClass}>
              <linearGradient
                id={`grad-${uid}-${s.key}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </g>
          ))}
        </defs>

        {/* 网格 + y 轴刻度（浅灰虚线，设计稿质感；刻度是 nice 整数） */}
        {gridValues.map((value, i) => {
          const yy = y(value);
          return (
            <g key={`grid-${i}`}>
              <line
                x1={PAD_L}
                y1={yy}
                x2={W - PAD_R}
                y2={yy}
                strokeWidth="1"
                strokeDasharray="4 4"
                className="stroke-surface-container"
              />
              <text
                x={PAD_L - 8}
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

        {/* 渐变面积 + 折线 + 数据点 */}
        {series.map((s) => {
          const points = pointsOf(s.values);
          const line = monotonePath(points);
          const area =
            points.length > 0
              ? `${line} L ${points[points.length - 1].x} ${
                  PAD_T + PLOT_H
                } L ${points[0].x} ${PAD_T + PLOT_H} Z`
              : "";
          return (
            <g key={s.key}>
              {area ? (
                <path d={area} fill={`url(#grad-${uid}-${s.key})`} />
              ) : null}
              <path
                d={line}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                className={s.colorClass}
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
                      fill="currentColor"
                      className={s.colorClass}
                    />
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* 基线 */}
        <line
          x1={PAD_L}
          y1={PAD_T + PLOT_H}
          x2={W - PAD_R}
          y2={PAD_T + PLOT_H}
          strokeWidth="1"
          className="stroke-outline-variant"
        />

        {/* 悬浮热区：一列一个透明矩形（`fill="none"` 收不到鼠标，必须 transparent） */}
        {ticks.map((tick, i) => (
          <rect
            key={`hit-${tick.key}`}
            x={x(i) - step / 2}
            y={PAD_T}
            width={step || PLOT_W}
            height={PLOT_H}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
          />
        ))}
      </svg>

      {/* 悬浮提示：白底圆角阴影（设计稿质感） */}
      {hover !== null ? (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-DEFAULT border border-outline-variant/60 bg-surface-container-lowest px-space-sm py-1.5 shadow-md"
          style={{
            left: `${(x(hover) / W) * 100}%`,
            top: `${(hoverTop / H) * 100}%`,
          }}
        >
          <div className="whitespace-nowrap font-label-sm text-label-sm text-on-surface-variant">
            {ticks[hover]?.label}
          </div>
          <ul className="mt-0.5 flex flex-col gap-0.5">
            {series.map((s) => (
              <li
                key={s.key}
                className="flex items-center gap-1.5 whitespace-nowrap"
              >
                <span className={s.colorClass} aria-hidden="true">
                  <span className="block h-2 w-2 rounded-full bg-current" />
                </span>
                <span className="font-body-sm text-body-sm text-on-surface-variant">
                  {s.name}
                </span>
                <span className="font-label-md text-label-md font-semibold tabular-nums text-on-surface">
                  {fmt(s.values[hover] ?? 0)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {legend}
    </div>
  );
}
