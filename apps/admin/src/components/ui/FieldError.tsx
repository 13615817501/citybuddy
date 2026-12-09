"use client";

/**
 * 表单项的错误提示 —— **B 端统一组件**（`harness/conventions/b-end-form-validation.md`
 * §4「错误状态视觉与布局规范」+ §5「错误提示布局规范（固定 20px 槽位）」）。
 *
 * ## 形态：固定 20px 槽位（Reserved Slot）
 *
 * - 这个容器**永远存在**，高度恒定 `min-h-[20px]`，紧贴控件下沿（`mt-1`）；
 * - **没报错**：里面是空的（`invisible`），只留 20px 的微小空隙；
 * - **报错**：红字在这 20px 里显示（`text-xs text-rose-500`）；
 * - 于是**有没有红字，整个字段的高度都不变** —— 下方的模块纹丝不动
 *   （零 Layout Shift），红字与输入框的距离也严丝合缝。
 *
 * ## 为什么不用绝对定位
 *
 * 试过两轮绝对定位（`absolute top-full` + 容器预留 `pb-5` / `pb-6`）：
 * 定位锚点是「带 padding 的字段容器」时，`top-full` 会算到**预留带之外** →
 * 红字掉到下一个模块头上；而锚点换成「控件那层内壳」时，预留带又大得离谱，
 * 未报错时是一整片空白。固定槽位把两者的优点合在一起：**占位固定 + 距离贴合**。
 *
 * `role="alert"` 只在真有错误时挂上 —— 空节点也带 alert 会让读屏播报空内容。
 */
export function FieldError({
  message,
  className = "",
  field,
  left = "left-0",
}: {
  message?: string;
  /** 附加类 */
  className?: string;
  /** 横向偏移（复合组件要指向右侧输入框时覆盖） */
  left?: string;
  /**
   * 所属字段名 —— 落到 DOM 的 `data-field` 上。
   *
   * ⚠️ **不是为了样式，是为了可测**：日期与时段曾经共用一个错误键，靠文案猜归属
   * （用户 2026-12-09 截图：填了日期没填时段，报错却出现在日期上）。
   * 有了这个标记，e2e 能直接断言「这条红字属于哪个字段」。
   */
  field?: string;
}) {
  return (
    <span
      data-field={field}
      className={`absolute top-full mt-1 whitespace-nowrap text-xs leading-tight text-rose-500 ${left} ${className}`}
    >
      {message ? (
        <span role="alert" className="text-rose-500">
          {message}
        </span>
      ) : null}
    </span>
  );
}
