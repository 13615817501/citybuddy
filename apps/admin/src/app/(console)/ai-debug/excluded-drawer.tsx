"use client";

import { useState } from "react";
import type { AiDebugRunResponse } from "@citybuddy/shared";
import { Drawer, Pagination, Table, TableHead } from "@citybuddy/ui";

/**
 * 「全部被排除候选」抽屉（用户 2026-12-10 指令）。
 *
 * ## 为什么是抽屉而不是就地展开
 *
 * 主页面**绝对不允许**内部滚动（布局规范 §2.1 严禁嵌套滚动），
 * 而被排除的候选有 100+ 条 —— 列全会把页面撑到一万多像素。
 *
 * 所以：**主页面只展示前 5 条**，全量在抽屉里看 ——
 * 抽屉是浮层（`z-60`），它内部可以滚动，不破坏主文档流的高度。
 *
 * ⚠️ **数据来自本次试跑的响应**（试跑时后端已经把整个候选集算完了），
 * 所以分页是**前端分页** —— 不需要再打一次接口。
 */
export function ExcludedCandidatesDrawer({
  open,
  onClose,
  excluded,
}: {
  open: boolean;
  onClose: () => void;
  /** 本次试跑返回的全部被排除候选 */
  excluded: AiDebugRunResponse["recall"]["excluded"];
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const total = excluded.length;
  const start = (page - 1) * pageSize;
  const items = excluded.slice(start, start + pageSize);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="全部被排除候选"
      subtitle={`共 ${total} 条 —— 这些活动没进本次试跑的候选集，附各自的原因`}
      width="max-w-3xl"
      footer={
        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      }
    >
      {items.length === 0 ? (
        <p className="font-body-sm text-body-sm text-on-surface-variant">
          没有被排除的候选
        </p>
      ) : (
        <div className="overflow-x-clip rounded bg-surface-container-lowest">
          <Table>
            <TableHead stickyTop="top-[-16px]">
              <tr className="font-label-sm text-label-sm text-on-surface-variant">
                <th className="min-w-[220px] py-space-sm px-space-sm">活动</th>
                <th className="py-space-sm px-space-sm">排除原因</th>
              </tr>
            </TableHead>
            <tbody className="divide-y divide-surface-container-low font-body-sm text-body-sm text-on-surface">
              {items.map((item) => (
                <tr key={item.activityId}>
                  <td className="py-space-sm px-space-sm text-slate-700">
                    {item.title}
                  </td>
                  <td className="py-space-sm px-space-sm">
                    <span className="flex flex-wrap items-center gap-1">
                      {item.reasons.map((reason) => (
                        <span
                          key={reason}
                          className="rounded-full bg-rose-50 px-2 py-0.5 text-xs text-rose-600"
                        >
                          {reason}
                        </span>
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </Drawer>
  );
}
