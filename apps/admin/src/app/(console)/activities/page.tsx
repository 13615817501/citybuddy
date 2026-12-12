import Link from "next/link";
import { redirect } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { ACTIVITY_STATUS_LABELS, labelOf } from "@/lib/labels";
import type { AdminActivityPage } from "@citybuddy/shared";
import {
  Table,
  TableCard,
  TableEmpty,
  TableFooter,
  TableHead,
} from "@citybuddy/ui";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { TablePager } from "@/components/ui/table-pager";
import { ErrorBanner } from "@/components/error-banner";
import { OfflineActivityButton } from "./offline-button";
import { RestoreActivityButton } from "./restore-button";
import { CoverThumb } from "./cover-thumb";

/**
 * 活动审核与风控（设计稿 B03）。
 *
 * 结构按稿还原：风控横幅 → 状态 Tab → 表格卡片。
 *
 * ⚠️ **与稿不同处（数据红线）**：
 * - Tab 上的计数徽章（1,248 / 18 / 44…）**不显示** —— 每个 Tab 的总条数要
 *   单独查库，前端只拿到当前筛选下的一个 `total`（算不出全部分类的数字），
 *   显示就是编数字；
 * - 「微信内容安全检测」「AI 语义风控」两列**不显示** —— 契约没有
 *   按活动存储的检测结果字段；
 * - 「批量强制下架」**不显示** —— 没有批量端点，按钮点了没反应就是死控件；
 * - 横幅上的「微信安全接口 v2 实时巡检中」徽章改为**如实描述**
 *   （规则层 + AI 语义双层检测 —— `moderation.service.ts` 的真实结构）。
 */

/**
 * ⚠️ **类型来自 `packages/shared` 的契约，不在这里手写**（0010a）。
 *
 * 此前两个 B 端页面各自手写了一份形状，后端改返回结构时两边都没跟着改 ——
 * TypeScript 不报错（调用点的类型是自己写的「谎言」），
 * 运行时炸在 `rows.value.map is not a function`（实测 2026-12-12）。
 *
 * 形状只定义一次（`AdminActivityPageSchema`），改了就两边同时编译失败。
 */
type ActivityRow = AdminActivityPage["list"][number];
/** 状态 Tab（值与后端 `ActivityStatus` 枚举一致）。 */
const FILTERS = [
  { value: "", label: "全部活动" },
  // 草稿（0007c）：官方局可以先存草稿再上线，运营在审核页也要能筛出来
  { value: "DRAFT", label: "草稿" },
  { value: "OPEN", label: "报名中" },
  { value: "FULL", label: "已满员" },
  { value: "ONGOING", label: "进行中" },
  { value: "COMPLETED", label: "已结束" },
  { value: "OFFLINE", label: "已强制下架" },
  { value: "CANCELLED", label: "已取消" },
];

const FEE_MODE_LABELS: Record<string, string> = {
  FREE: "免费",
  AA: "AA 制",
  FIXED: "固定费用",
};

const CATEGORY_LABELS: Record<string, string> = {
  SPORTS: "运动",
  FOOD: "美食",
  OUTDOOR: "户外",
  CULTURE: "文化",
  BOARDGAME: "桌游",
  STUDY: "学习",
  OTHER: "其他",
};

function formatFee(row: ActivityRow): string {
  const mode = FEE_MODE_LABELS[row.feeMode] ?? row.feeMode;
  if (row.feeCents === null || row.feeCents === undefined) return mode;
  return `${mode} · ¥${(row.feeCents / 100).toFixed(2)}`;
}

export default async function ActivitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string; pageSize?: string }>;
}) {
  const params = await searchParams;
  const status = params.status ?? "";
  const page = Math.max(1, Number(params.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20));

  let rows: ActivityRow[] = [];
  let total = 0;
  let failed = false;

  try {
    // ⚠️ **强制分页**（规范：`frontend-ui-conventions.md`「列表分页与摘要预览规范」）
    // —— 后端返回 `{ list, total }`，前端据此渲染分页器。
    const query = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    if (status) query.set("status", status);
    const result = await apiFetch<{ list: ActivityRow[]; total: number }>(
      `${adminPaths.activities}?${query.toString()}`,
    );
    rows = result.list ?? [];
    total = result.total ?? 0;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/login");
    failed = true;
  }

  return (
    <>
      {/* 风控横幅（稿 03 Top Banner） */}
      <div className="relative overflow-hidden rounded-lg bg-surface-container-high/60 p-space-lg shadow-sm">
        <div className="flex flex-col justify-between gap-space-md lg:flex-row lg:items-center">
          <div className="flex items-start gap-space-md">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-primary/10 text-primary">
              <span className="material-symbols-outlined text-[28px]">
                gshield
              </span>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-space-sm">
                <span className="font-headline-sm text-headline-sm text-on-surface">
                  活动内容风控中心
                </span>
                <span className="flex items-center gap-1 rounded-full bg-tertiary-fixed px-space-xs py-0.5 font-label-sm text-label-sm text-on-tertiary-fixed">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-tertiary" />
                  规则层 + AI 语义双层检测
                </span>
                <span className="rounded-full bg-surface-container-highest px-space-xs py-0.5 font-label-sm text-label-sm text-on-surface-variant">
                  合规类目：工具 - 预约/报名
                </span>
              </div>
              <p className="mt-1 font-body-sm text-body-sm text-on-surface-variant">
                实时拦截并处理违规 UGC
                内容，杜绝“相亲/私聊约会/导流转账”等越界词。依据 PRD §4.2
                及微信小程序运营规范实施动态安全阻断。
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-space-sm">
            <Link
              href="/sensitive-words"
              className="flex w-max items-center gap-space-xs rounded bg-surface-container-lowest px-space-md py-space-sm font-label-md text-label-md text-on-surface shadow-sm transition-all hover:bg-surface-container active:scale-95"
            >
              <span className="material-symbols-outlined text-[18px] text-secondary">
                spellcheck
              </span>
              <span>敏感词库配置</span>
            </Link>
          </div>
        </div>
      </div>

      {failed ? (
        <ErrorBanner message="活动列表加载失败 —— 下面是空列表，不是「没有活动」。" />
      ) : null}

      {/* 状态 Tab（稿 03 Status Tabs）—— **点击即把视口归位到表格顶部** */}
      <FilterTabs
        items={FILTERS.map((f) => ({
          href: f.value ? `/activities?status=${f.value}` : "/activities",
          label: f.label,
          active: status === f.value,
        }))}
      />

      {/* 表格卡片（表格 + 分页器共用一个 flex 列；高度由数据行数撑开） */}
      <TableCard id="filter-tabs-target">
        <Table>
          <TableHead>
            <tr className="font-label-sm text-label-sm text-on-surface-variant">
              <th className="min-w-[220px] py-space-sm px-space-sm">
                活动与封面
              </th>
              <th className="min-w-[140px] py-space-sm px-space-sm">
                发起人 (局长)
              </th>
              <th className="min-w-[150px] py-space-sm px-space-sm">
                活动基础与费用
              </th>
              <th className="min-w-[90px] py-space-sm px-space-sm">活动状态</th>
              {/* ⚠️ **左对齐**（用户 2026-12-12）：表头与列内容必须同一对齐方式，
                  之前表头 `text-right` 而列内容也是 `text-right`，但按钮自身
                  是 `inline-flex` —— 视觉上按钮贴着右边，表头文字却右对齐在
                  更右的位置，两者对不齐。统一左对齐。 */}
              <th className="min-w-[160px] py-space-sm px-space-sm">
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
                      <div className="flex items-start gap-space-sm">
                        <CoverThumb url={row.coverUrl} />
                        <div className="min-w-0">
                          <div className="truncate font-label-md text-label-md text-on-surface">
                            {row.title}
                          </div>
                          <div className="mt-0.5 font-body-sm text-body-sm text-on-surface-variant">
                            {labelOf(CATEGORY_LABELS, row.category)} ·{" "}
                            {new Date(row.scheduledAt).toLocaleString("zh-CN")}
                          </div>
                          {row.status === "OFFLINE" && row.offlineReason ? (
                            <div className="mt-0.5 font-body-sm text-body-sm text-error">
                              下架原因：{row.offlineReason}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="py-space-sm px-space-sm">
                      <div className="font-label-md text-label-md">
                        {row.host.nickname}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 text-on-surface-variant">
                        <span className="material-symbols-outlined text-[14px] text-secondary">
                          workspace_premium
                        </span>
                        信用分 {row.host.creditScore}
                      </div>
                    </td>
                    <td className="py-space-sm px-space-sm text-on-surface-variant">
                      <div>
                        {row.enrolledCount}/{row.capacity} 人
                      </div>
                      <div className="mt-0.5">{formatFee(row)}</div>
                    </td>
                    <td className="py-space-sm px-space-sm">
                      <span
                        className={
                          row.status === "OFFLINE"
                            ? "rounded-full bg-error-container px-space-xs py-0.5 font-label-sm text-label-sm text-on-error-container"
                            : "rounded-full bg-surface-container px-space-xs py-0.5 font-label-sm text-label-sm text-on-surface-variant"
                        }
                      >
                        {labelOf(ACTIVITY_STATUS_LABELS, row.status)}
                      </span>
                    </td>
                    {/* ⚠️ **左对齐**（与表头一致） */}
                    <td className="py-space-sm px-space-sm">
                      {row.status === "OFFLINE" ? (
                        /* 已下架 → 给「恢复上架」（0010a）—— 下架是运营的纠错动作，
                         误下架时得能放回去，而不是只能看着。 */
                        <RestoreActivityButton id={row.id} title={row.title} />
                      ) : (
                        <OfflineActivityButton id={row.id} title={row.title} />
                      )}
                    </td>
                  </tr>
                ))}
          </tbody>
        </Table>

        {rows.length === 0 ? (
          /* 空状态：在 flex-1 区域居中，且**不显示分页器**（total=0 时分页器无意义） */
          <TableEmpty>
            {failed
              ? "加载失败 —— 下面是空列表，不是「没有活动」。"
              : "没有符合条件的活动"}
          </TableEmpty>
        ) : (
          /* 分页器贴卡片底部（mt-auto）—— 数据少时不缩在顶上 */
          <TableFooter>
            <TablePager page={page} pageSize={pageSize} total={total} />
          </TableFooter>
        )}
      </TableCard>
    </>
  );
}
