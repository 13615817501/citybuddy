"use client";

import { useEffect, useState } from "react";
import type { AiDebugMatchLogPage } from "@citybuddy/shared";
import { Badge, Drawer, Pagination, Table, TableHead } from "@citybuddy/ui";
import { loadMatchLogHistory } from "./actions";
import type { MatchLogRow } from "./ai-debug-view";

/**
 * 「全部历史」抽屉（用户 2026-12-10 指令）。
 *
 * **主次分离**：主页只展示最近 5 条，完整历史在这里（搜索 + 分页）。
 *
 * ⚠️ **分页在服务端做** —— 匹配记录会一直增长，前端拉全量迟早卡住。
 * ⚠️ **搜索也走服务端**（`contains` 模糊匹配）—— 同理。
 *
 * ⚠️ **抽屉是浮层**（`z-60`），它自己的滚动不受「主内容区禁止嵌套滚动」那条约束
 * （布局规范 §2.1 管的是控制台主内容列）。
 */
export function AiDebugHistoryDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [data, setData] = useState<AiDebugMatchLogPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  // 打开时重置到第一页
  useEffect(() => {
    if (open) {
      setPage(1);
      setFailed(false);
    }
  }, [open]);

  // 拉数据（搜索词 / 页码 / 每页条数变化都重新拉）
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    loadMatchLogHistory(query, page, pageSize)
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setData(result.data);
          setFailed(false);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, query, page, pageSize]);

  const items: MatchLogRow[] = data?.items ?? [];

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="全部匹配记录"
      subtitle="搜索与翻页都在服务端做 —— 记录会一直增长，前端不拉全量"
      width="max-w-3xl"
      footer={
        <Pagination
          page={page}
          pageSize={pageSize}
          total={data?.total ?? 0}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
          disabled={loading}
        />
      }
    >
      {/* 搜索 */}
      <div className="mb-space-lg">
        <label className="flex flex-col gap-space-xs">
          <span className="font-label-md text-label-md text-on-surface-variant">
            搜索查询词
          </span>
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder="输入关键词过滤匹配记录"
            className="rounded-DEFAULT border border-slate-200 bg-white h-11 px-space-md font-body-md text-body-md text-on-surface shadow-sm outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
          />
        </label>
      </div>

      {failed ? (
        <p
          role="alert"
          className="rounded bg-error-container px-space-lg py-space-md font-label-md text-label-md text-on-error-container"
        >
          匹配记录加载失败
        </p>
      ) : items.length === 0 ? (
        <p className="font-body-sm text-body-sm text-on-surface-variant">
          {query ? "没有匹配的记录" : "暂无匹配记录"}
        </p>
      ) : (
        <div className="overflow-x-clip rounded bg-surface-container-lowest">
          <Table>
            <TableHead stickyTop="top-[-16px]">
              <tr className="font-label-sm text-label-sm text-on-surface-variant">
                <th className="min-w-[240px] py-space-sm px-space-sm">
                  查询词
                </th>
                <th className="py-space-sm px-space-sm">模式</th>
                <th className="py-space-sm px-space-sm">耗时</th>
                <th className="py-space-sm px-space-sm">时间</th>
              </tr>
            </TableHead>
            <tbody className="divide-y divide-surface-container-low font-body-sm text-body-sm text-on-surface">
              {items.map((log) => (
                <tr key={log.id}>
                  <td className="py-space-sm px-space-sm">{log.query}</td>
                  <td className="py-space-sm px-space-sm">
                    {/* ⚠️ 中性灰 —— 降级是预期行为，不是故障 */}
                    <Badge tone="neutral" dot>
                      {log.degraded ? "纯结构化" : "AI 匹配"}
                    </Badge>
                  </td>
                  <td className="py-space-sm px-space-sm tabular-nums">
                    {log.latencyMs} ms
                  </td>
                  <td className="py-space-sm px-space-sm text-on-surface-variant">
                    {new Date(log.createdAt).toLocaleString("zh-CN")}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}

      {loading ? (
        <p className="mt-space-md flex items-center gap-space-xs font-body-sm text-body-sm text-on-surface-variant">
          <span
            className="material-symbols-outlined animate-spin text-[16px]"
            aria-hidden="true"
          >
            progress_activity
          </span>
          加载中…
        </p>
      ) : null}
    </Drawer>
  );
}
