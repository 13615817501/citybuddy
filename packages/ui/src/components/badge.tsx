import type { ReactNode } from "react";

/**
 * 徽章（B 端共享组件）—— 圆角胶囊 + 可选圆点。
 *
 * ## 它从哪来
 *
 * **移植自 `docs/eval/index.html` 的 `.pill` 那一套**：小圆点 + 短文字，
 * 用「图标 + 文字」而不是纯颜色表达状态（纯颜色对色觉障碍读者不可读，
 * 评测基线页的读数须知里也强调过这点）。
 *
 * 与原版的差异：**颜色走 B 端设计 token**（`primary-fixed` / `tertiary-fixed` /
 * `error-container` …），不用评测页那套 `--good` / `--critical` CSS 变量 ——
 * 那是静态页面的私有配色，B 端有自己的一套。
 */

export type BadgeTone =
  /** 主色（品牌紫蓝）—— 「本次试跑」「Stage 1」这类中性强调 */
  | "primary"
  /** 次色（紫）—— 第二路的通道 */
  | "secondary"
  /** 绿（健康 / 命中 / 正常） */
  | "success"
  /** 红（错误 / 被排除 / 降级） */
  | "danger"
  /** 中性灰（未命中 / 缺席） */
  | "neutral";

const TONES: Record<BadgeTone, string> = {
  primary: "bg-primary-fixed text-on-primary-fixed-variant",
  secondary: "bg-secondary-fixed text-on-secondary-fixed-variant",
  success: "bg-tertiary-fixed text-on-tertiary-fixed",
  danger: "bg-error-container text-on-error-container",
  neutral: "bg-surface-container-highest text-on-surface-variant",
};

const DOTS: Record<BadgeTone, string> = {
  primary: "bg-primary",
  secondary: "bg-secondary",
  success: "bg-tertiary",
  danger: "bg-error",
  neutral: "bg-outline",
};

export function Badge({
  tone = "neutral",
  children,
  dot = false,
  className = "",
}: {
  tone?: BadgeTone;
  children: ReactNode;
  /** 左侧小圆点（状态用） */
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 font-label-sm text-label-sm ${TONES[tone]} ${className}`}
    >
      {dot ? (
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOTS[tone]}`}
          aria-hidden="true"
        />
      ) : null}
      <span className="truncate">{children}</span>
    </span>
  );
}
