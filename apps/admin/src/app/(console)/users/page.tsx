import Link from "next/link";
import { redirect } from "next/navigation";
import type { AdminUser, AdminUserStats } from "@citybuddy/shared";
import { apiFetch, ApiError } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { USER_STATUS_LABELS, labelOf } from "@/lib/labels";
import {
  Table,
  TableCard,
  TableEmpty,
  TableFooter,
  TableHead,
} from "@citybuddy/ui";
import { ErrorBanner } from "@/components/error-banner";
import { UserStatsCards } from "@/components/user-stats-cards";
import { TablePager } from "@/components/ui/table-pager";
// 顶栏搜索是「工具条密度」异型控件（灰底胶囊 h-9），只统一它的聚焦光环配方
import { controlFocus } from "@/components/ui/control-styles";
import { BanUserButton } from "./ban-button";
import { UnbanUserButton } from "./unban-button";
import { AdjustCreditScoreButton } from "./adjust-credit-button";
import { UserDetailButton } from "./user-detail-button";

/**
 * 用户管理与信用纠偏（设计稿 B05 的设计语言）。
 *
 * ⚠️ **稿 05 顶部的「争议申诉待处理」卡永久不显示** ——
 * Owner 2026-12-13 拍板砍掉争议工单 / 申诉流（产品域模型里没有「申诉」实体）。
 *
 * ⚠️ **「注册用户总数 / 平均信用分」两张卡接真实聚合**（0011，`GET /admin/users/stats`）：
 * 平均信用分为 `null`（空库）时显示**无数据占位**，不显示 0 分。
 * ⚠️ **这两张卡是全站口径，不随下面的搜索变** —— 文案里写清楚，
 * 免得运营以为搜完就只剩搜出来的那些人了。
 *
 * ## 列表是**分页**的（0011 合并前验收修复）
 *
 * ⚠️ 此前后端 `take: 100` 截断，前端拿不到「总共有多少人」，
 * 超过 100 条的人**根本列不出来**。现在：
 * - 后端 `GET /admin/users?page=&pageSize=&keyword=` → `{ list, total }`；
 * - 页面用 `TablePager`（改 URL 查询串 → 服务端重新取数），
 *   **翻页后视口回到表格顶部**（`TablePager` 内部做）；
 * - 搜索 / 清空关键词**页码重置为 1**（表单只提交 keyword，
 *   URL 里不带 page → 后端按第 1 页处理）。
 *
 * ⚠️ **表格不套固定高度、不做内部滚动** —— 页面级自然滚动（布局规范 §2.1）。
 */

/** 把查询串里的页码读成整数（脏值兜底成 1 / 20）。 */
function readNumber(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : fallback;
}

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ keyword?: string; page?: string; pageSize?: string }>;
}) {
  const params = await searchParams;
  const keyword = params.keyword ?? "";
  const page = readNumber(params.page, 1);
  const pageSize = readNumber(params.pageSize, 20);

  let rows: AdminUser[] = [];
  let total = 0;
  let failed = false;
  let stats: AdminUserStats | null = null;
  let statsFailed = false;

  try {
    const query = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    if (keyword) query.set("keyword", keyword);
    const result = await apiFetch<{ list: AdminUser[]; total: number }>(
      `${adminPaths.users}?${query.toString()}`,
    );
    rows = result.list;
    total = result.total;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/login");
    failed = true;
  }

  // ⚠️ **统计单独取**（0011）—— 统计失败**不影响**下面的用户列表
  // （运营照样能查人、封禁、纠偏）。
  try {
    stats = await apiFetch<AdminUserStats>(adminPaths.userStats);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/login");
    statsFailed = true;
  }

  return (
    <>
      {/* 横幅（沿用稿 03/05 的横幅结构，文案如实） */}
      <div className="relative overflow-hidden rounded-lg bg-surface-container-high/60 p-space-lg shadow-sm">
        <div className="flex items-start gap-space-md">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-secondary/10 text-secondary">
            <span className="material-symbols-outlined text-[28px]">group</span>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-space-sm">
              <span className="font-headline-sm text-headline-sm text-on-surface">
                用户管理与信用纠偏
              </span>
              <span className="rounded-full bg-surface-container-highest px-space-xs py-0.5 font-label-sm text-label-sm text-on-surface-variant">
                手机号一律掩码展示
              </span>
            </div>
            <p className="mt-1 font-body-sm text-body-sm text-on-surface-variant">
              信用分人工纠偏按绝对值调整并带有效期，过期自动回归系统算分；
              封禁后用户无法登录、报名或发局。
            </p>
          </div>
        </div>
      </div>

      {failed ? (
        <ErrorBanner message="用户列表加载失败 —— 下面是空列表，不是「没有用户」。" />
      ) : null}

      {/* 顶部统计卡（0011）—— 注册用户总数 / 平均信用分（全站口径） */}
      <UserStatsCards stats={stats} failed={statsFailed} />

      {/* 搜索（昵称模糊 / 完整手机号精确）
          ⚠️ **表单只提交 keyword** —— 页码不跟着走，
          所以「换关键词 = 回到第 1 页」是天然的（不用额外写逻辑）。 */}
      <form
        className="flex items-center gap-space-sm"
        action="/users"
        method="get"
      >
        <div className="relative flex items-center">
          <span className="material-symbols-outlined absolute left-3 text-[18px] text-on-surface-variant">
            search
          </span>
          <input
            name="keyword"
            defaultValue={keyword}
            placeholder="搜索昵称或完整手机号..."
            className={`h-9 w-72 rounded-full bg-surface-container-low pl-9 pr-space-md font-body-sm text-body-sm text-on-surface outline-none transition-colors placeholder:text-on-surface-variant focus:bg-surface-container-lowest ${controlFocus}`}
          />
        </div>
        <button
          type="submit"
          className="rounded-full bg-primary px-space-lg py-space-sm font-label-md text-label-md text-on-primary shadow-sm transition-all hover:opacity-90 active:scale-95"
        >
          搜索
        </button>
        {keyword ? (
          <Link
            href="/users"
            className="px-space-sm font-label-md text-label-md text-on-surface-variant hover:text-on-surface"
          >
            清除
          </Link>
        ) : null}
      </form>

      {/* 表格卡片 */}
      <TableCard id="users-table">
        <Table>
          <TableHead>
            <tr className="font-label-sm text-label-sm text-on-surface-variant">
              <th className="min-w-[160px] py-space-sm px-space-sm">用户</th>
              <th className="min-w-[130px] py-space-sm px-space-sm">手机号</th>
              <th className="min-w-[90px] py-space-sm px-space-sm">信用分</th>
              <th className="min-w-[90px] py-space-sm px-space-sm">状态</th>
              <th className="min-w-[140px] py-space-sm px-space-sm">
                注册时间
              </th>
              {/* ⚠️ **操作列左对齐 + 固定宽度 + 不换行** ——
                  此前是 `justify-end`，按钮被推到最右边、还会换行。
                  ⚠️ 宽度从 220px 放到 300px —— 多了「详情」按钮，
                  三个按钮一行放得下（不换行）。 */}
              <th className="w-[300px] whitespace-nowrap py-space-sm px-space-sm text-left">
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
                      <div className="flex items-center gap-space-sm">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-fixed font-label-md text-label-md text-on-primary-fixed-variant">
                          {row.nickname.slice(0, 1)}
                        </div>
                        <span className="font-label-md text-label-md">
                          {row.nickname}
                        </span>
                      </div>
                    </td>
                    <td className="py-space-sm px-space-sm font-mono text-on-surface-variant">
                      {row.phone}
                    </td>
                    <td className="py-space-sm px-space-sm">
                      <span className="font-display-stat text-headline-md text-on-surface">
                        {row.creditScore}
                      </span>
                    </td>
                    <td className="py-space-sm px-space-sm">
                      <span
                        className={
                          row.status === "BANNED"
                            ? "rounded-full bg-error-container px-space-xs py-0.5 font-label-sm text-label-sm text-on-error-container"
                            : "rounded-full bg-tertiary-fixed px-space-xs py-0.5 font-label-sm text-label-sm text-on-tertiary-fixed"
                        }
                      >
                        {labelOf(USER_STATUS_LABELS, row.status)}
                      </span>
                    </td>
                    <td className="py-space-sm px-space-sm text-on-surface-variant">
                      {new Date(row.createdAt).toLocaleString("zh-CN")}
                    </td>
                    <td className="py-space-sm px-space-sm">
                      {/* ⚠️ **左对齐**；按钮同高同圆角（`h-8 rounded-full`）。
                          ⚠️ **nowrap 挂在按钮上、不是挂在这一格上** ——
                          `white-space` 会**继承**给子元素，而这一格里还挂着
                          封禁/纠偏的**弹窗**（fixed 定位但仍是 DOM 子节点）：
                          整格 nowrap 会让弹窗的正文也 nowrap，文字顶出弹窗边界。 */}
                      <div className="flex items-center gap-space-xs">
                        <AdjustCreditScoreButton
                          id={row.id}
                          nickname={row.nickname}
                          current={row.creditScore}
                        />
                        {row.status === "BANNED" ? (
                          <UnbanUserButton
                            id={row.id}
                            nickname={row.nickname}
                          />
                        ) : (
                          <BanUserButton id={row.id} nickname={row.nickname} />
                        )}
                        {/* 详情 —— 纠偏记录的入口（事后追溯），放最后 */}
                        <UserDetailButton
                          id={row.id}
                          nickname={row.nickname}
                          phone={row.phone}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
          </tbody>
        </Table>

        {rows.length === 0 ? (
          <TableEmpty>
            {failed ? "加载失败" : keyword ? "没有匹配的用户" : "还没有用户"}
          </TableEmpty>
        ) : (
          /* 分页器贴卡片底部（mt-auto）—— **总数为 0 时不显示**（没有可翻的页） */
          <TableFooter>
            <TablePager
              page={page}
              pageSize={pageSize}
              total={total}
              targetSelector="#users-table"
            />
          </TableFooter>
        )}
      </TableCard>
    </>
  );
}
