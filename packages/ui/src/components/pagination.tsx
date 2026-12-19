"use client";

import { useState } from "react";

/**
 * 分页器（B 端共享组件）。
 *
 * ## 它从哪来
 *
 * **移植自 `packages/shared` 的 `PaginationQuerySchema`**（`page` / `pageSize`）
 * 与 `PaginationMetaSchema`（`page` / `pageSize` / `total`）——
 * 那两个是**契约**，这里是它的**界面**。
 *
 * ⚠️ **分页参数与契约同源**：页码从 1 起、`pageSize` 上限 100 ——
 * 与 `PaginationQuerySchema` 一致，两边不会漂。
 *
 * ## 为什么要「跳页」而不是只给上一页/下一页
 *
 * 匹配记录可能有几百条，只给上下页的话运营要找一条特定记录得翻几十次。
 * 跳页输入框是这里唯一多出来的交互。
 *
 * ## 页码按钮
 *
 * 当前页**深紫**（`bg-primary-container` + 白字），其余灰底；
 * 页数多时中间用「…」收起（点省略号跳到那一段）。
 * ⚠️ 页码按钮是**右对齐**控件组的一部分（左侧是「第几条 · 共几条」）。
 */

export interface PaginationProps {
  /** 当前页（1 起） */
  page: number;
  /** 每页条数 */
  pageSize: number;
  /** **过滤后**的总条数（不是全表条数） */
  total: number;
  /** 切页 */
  onPageChange: (page: number) => void;
  /** 切每页条数 */
  onPageSizeChange?: (pageSize: number) => void;
  disabled?: boolean;
  className?: string;
}

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

/**
 * **页码按钮** —— 最多显示这么多个（多的用省略号收起）。
 *
 * ⚠️ 页数多时不能把 1..N 全画出来（20 页就是 20 个按钮，横向撑爆表格）。
 */
const MAX_PAGE_BUTTONS = 7;

/**
 * 要显示的页码序列 —— 当前页在中间，两头用 `null` 占位表示省略号。
 *
 * ⚠️ `null` **不是页码**，渲染成「…」按钮（点了跳到那一段的第一页）。
 */
function pageSequence(page: number, totalPages: number): (number | null)[] {
  if (totalPages <= MAX_PAGE_BUTTONS) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const half = Math.floor(MAX_PAGE_BUTTONS / 2);
  let start = Math.max(1, page - half);
  const end = Math.min(totalPages, start + MAX_PAGE_BUTTONS - 1);
  start = Math.max(1, end - MAX_PAGE_BUTTONS + 1);
  const pages: (number | null)[] = [];
  if (start > 1) pages.push(null);
  for (let i = start; i <= end; i += 1) pages.push(i);
  if (end < totalPages) pages.push(null);
  return pages;
}

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  disabled = false,
  className = "",
}: PaginationProps) {
  const [jumpValue, setJumpValue] = useState("");
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const sequence = pageSequence(page, totalPages);

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-space-md ${className}`}
    >
      <div className="flex items-center gap-space-md">
        <span className="font-label-sm text-label-sm text-on-surface-variant">
          第 {from}–{to} 条 · 共 {total} 条
        </span>

        {onPageSizeChange ? (
          <label className="flex items-center gap-space-xs">
            <span className="font-label-sm text-label-sm text-on-surface-variant">
              每页
            </span>
            <select
              value={pageSize}
              disabled={disabled}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              className="rounded border border-slate-200 bg-white px-2 py-1 font-label-sm text-label-sm text-on-surface outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-50"
            >
              {PAGE_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-space-xs">
        <button
          type="button"
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="rounded-full bg-surface-container-low px-space-md py-1 font-label-md text-label-md text-on-surface transition-colors hover:bg-surface-container disabled:opacity-40"
        >
          上一页
        </button>

        {/* 页码按钮 —— **当前页深紫**（`bg-primary-container` + 白字），
            其余是普通灰底。省略号点一下跳到那一段的第一页。 */}
        <nav aria-label="分页" className="flex items-center gap-1">
          {sequence.map((item, index) =>
            item === null ? (
              <button
                key={`gap-${index}`}
                type="button"
                disabled={disabled}
                onClick={() => {
                  // 省略号左边 → 跳到第 1 页；右边 → 跳到最后一页
                  onPageChange(
                    index === 0
                      ? 1
                      : Math.max(1, totalPages - MAX_PAGE_BUTTONS + 1),
                  );
                }}
                className="h-8 min-w-8 rounded-full px-1 text-center font-label-md text-label-md text-on-surface-variant transition-colors hover:bg-surface-container disabled:opacity-40"
              >
                …
              </button>
            ) : (
              <button
                key={item}
                type="button"
                aria-current={item === page ? "page" : undefined}
                disabled={disabled}
                onClick={() => onPageChange(item)}
                className={
                  item === page
                    ? "h-8 min-w-8 rounded-full bg-primary-container px-2 font-label-md text-label-md font-semibold text-white shadow-sm transition-colors"
                    : "h-8 min-w-8 rounded-full bg-surface-container-low px-2 font-label-md text-label-md text-on-surface transition-colors hover:bg-surface-container disabled:opacity-40"
                }
              >
                {item}
              </button>
            ),
          )}
        </nav>

        <button
          type="button"
          disabled={disabled || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="rounded-full bg-surface-container-low px-space-md py-1 font-label-md text-label-md text-on-surface transition-colors hover:bg-surface-container disabled:opacity-40"
        >
          下一页
        </button>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            const target = Number(jumpValue);
            if (!Number.isFinite(target) || target < 1) return;
            onPageChange(Math.min(target, totalPages));
            setJumpValue("");
          }}
          className="ml-2 flex items-center gap-space-xs"
        >
          <input
            type="number"
            min={1}
            max={totalPages}
            value={jumpValue}
            disabled={disabled}
            onChange={(event) => setJumpValue(event.target.value)}
            placeholder="跳页"
            aria-label="跳到指定页"
            className="w-16 rounded border border-slate-200 bg-white px-2 py-1 font-label-sm text-label-sm text-on-surface outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={disabled}
            className="rounded-full bg-surface-container-low px-space-md py-1 font-label-md text-label-md text-on-surface transition-colors hover:bg-surface-container disabled:opacity-40"
          >
            跳转
          </button>
        </form>
      </div>
    </div>
  );
}
