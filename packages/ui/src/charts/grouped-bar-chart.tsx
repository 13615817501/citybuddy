import type { ReactNode } from "react";

/**
 * 分组条形图（SVG）—— B 端共享组件。
 *
 * ## 它从哪来
 *
 * **移植自 `docs/eval/build-dashboard.mjs` 的 `groupedChart()`**（检索评测基线页
 * 用的那张图）。那版是「拼字符串 + `innerHTML`」，跑在静态 HTML 生成器里，
 * 用 CSS 变量（`--series-1`）取色；这版是 React 组件，取色走 admin 的设计 token
 * （`primary` / `secondary` / `tertiary`）。
 *
 * **几何一字未改**（`W`/`H`/四边留白/柱宽上限/网格线数/标签内外切换的阈值），
 * 所以两张图看起来是同一套东西 —— 不是「重新设计了一个差不多的」。
 *
 * ## 为什么值得抽成组件
 *
 * AGENTS.md §「禁止把 packages/ 里的工具代码复制到 app 里」：同一个图表算法
 * 在两个地方各写一遍，改一处生效一处 —— 所以它住在 `packages/ui`。
 *
 * ## 与原版的差异（都是有理由的）
 *
 * 1. **悬浮提示用 SVG 原生 `<title>`**，不是自绘 tooltip div ——
 *    原生提示零 JS、键盘可达、读屏能念出来；自绘那版要额外挂 mousemove 监听。
 * 2. **颜色由 `fill-*` / `stroke-*` 类名给出** —— 跟 B 端设计 token 走，
 *    不用硬编码 hex（硬编码 = 第二套配色 = 迟早漂）。
 * 3. **柱子有 `data-*` 属性**（组 / 系列 / 值）—— e2e 能直接断言「哪根柱子是
 *    哪个策略的多少分」，不用去解析 SVG 文本。
 */

/** 一个分组（横轴上的一组）。 */
export interface BarGroup {
  /** 稳定标识（用于 data-* 与 tooltip） */
  key: string;
  /** 完整名（tooltip 里用） */
  label: string;
  /** 横轴短名 */
  short: string;
}

/** 一个系列（一组柱子中的一根）。 */
export interface BarSeries {
  key: string;
  name: string;
  /**
   * 柱子的填充色 —— **Tailwind 类名**（如 `fill-primary`）。
   *
   * ⚠️ 传类名而不是 hex：类名能进 Tailwind 的 content 扫描，
   * 颜色跟 B 端 token 保持一致；硬编码 hex 就是第二套配色。
   */
  fillClass: string;
  /**
   * **按组指定颜色**（可选）—— 键是组的 key，值是 Tailwind 填充类名。
   *
   * ⚠️ 用户 2026-12-10 指令：「全是一个紫色的柱子，无法区分策略」→
   * 策略之间要**用颜色分类**，主线策略用深色、其余用浅色。
   * 给了它就按它上色（同一根柱子上，多个系列也各按各的来）。
   */
  fillByGroup?: Record<string, string>;
  /**
   * **按组指定标签色**（可选）—— 深色柱子配白字、浅色柱子配深字。
   *
   * ⚠️ 多色分类后必须给这个：浅紫 / 浅蓝 / 浅灰的柱子上，白字会看不清
   * （用户 2026-12-10 指令要「主次高亮」，主策略深紫、次策略浅色）。
   */
  labelColorByGroup?: Record<string, string>;
  /** 该系列在某组上的取值 */
  values: Record<string, number>;
  /** 自定义 tooltip 文案；不给就用「系列名 · 组名：值」 */
  tip?: (groupKey: string, value: number) => string;
}

export interface GroupedBarChartProps {
  groups: BarGroup[];
  series: BarSeries[];
  /** 无障碍标签（读屏念这个） */
  ariaLabel: string;
  /** y 轴上限；不给则取数据最大值 × 1.18 */
  max?: number;
  /** 数值格式化（柱内 / 柱外的标签都用它） */
  format?: (value: number) => string;
  /** 图例（默认给一个标准的两色/三色图例） */
  legend?: ReactNode;
  className?: string;
}

// ---- 几何常量（与评测基线页那张图一字不差） -------------------------
const W = 420;
const H = 210;
const PAD_L = 34;
const PAD_R = 10;
const PAD_T = 12;
const PAD_B = 46;
const PLOT_W = W - PAD_L - PAD_R;
const PLOT_H = H - PAD_T - PAD_B;
/** 柱子最大宽度 —— 再宽就挤不下了 */
const BAR_MAX_W = 30;
/** 柱子之间的间隔 */
const BAR_GAP = 2;
/** 组与组之间预留的空隙 */
const GROUP_PADDING = 10;
/** 网格线数量（0 → max 之间分几段） */
const GRID_STEPS = 4;
/** 柱子矮到这个高度以下，数值标签就放到柱子**外面**（否则白字压在柱顶看不清） */
const IN_LABEL_MIN_H = 16;

export function GroupedBarChart({
  groups,
  series,
  ariaLabel,
  max,
  format,
  legend,
  className = "",
}: GroupedBarChartProps) {
  const fmt = format ?? ((value: number) => value.toFixed(2));
  const values = groups.flatMap((group) =>
    series.map((s) => s.values[group.key] ?? 0),
  );
  const scaleMax = max ?? (Math.max(...values, 0) * 1.18 || 1);
  const inner = PLOT_W / groups.length;
  const barW = Math.min(
    BAR_MAX_W,
    (inner - GROUP_PADDING) / series.length - BAR_GAP,
  );
  const y = (value: number) => PAD_T + PLOT_H - (value / scaleMax) * PLOT_H;

  return (
    <div className={className}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel}
        className="block w-full overflow-visible"
      >
        {/* 网格 + 刻度 */}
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
                {value.toFixed(2)}
              </text>
            </g>
          );
        })}

        {/* 柱子 */}
        {groups.map((group, gi) => {
          const groupX =
            PAD_L +
            inner * gi +
            (inner - (barW * series.length + BAR_GAP * (series.length - 1))) /
              2;
          return (
            <g key={group.key}>
              {series.map((s, si) => {
                const value = s.values[group.key] ?? 0;
                const bx = groupX + si * (barW + BAR_GAP);
                const top = y(value);
                const h = Math.max(0, PLOT_H - (top - PAD_T));
                const tip =
                  s.tip?.(group.key, value) ??
                  `${s.name} · ${group.label}：${value.toFixed(3)}`;
                return (
                  <g
                    key={s.key}
                    data-group={group.key}
                    data-series={s.key}
                    data-value={value}
                  >
                    <title>{tip}</title>
                    <rect
                      x={bx}
                      y={top}
                      width={barW}
                      height={h}
                      rx="6"
                      className={s.fillByGroup?.[group.key] ?? s.fillClass}
                    />
                    {/* 数值标签：柱子够高就放里面，否则放外面。
                        颜色按组给 —— 浅色柱子上白字看不清。 */}
                    {h >= IN_LABEL_MIN_H ? (
                      <text
                        x={bx + barW / 2}
                        y={top + 11}
                        textAnchor="middle"
                        className={`text-[9px] font-semibold tabular-nums ${
                          s.labelColorByGroup?.[group.key] ?? "fill-on-primary"
                        }`}
                      >
                        {fmt(value)}
                      </text>
                    ) : (
                      <text
                        x={bx + barW / 2}
                        y={top - 4}
                        textAnchor="middle"
                        className="fill-on-surface text-[9px] tabular-nums"
                      >
                        {fmt(value)}
                      </text>
                    )}
                  </g>
                );
              })}
              {/* 横轴标题 */}
              <text
                x={PAD_L + inner * gi + inner / 2}
                y={H - PAD_B + 16}
                textAnchor="middle"
                className="fill-on-surface-variant text-[10px]"
              >
                {group.short}
              </text>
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
          className="stroke-outline"
        />
      </svg>
      {legend}
    </div>
  );
}
