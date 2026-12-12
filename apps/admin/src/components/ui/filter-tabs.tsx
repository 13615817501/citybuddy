"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * 筛选 Tab（B 端共享组件）—— **点击即把视口归位到表格顶部**。
 *
 * ## 为什么要点一下就归位
 *
 * B 端是**自然流**布局（严禁嵌套滚动）：表格高度由数据行数撑开，
 * 分页器跟着数据量上下移动。数据少时表格矮，用户点「下一页」之后
 * 分页器可能跑到屏幕外 —— 视线还在原来的位置，看不到新数据的第一行。
 *
 * 大厂的标准解法就是这个：**切换数据 → 视口归位**。
 * 切 Tab / 翻页之后立刻滚回表格顶部（表格头正好贴在顶栏下沿），
 * 新数据的第一行就在眼前 —— 分页器位移的问题被**掩盖**掉了，
 * 而不是靠固定高度硬撑。
 *
 * ⚠️ 用 `behavior: "smooth"`：滚动是连续的，视线不会突然跳走。
 */
export interface FilterTabItem {
  href: string;
  label: string;
  active: boolean;
  /** 右侧附加内容（计数徽章等） */
  extra?: ReactNode;
}

/** 顶栏高度（px）—— 归位时要给顶栏让出位置。 */
const HEADER_HEIGHT_PX = 64;

/**
 * 把视口滚到某个元素顶部（元素顶边正好贴在顶栏下沿）。
 *
 * ⚠️ **找不到元素就什么都不做** —— 不回退到 `window.scrollTo(0, 0)`：
 * 那会把用户甩到页面最上面（横幅、说明文字），离数据更远。
 */
export function scrollToElementTop(selector: string): void {
  const el = document.querySelector(selector);
  if (!el) return;
  const top =
    el.getBoundingClientRect().top + window.scrollY - HEADER_HEIGHT_PX;
  window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}

export function FilterTabs({
  items,
  /** 归位目标（表格卡片的选择器） */
  targetSelector,
  className = "",
}: {
  items: FilterTabItem[];
  /** 归位目标（表格卡片的 CSS 选择器），默认 `#filter-tabs-target` */
  targetSelector?: string;
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  // ⚠️ **必须监听 searchParams**（不只是 pathname）—— 切状态 Tab 改的是查询串
  //（`?status=OPEN`），**pathname 根本不变** → 只监听 pathname 的话 effect
  // 永远不触发，归位就是假的（实测：表格顶边停在 257，而不是 64）。
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const selector = targetSelector ?? "#filter-tabs-target";
  const firstRender = useRef(true);

  /**
   * ⚠️ **归位必须在导航「完成」之后做，而且不能和 Next 抢**。
   *
   * 两次踩坑：
   * 1. 在 `onClick` 里连等两帧就滚 —— 那时导航还没完成，Next 随后的
   *    「导航即归顶」会**覆盖**这次滚动（实测表格顶边 y=257）。
   * 2. 监听 `pathname` —— 切 Tab **不改 pathname**（只改 searchParams），
   *    effect 根本不触发。
   *
   * 现在用**确定性**做法：导航时传 `{ scroll: false }`（**关掉 Next 的自动归顶**），
   * 归位完全由我们自己做 —— 谁先谁后都不再影响结果。
   */
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    requestAnimationFrame(() => scrollToElementTop(selector));
  }, [pathname, search, selector]);

  function onTabClick(href: string) {
    // ⚠️ `scroll: false` —— 见上面的说明：不让 Next 自动归顶，归位由我们做
    router.push(href, { scroll: false });
  }

  return (
    <div
      className={`flex items-center gap-space-xs overflow-x-auto border-b border-surface-container-highest pb-1 ${className}`}
    >
      {items.map((item) => (
        <button
          key={item.href}
          type="button"
          onClick={() => onTabClick(item.href)}
          aria-current={item.active ? "page" : undefined}
          className={
            item.active
              ? "flex shrink-0 items-center gap-space-xs rounded bg-primary-container px-space-md py-space-sm font-label-lg text-label-lg text-on-primary-container shadow-sm transition-all"
              : "flex shrink-0 items-center gap-space-xs rounded px-space-md py-space-sm font-label-lg text-label-lg text-on-surface-variant transition-all hover:bg-surface-container"
          }
        >
          <span>{item.label}</span>
          {item.extra}
        </button>
      ))}
    </div>
  );
}
