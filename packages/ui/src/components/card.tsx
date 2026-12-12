import type { ReactNode } from "react";

/**
 * 卡片（B 端共享组件）—— 白底 + 微阴影 + 圆角。
 *
 * ## 它从哪来
 *
 * **移植自 `docs/eval/index.html` 的 `.card`**（评测基线页的那一排卡片）：
 * 独立的浅色面 + 细边框 + 圆角，靠**层次**而不是靠线条分隔内容。
 *
 * ## 为什么不用「原生 HTML 铺满页面」
 *
 * B 端页面（`harness/conventions/b-end-layout.md` §2.1）是**自然流**布局 ——
 * 主内容区不许有固定高度、不许有嵌套滚动条。裸 HTML 铺满时，模块之间只有
 * 靠 `gap` 撑开的空白，没有「这是���块东西」的视觉边界；运营看一屏分不清
 * 「意图区结束了吗」「下面这张表是哪个区的」。
 *
 * 卡片解决的就是这件事：**每个模块一块面**，页面自己就是「一摞卡片」。
 */
export function Card({
  children,
  className = "",
  padded = true,
}: {
  children: ReactNode;
  className?: string;
  /** 关掉内边距（表格类内容自己管边距时用） */
  padded?: boolean;
}) {
  return (
    <section
      className={`rounded bg-surface-container-lowest shadow-sm ${
        padded ? "p-space-xl" : ""
      } ${className}`}
    >
      {children}
    </section>
  );
}

/**
 * 卡片标题区 —— 左边标题 + 右边可放徽章 / 操作。
 *
 * 标题的字号用 `headline-sm`（18px），比正文高一档 —— 与评测基线页
 * `.chart-title` 的做法一致（标题是 13px 600，图表内容是 11.5px）。
 */
export function CardHeader({
  title,
  subtitle,
  actions,
  icon,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** 标题左侧的图标名（Material Symbols） */
  icon?: string;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-space-sm">
      <div className="flex min-w-0 items-start gap-space-sm">
        {icon ? (
          <span
            className="material-symbols-outlined text-[22px] leading-none text-primary"
            aria-hidden="true"
          >
            {icon}
          </span>
        ) : null}
        <div className="min-w-0">
          <h3 className="font-headline-sm text-headline-sm text-on-surface">
            {title}
          </h3>
          {subtitle ? (
            <p className="mt-0.5 font-body-sm text-body-sm text-on-surface-variant">
              {subtitle}
            </p>
          ) : null}
        </div>
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-space-xs">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
