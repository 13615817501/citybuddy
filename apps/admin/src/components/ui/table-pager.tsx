"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Pagination } from "@citybuddy/ui";
import { scrollToElementTop } from "@/components/ui/filter-tabs";

/**
 * 列表分页器（客户端）—— **翻页即把视口归位到表格顶部**。
 *
 * ## 为什么翻页要归位
 *
 * B 端是自然流布局：表格高度由数据行数撑开，分页器位置随数据量上下移动。
 * 用户点了「下一页」之后，若不归位，视线还停在原处 —— 而新数据的**第一行**
 * 可能在屏幕外（数据变多时）或已经被滚过去了。
 *
 * 归位之后：新数据的第一行就在眼前（表头正好贴在顶栏下沿），
 * 分页器位移的问题被**掩盖**掉。
 */
export function TablePager({
  page,
  pageSize,
  total,
  /** 归位目标（表格卡片的选择器） */
  targetSelector = "#filter-tabs-target",
}: {
  page: number;
  pageSize: number;
  total: number;
  targetSelector?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, setPending] = useState(false);
  const search = searchParams.toString();
  const firstRender = useRef(true);

  /**
   * ⚠️ **归位在「翻页完成」之后做**（监听 `searchParams` 变化）。
   *
   * 之前在 `onClick` 里连等两帧就滚 —— 那时 Next 的导航**还没完成**，
   * 随后的「导航即归顶」会覆盖这次滚动（实测表格顶边停在 y=257 而不是 64）。
   */
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    requestAnimationFrame(() => scrollToElementTop(targetSelector));
  }, [search, targetSelector]);

  function goTo(nextPage: number, nextPageSize: number) {
    setPending(true);
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(nextPage));
    params.set("pageSize", String(nextPageSize));
    // ⚠️ `{ scroll: false }` —— **关掉 Next 的自动归顶**。
    // 归位由本组件的 effect 做（监听 searchParams 变化）——
    // 两者抢同一个滚动位置时，谁后执行谁赢；不让 Next 参与就没有竞态。
    router.push(`?${params.toString()}`, { scroll: false });
    router.refresh();
    setPending(false);
  }

  return (
    <Pagination
      page={page}
      pageSize={pageSize}
      total={total}
      disabled={pending}
      onPageChange={(next) => goTo(next, pageSize)}
      onPageSizeChange={(size) => goTo(1, size)}
    />
  );
}
