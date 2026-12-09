"use client";

/**
 * 表单项的错误提示 —— **B 端统一组件**（`harness/conventions/b-end-form-validation.md`
 * §4「错误状态视觉与布局规范」+ §5「错误提示布局规范」）。
 *
 * ## 为什么是流式而不是绝对定位
 *
 * 试过两轮绝对定位（`absolute top-full` + 容器 `pb-5` 预留），都不理想：
 * 绝对定位时红字浮在预留的空白里，**下面留出一大片断崖似的空白**，视觉割裂；
 * 而预留高度本身又会在未报错时留白。
 *
 * 现在用**最自然的流式布局**：红字就是控件下面的一个普通块级元素
 * （`block mt-1`），占了就占了 —— 代价是那一列会**长高一点点**，
 * 但：
 * ① 多列 Grid 统一 `items-start` → 另一列的内容**位置纹丝不动**，
 *    只有本列自己往下长，不会把邻居顶歪；
 * ② 纵向间距统一 `gap-y-5`，红字几乎贴着控件下沿（`mt-1`），
 *    不会出现「红字悬在半空、下面一片空」的断层。
 *
 * `role="alert"` 只在真有错误时挂上 —— 空节点也带 alert 会让读屏播报空内容。
 */
export function FieldError({
  message,
  className = "",
}: {
  message?: string;
  /** 附加类（复合组件要让红字指向右侧输入框时用，如 `ml-[184px]`） */
  className?: string;
}) {
  if (!message) return null;
  return (
    <span
      role="alert"
      className={`block mt-1 text-xs leading-tight text-rose-500 ${className}`}
    >
      {message}
    </span>
  );
}
