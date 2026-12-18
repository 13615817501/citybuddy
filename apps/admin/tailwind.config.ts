import type { Config } from "tailwindcss";

/**
 * B 端设计 token —— 取自 `docs/design/screens/b-end/*.html` 内嵌的
 * Tailwind 配置（设计稿真正渲染出来的那套值），与 C 端 `tokens.scss` 同源。
 *
 * ⚠️ **不要手改色值/字号** —— 改了就和设计稿漂移。设计稿更新时同步这里。
 * ⚠️ `borderRadius` 覆盖了默认刻度（DEFAULT=1rem / lg=2rem / xl=3rem）——
 * 这是设计稿的定义，`rounded-lg` 在 B 端就是 2rem，不是 Tailwind 默认的 0.5rem。
 */
export default {
  content: [
    "./src/**/*.{ts,tsx}",
    // ⚠️ **`packages/ui/src` 必须在 content 里** —— 共享组件（Badge / Card /
    // GroupedBarChart）用的是本设计 token 的类名（`bg-primary-fixed` 等），
    // 不扫它的源码 → 这些类不进产物 → 组件在页面上「没有颜色」。
    "../../packages/ui/src/**/*.{ts,tsx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        primary: "#3525cd",
        "on-primary": "#ffffff",
        "primary-container": "#4f46e5",
        "on-primary-container": "#dad7ff",
        "primary-fixed": "#e2dfff",
        "primary-fixed-dim": "#c3c0ff",
        "on-primary-fixed": "#0f0069",
        "on-primary-fixed-variant": "#3323cc",
        secondary: "#712ae2",
        "on-secondary": "#ffffff",
        "secondary-container": "#8a4cfc",
        "on-secondary-container": "#fffbff",
        "secondary-fixed": "#eaddff",
        "secondary-fixed-dim": "#d2bbff",
        "on-secondary-fixed": "#25005a",
        "on-secondary-fixed-variant": "#5a00c6",
        tertiary: "#005338",
        "on-tertiary": "#ffffff",
        "tertiary-container": "#006e4b",
        "on-tertiary-container": "#67f4b7",
        "tertiary-fixed": "#6ffbbe",
        "tertiary-fixed-dim": "#4edea3",
        "on-tertiary-fixed": "#002113",
        "on-tertiary-fixed-variant": "#005236",
        error: "#ba1a1a",
        "on-error": "#ffffff",
        "error-container": "#ffdad6",
        "on-error-container": "#93000a",
        background: "#faf8ff",
        "on-background": "#131b2e",
        surface: "#faf8ff",
        "surface-dim": "#d2d9f4",
        "surface-bright": "#faf8ff",
        "surface-container-lowest": "#ffffff",
        "surface-container-low": "#f2f3ff",
        "surface-container": "#eaedff",
        "surface-container-high": "#e2e7ff",
        "surface-container-highest": "#dae2fd",
        "surface-variant": "#dae2fd",
        "on-surface": "#131b2e",
        "on-surface-variant": "#464555",
        "surface-tint": "#4d44e3",
        "inverse-surface": "#283044",
        "inverse-on-surface": "#eef0ff",
        "inverse-primary": "#c3c0ff",
        outline: "#777587",
        "outline-variant": "#c7c4d8",
        /**
         * 图表色板（UI 收口 · 2026-12-18）—— 折线与环图共用的多色序列。
         *
         * ⚠️ **为什么单独一档**：站点 token 里的 `tertiary-fixed-dim`(#4edea3)
         * 是荧光薄荷绿 —— 当成大色块（环图扇区）时刺眼。图表要的是**柔和且
         * 相邻可分**的一组色，所以另立一档，不动站点主色。
         *
         * ⚠️ **顺序 = 相邻对比度已排过**（靛蓝 → 蓝 → 青 → 柔和橙 → 浅靛 → 灰）：
         * 环图按顺序取色，相邻扇区不会撞成一片。
         */
        chart: {
          1: "#4f46e5", // 靛蓝/紫 —— 主序列
          2: "#3b82f6", // 蓝
          3: "#14b8a6", // 青
          4: "#c9803f", // 柔和橙（陶土色，不是荧光橙）
          5: "#6366f1", // 浅靛
          6: "#94a3b8", // 灰 —— 「其他」类别的弱化色
        },
      },
      borderRadius: {
        DEFAULT: "1rem",
        lg: "2rem",
        xl: "3rem",
        full: "9999px",
      },
      spacing: {
        "space-xs": "0.25rem",
        "space-sm": "0.5rem",
        "space-md": "0.75rem",
        gutter: "0.75rem",
        "space-lg": "1rem",
        margin: "1rem",
        "space-xl": "1.5rem",
      },
      fontFamily: {
        "display-stat": [
          "Plus Jakarta Sans Variable",
          "Plus Jakarta Sans",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
        "headline-xl": [
          "Plus Jakarta Sans Variable",
          "Plus Jakarta Sans",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
        "headline-lg": [
          "Plus Jakarta Sans Variable",
          "Plus Jakarta Sans",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
        "headline-md": [
          "Plus Jakarta Sans Variable",
          "Plus Jakarta Sans",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
        "headline-sm": [
          "Plus Jakarta Sans Variable",
          "Plus Jakarta Sans",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
        "body-lg": [
          "Plus Jakarta Sans Variable",
          "Plus Jakarta Sans",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
        "body-md": [
          "Plus Jakarta Sans Variable",
          "Plus Jakarta Sans",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
        "body-sm": [
          "Plus Jakarta Sans Variable",
          "Plus Jakarta Sans",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
        "label-lg": [
          "Plus Jakarta Sans Variable",
          "Plus Jakarta Sans",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
        "label-md": [
          "Plus Jakarta Sans Variable",
          "Plus Jakarta Sans",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
        "label-sm": [
          "Plus Jakarta Sans Variable",
          "Plus Jakarta Sans",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
      },
      fontSize: {
        "headline-xl": [
          "32px",
          { lineHeight: "40px", letterSpacing: "-0.02em", fontWeight: "700" },
        ],
        "headline-lg": [
          "24px",
          { lineHeight: "32px", letterSpacing: "-0.015em", fontWeight: "700" },
        ],
        "headline-md": [
          "20px",
          { lineHeight: "28px", letterSpacing: "-0.01em", fontWeight: "600" },
        ],
        "headline-sm": [
          "18px",
          { lineHeight: "24px", letterSpacing: "-0.005em", fontWeight: "600" },
        ],
        "display-stat": [
          "28px",
          { lineHeight: "32px", letterSpacing: "-0.03em", fontWeight: "800" },
        ],
        "body-lg": ["16px", { lineHeight: "24px", fontWeight: "400" }],
        "body-md": ["14px", { lineHeight: "20px", fontWeight: "400" }],
        "body-sm": ["12px", { lineHeight: "16px", fontWeight: "400" }],
        "label-lg": ["14px", { lineHeight: "20px", fontWeight: "600" }],
        "label-md": ["12px", { lineHeight: "16px", fontWeight: "600" }],
        "label-sm": [
          "10px",
          { lineHeight: "14px", letterSpacing: "0.02em", fontWeight: "600" },
        ],
      },
      // 自定义下拉面板的入场动画（CustomSelect）：淡入 + 4px 下落，200ms。
      // 不装 tailwindcss-animate 插件，直接在这里补一个 token。
      keyframes: {
        "select-in": {
          "0%": { opacity: "0", transform: "translateY(-4px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        "select-in": "select-in 200ms ease-out",
      },
    },
  },
  plugins: [],
} satisfies Config;
