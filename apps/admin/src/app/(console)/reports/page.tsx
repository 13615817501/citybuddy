import Link from "next/link";
import { redirect } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { REPORT_STATUS_LABELS, labelOf } from "@/lib/labels";
import { ErrorBanner } from "@/components/error-banner";
import { ResolveReportButton } from "./resolve-button";

/**
 * 举报处理（无独立设计稿 —— 按你的裁决**套用 B03/B05 的设计语言**：
 * 横幅 + 状态 Tab + 表格卡片）。
 *
 * ⚠️ 默认筛「待处理」（规格：默认筛选待处理）。
 */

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

const FILTERS = [
  { value: "PENDING", label: "待处理" },
  { value: "RESOLVED", label: "已处理" },
  { value: "REJECTED", label: "已驳回" },
  { value: "", label: "全部" },
];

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
  const status = params.status ?? "PENDING";

  let rows: ReportRow[] = [];
  let failed = false;

  try {
    rows = await apiFetch<ReportRow[]>(
      adminPaths.reports +
        (status ? `?status=${encodeURIComponent(status)}` : ""),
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
      <div className="flex items-center gap-space-xs overflow-x-auto border-b border-surface-container-highest pb-1">
        {FILTERS.map((f) => {
          const active = status === f.value;
          return (
            <Link
              key={f.value || "all"}
              href={f.value ? `/reports?status=${f.value}` : "/reports"}
              className={
                active
                  ? "flex shrink-0 items-center gap-space-xs rounded bg-primary-container px-space-md py-space-sm font-label-lg text-label-lg text-on-primary-container shadow-sm transition-all"
                  : "flex shrink-0 items-center gap-space-xs rounded px-space-md py-space-sm font-label-lg text-label-lg text-on-surface-variant transition-all hover:bg-surface-container"
              }
            >
              <span>{f.label}</span>
            </Link>
          );
        })}
      </div>

      {/* 表格卡片 */}
      <div className="overflow-x-auto rounded bg-surface-container-lowest shadow-sm">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-surface-container bg-surface-container-low font-label-sm text-label-sm text-on-surface-variant">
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
              <th className="min-w-[100px] py-space-sm px-space-sm text-right">
                管理操作
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-container-low font-body-sm text-body-sm text-on-surface">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-space-sm py-space-xl text-center text-on-surface-variant"
                >
                  {failed ? "加载失败" : "暂无待处理举报"}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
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
                  <td className="py-space-sm px-space-sm text-right">
                    {row.status === "PENDING" ? (
                      <ResolveReportButton id={row.id} />
                    ) : (
                      <span className="font-label-sm text-label-sm text-on-surface-variant">
                        已结案
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
