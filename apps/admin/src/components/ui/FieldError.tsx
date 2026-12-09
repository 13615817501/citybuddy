"use client";

/**
 * 表单项的错误提示 —— **B 端统一组件**（`harness/conventions/b-end-form-validation.md`
 * §4「错误状态视觉与布局规范」）。
 *
 * ## 为什么是绝对定位
 *
 * 红字如果**占文档流**，一出现就把下面的表单项往下顶 —— 左右两列因此错位、
 * 页面整段抖动（用户 2026-12-09 截图指过这个问题）。
 * 所以它**绝对定位**在控件正下方（`absolute top-full`），**永远不占流**：
 * 出现与消失对布局零影响，红字浮在下方的间隙里。
 *
 * 代价是它不预留高度 —— 所以文案必须**短、单行**（`whitespace-nowrap` +
 * `text-xs`），否则会横着溢出到相邻列。错误区域因此统一由调用方保证
 * 「父容器是 `relative`」。
 *
 * `pointer-events-none`：红字浮在间隙里时，别挡住下面那行的 Label 点击。
 * `role="alert"` 只在真有错误时挂上 —— 空节点也带 alert 会让读屏播报空内容。
 */
export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <span
      role="alert"
      className="pointer-events-none absolute left-0 top-full z-20 whitespace-nowrap text-xs leading-3 text-rose-500"
    >
      {message}
    </span>
  );
}
