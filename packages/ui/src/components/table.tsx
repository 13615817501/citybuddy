import type { ReactNode, ThHTMLAttributes } from "react";

/**
 * B 端表格（B 端共享组件）—— **表头强制吸顶**。
 *
 * ## 为什么有它
 *
 * B 端页面（`harness/conventions/b-end-layout.md` §2.1）是**自然流**布局：
 * 页面级唯一滚动条在 body 上。表格有几十行时，滚到下面就看不到表头了 ——
 * 「这列是什么意思」只能靠记忆。
 *
 * ## ⚠️ 用它的前提：表格外层**不能是滚动容器**
 *
 * `position: sticky` 相对的是**最近的滚动容器**，不是视口。
 * 表格外层若写了 `overflow-x-auto`，浏览器会把 `overflow-y` 算成 `auto` →
 * 外层**变成滚动容器** → 表头相对**外层**定位，而外层不垂直滚动 →
 * **表头直接飞出屏幕**（实测：滚动 1500px 后表头 `y = -446`）。
 *
 * 2026-12-12 实测的四种写法：
 *
 * | 外层 overflow              | 表头吸住？ | 原因                     |
 * | -------------------------- | ---------- | ------------------------ |
 * | `overflow-x-auto`          | ❌         | 算成 `(auto, auto)`      |
 * | `overflow-hidden`          | ❌         | hidden 也是滚动容器       |
 * | **`overflow-x-clip`**      | ✅         | 算成 `(visible, visible)` |
 * | 无 overflow                | ✅         | 无滚动容器               |
 *
 * ⚠️ 所以**表格外层一律用 `overflow-x-clip`**（既不破坏吸顶，也不会让页面
 * 出现横向滚动条）。窄屏下表格是**裁切**而不是横向滚动 —— B 端是桌面工具，
 * 表格在 1024px 以上放得下，这个取舍划算。
 *
 * ## 表头为什么能吸住
 *
 * - `position: sticky` + `top-[64px]`：**64px = 顶栏高度**（`h-16`）。
 *   顶栏自己也是 `sticky top-0 z-30`，所以表头停在这 64px 处正好贴着顶栏下沿；
 * - `z-10` **低于**顶栏的 `z-30` —— 表头滚到顶栏底下时**不会盖住**顶栏
 *   （层级契约：浮层 z-50+ / 顶栏 z-30 / 内容区 z-0）；
 * - `bg-*` 必须是**不透明**的 —— 半透明表头会让下面的行透上来，看着是脏的。
 *
 * ⚠️ **页面主体保持自然流**：本组件不给表格加固定高度、不加 `overflow`，
 * 滚动仍由 body 产生（规范 §2.1 严禁嵌套滚动）。
 */

/** 顶栏高度（px）—— 表头吸顶的 `top` 值。改顶栏高度时这里要跟着改。 */
export const ADMIN_HEADER_HEIGHT_PX = 64;

export function Table({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <table className={`w-full text-left ${className}`}>{children}</table>;
}

/**
 * 表头 —— **强制吸顶**。
 *
 * ⚠️ `bg-surface-container-lowest` 是本项目的**不透明白**（#ffffff），
 * 别改成 `bg-white/80` 之类 —— 半透明会让行内容透上来。
 */
export function TableHead({
  children,
  className = "",
  stickyTop = `top-[${ADMIN_HEADER_HEIGHT_PX}px]`,
}: {
  children: ReactNode;
  className?: string;
  /**
   * 吸顶位置 —— 默认贴着**页面顶栏**下沿（64px）。
   *
   * ⚠️ **抽屉里要传 `top-[-16px]`**（2026-12-12 实测）：
   * 抽屉的滚动容器有 `py-space-lg`（16px）上内边距，而 Chrome 把 sticky 定位在
   * 滚动容器的**内容盒**顶部 —— 于是表头停在容器顶边**下方 16px**，看着就是
   * 「表头下坠、陷进内容里」。用负偏移抵消掉那段上内边距，表头就与容器顶边齐平。
   *
   * ⚠️ **类名必须是字面量**（Tailwind JIT 按源码文本生成），别拼字符串。
   */
  stickyTop?: string;
}) {
  return (
    <thead
      className={`sticky ${stickyTop} z-20 bg-surface-container-lowest border-b border-surface-container ${className}`}
    >
      {children}
    </thead>
  );
}

/** 表头单元格的默认样式（与既有页面的表头一致）。 */
export function Th({
  children,
  className = "",
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={`py-space-sm px-space-sm font-label-sm text-label-sm text-on-surface-variant ${className}`}
      {...rest}
    >
      {children}
    </th>
  );
}

/**
 * 表格**卡片容器** —— 表格 + 分页器共用一个 flex 列。
 *
 * ## 高度**完全由数据行数撑开**（不加 `min-h`）
 *
 * ⚠️ 用户 2026-12-12 定：不要 `min-h-[500px]` 之类的最小高度缓冲区 ——
 * 数据少时卡片就紧凑，页面**不出现无意义的滚动条**（空滚）。
 *
 * 分页器位置随数据量上下移动是自然流的必然结果，**用「视口归位」解决**：
 * 切 Tab / 翻页后把视口滚回表格顶部（`FilterTabs` 与 `TablePager` 都做了），
 * 视线永远停在��数据的第一行 —— 位移问题被掩盖，而不是靠固定高度硬撑。
 */
export function TableCard({
  children,
  className = "",
  id,
}: {
  children: ReactNode;
  className?: string;
  /** 归位锚点（切 Tab / 翻页后滚到它） */
  id?: string;
}) {
  return (
    <div
      id={id}
      className={`flex w-full flex-col overflow-x-clip rounded bg-surface-container-lowest shadow-sm ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * 分页器容器 —— 表格的「脚」。
 *
 * - `mt-auto`：卡片高度有余量时把分页器推到底部（无 min-h 时一般无余量，
 *   保留它是为了将来卡片有额外内容时仍能贴底）；
 * - `pt-4 border-t`：与表格之间一道分隔线（不是装饰，是「这是表格的脚」）。
 */
export function TableFooter({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`mt-auto border-t border-surface-container pt-4 ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * 空状态 —— 在卡片的 `flex-1` 区域**居中**。
 *
 * ⚠️ 空状态时**不渲染分页器**（`total === 0` 时分页器没有意义，
 * 显示「共 0 条 / 1/1」纯属噪音）。
 */
export function TableEmpty({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-1 items-center justify-center px-space-sm py-space-xl text-center font-body-sm text-body-sm text-on-surface-variant ${className}`}
    >
      {children}
    </div>
  );
}
