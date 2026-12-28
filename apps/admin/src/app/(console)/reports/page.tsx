import { redirect } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { REPORT_STATUS_LABELS, labelOf } from "@/lib/labels";
import { Table, TableCard, TableEmpty, TableHead } from "@citybuddy/ui";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { ErrorBanner } from "@/components/error-banner";
import { ResolveReportButton } from "./resolve-button";

/**
 * 举报处理（无独立设计稿 —— 按你的裁决**套用 B03/B05 的设计语言**：
 * 横幅 + 状态 Tab + 表格卡片）。
 *
 * ⚠️ 默认筛「待处理」（规格：默认筛选待处理）。
 */

/** 「全部」在 URL 里的哨兵值 —— 后端**不传** `status` 就是全量。 */
const ALL = "ALL";

interface ReportRow {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  status: string;
  resolution: string | null;
  createdAt: string;
  reporter: { nickname: string };
}

/**
 * 状态 Tab —— **「全部」排第一**。
 *
 * ⚠️ **「全部」必须带一个 URL 上可见的哨兵**（`status=ALL`）：
 * 以前它的链接是 `/reports`（**不带** `status`），而页面把「没有 status 参数」
 * 解释成「默认待处理」⇒ 点「全部」其实又回到待处理，**看起来点了没反应**。
 * ⇒ 现在「全部」= `/reports?status=ALL`，页面把它翻译成「请求不带 status」。
 */
const FILTERS = [
  { value: ALL, label: "全部" },
  { value: "PENDING", label: "待处理" },
  { value: "RESOLVED", label: "已处理" },
  { value: "REJECTED", label: "已驳回" },
];

/**
 * 空态文案**跟着当前 Tab 走** ——
 * 以前不管筛什么都说「暂无待处理举报」，在「已处理」Tab 下是**假话**。
 * ⚠️ 「待处理」那句是主规格 `b-end-admin-console` 写死的文案 ⇒ 原样保留。
 */
const EMPTY_TEXT: Record<string, string> = {
  [ALL]: "暂无举报",
  PENDING: "暂无待处理举报",
  RESOLVED: "暂无已处理举报",
  REJECTED: "暂无已驳回举报",
};

const TARGET_TYPE_LABELS: Record<string, string> = {
  ACTIVITY: "活动",
  USER: "用户",
};

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const params = await searchParams;
  /**
   * ⚠️ **默认仍是「待处理」**（规格：默认筛选待处理）——
   * 直接访问 `/reports`（没有 status 参数）落到待处理，
   * 「全部」靠**显式**的 `status=ALL` 才进得去（见 `ALL`）。
   */
  const status = params.status ?? "PENDING";
  const isAll = status === ALL;

  let rows: ReportRow[] = [];
  let failed = false;

  try {
    rows = await apiFetch<ReportRow[]>(
      adminPaths.reports +
        // ⚠️ 「全部」⇒ **不传** `status`（后端不传即全量）
        (isAll ? "" : `?status=${encodeURIComponent(status)}`),
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/login");
    failed = true;
  }

  return (
    <>
      {/* 横幅 */}
      <div className="relative overflow-hidden rounded-lg bg-surface-container-high/60 p-space-lg shadow-sm">
        <div className="flex items-start gap-space-md">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-error/10 text-error">
            <span className="material-symbols-outlined text-[28px]">flag</span>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-space-sm">
              <span className="font-headline-sm text-headline-sm text-on-surface">
                举报受理与处置
              </span>
              <span className="rounded-full bg-surface-container-highest px-space-xs py-0.5 font-label-sm text-label-sm text-on-surface-variant">
                举报人身份不外泄
              </span>
            </div>
            <p className="mt-1 font-body-sm text-body-sm text-on-surface-variant">
              C 端提交的举报在这里受理；处理结果必填并留档。
              核实违规后可在活动页强制下架、在用户页封禁。
            </p>
          </div>
        </div>
      </div>

      {failed ? (
        <ErrorBanner message="举报列表加载失败 —— 下面是空列表，不是「没有举报」。" />
      ) : null}

      {/* 状态 Tab */}
      {/* 状态 Tab —— 点击即把视口归位到表格顶部 */}
      <FilterTabs
        items={FILTERS.map((f) => ({
          href: `/reports?status=${f.value}`,
          label: f.label,
          active: status === f.value,
        }))}
      />

      {/* 表格卡片 */}
      <TableCard>
        <Table>
          <TableHead>
            <tr className="font-label-sm text-label-sm text-on-surface-variant">
              <th className="min-w-[120px] py-space-sm px-space-sm">
                被举报对象
              </th>
              <th className="min-w-[110px] py-space-sm px-space-sm">举报人</th>
              <th className="min-w-[220px] py-space-sm px-space-sm">
                举报原因
              </th>
              <th className="min-w-[130px] py-space-sm px-space-sm">状态</th>
              <th className="min-w-[140px] py-space-sm px-space-sm">
                提交时间
              </th>
              <th className="min-w-[100px] py-space-sm px-space-sm">
                管理操作
              </th>
            </tr>
          </TableHead>
          <tbody className="divide-y divide-surface-container-low font-body-sm text-body-sm text-on-surface">
            {rows.length === 0
              ? null
              : rows.map((row) => (
                  <tr
                    key={row.id}
                    className="group transition-colors hover:bg-surface-container-low/50"
                  >
                    <td className="py-space-sm px-space-sm">
                      <span className="rounded-full bg-surface-container px-space-xs py-0.5 font-label-sm text-label-sm text-on-surface-variant">
                        {labelOf(TARGET_TYPE_LABELS, row.targetType)}
                      </span>
                      <span className="ml-1 font-mono text-on-surface-variant">
                        {row.targetId.slice(0, 8)}
                      </span>
                    </td>
                    <td className="py-space-sm px-space-sm">
                      {row.reporter.nickname}
                    </td>
                    <td className="py-space-sm px-space-sm">{row.reason}</td>
                    <td className="py-space-sm px-space-sm">
                      <span
                        className={
                          row.status === "PENDING"
                            ? "rounded-full bg-error-container px-space-xs py-0.5 font-label-sm text-label-sm text-on-error-container"
                            : "rounded-full bg-tertiary-fixed px-space-xs py-0.5 font-label-sm text-label-sm text-on-tertiary-fixed"
                        }
                      >
                        {labelOf(REPORT_STATUS_LABELS, row.status)}
                      </span>
                      {row.resolution ? (
                        <span className="mt-0.5 block text-on-surface-variant">
                          {row.resolution}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-space-sm px-space-sm text-on-surface-variant">
                      {new Date(row.createdAt).toLocaleString("zh-CN")}
                    </td>
                    <td className="py-space-sm px-space-sm">
                      {row.status === "PENDING" ? (
                        <ResolveReportButton id={row.id} />
                      ) : (
                        <span className="font-label-sm text-label-sm text-on-surface-variant">
                          已结案
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
          </tbody>
        </Table>

        {rows.length === 0 ? (
          <TableEmpty>
            {failed ? "加载失败" : (EMPTY_TEXT[status] ?? "暂无举报")}
          </TableEmpty>
        ) : null}
      </TableCard>
    </>
  );
}
