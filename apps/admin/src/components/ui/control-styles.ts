/**
 * B 端表单控件的状态样式 —— **唯一事实源**（用户 2026-12-08：聚焦态全站统一）。
 *
 * 在抽这层之前，同一个「聚焦」在仓库里有四套写法：不透明的
 * `focus:ring-indigo-500`（发布表单输入框）、`focus:ring-primary/20`（敏感词/弹窗）、
 * `focus-within:border-[#3525cd]`（登录页）、以及完全没有 ring 的（顶栏搜索）。
 * 肉眼看就是「有的发蓝光、有的发紫光、有的不发光」—— 割裂。
 *
 * ## 统一后的配方（AntD / Element Plus 的聚焦态口径）
 *
 * - 基础态：白底 + `border-slate-200` + `h-11` + `shadow-sm` + 1rem 圆角；
 * - 悬停：描边加深一档（`border-slate-300`），不发光；
 * - 聚焦 / 展开：描边 `border-indigo-500` + **20% 透明**光环
 *   `ring-2 ring-indigo-500/20`，并 `outline-none` 干掉浏览器默认黑/蓝 outline；
 * - 容器型控件（盒子里还嵌着输入框/下拉）用 `focus-within` 版本，
 *   展开态用不带伪类的 `controlActive`（CustomSelect 打开时等同聚焦）。
 *
 * ## 刻意不套这层的两个异型控件
 *
 * - 顶栏搜索（`users/page.tsx`）：灰底胶囊、`h-9`，是**工具条密度**不是表单字段，
 *   只统一它的聚焦光环颜色；
 * - 登录页输入框：灰底 `rounded-xl` 的另一套视觉语言，同样只统一聚焦配方。
 *
 * ⚠️ 改这里 = 改全站控件外观。要动请先想清楚是不是真的全站都要变。
 */

/** 基础态：形状、底色、描边、阴影、过渡；`outline-none` 在这里统一关掉默认 outline。 */
export const controlSurface =
  "rounded-DEFAULT border border-slate-200 bg-white shadow-sm outline-none transition-colors duration-200";

/** 悬停：描边加深一档（不发光）。 */
export const controlHover = "hover:border-slate-300";

/** 聚焦：主题紫描边 + 20% 透明紫光环。 */
export const controlFocus =
  "focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20";

/** 容器型控件的聚焦（焦点落在内层输入框上）。 */
export const controlFocusWithin =
  "focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20";

/** 展开态（无伪类）—— 打开的下拉触发器必须和聚焦长得一模一样。 */
export const controlActive = "border-indigo-500 ring-2 ring-indigo-500/20";

/** 表单字段的统一高度。 */
export const controlHeight = "h-11";

/** 字段文字与 placeholder 的统一颜色。 */
export const controlText =
  "font-body-md text-body-md text-on-surface placeholder:text-on-surface-variant/60";
