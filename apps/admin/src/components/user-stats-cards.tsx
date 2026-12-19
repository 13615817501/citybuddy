import type { AdminUserStats } from "@citybuddy/shared";

/**
 * 用户页顶部的两张统计卡（设计稿 B05 · 0011）。
 *
 * ⚠️ **「平均信用分」空库时显示无数据占位，绝不显示 0 分** ——
 * 契约里 `averageCreditScore` 是 `null`（`null` = 算不出平均分，`0` = 平均分真的是 0）。
 * 把它兜成 0 就是在编数字。
 *
 * ⚠️ **取数失败不影响用户列表** —— 统计区单独给失败提示，
 * 下面的表格照常工作（运营还能查人、封禁、纠偏）。
 */
export function UserStatsCards({
  stats,
  failed = false,
}: {
  stats: AdminUserStats | null;
  failed?: boolean;
}) {
  if (failed) {
    return (
      <div
        role="alert"
        className="flex items-center gap-space-sm rounded bg-error-container/60 px-space-lg py-space-md font-label-md text-label-md text-on-error-container"
      >
        <span className="material-symbols-outlined text-[18px]">error</span>
        用户统计加载失败 —— 下方没有统计数字，用户列表不受影响。
      </div>
    );
  }

  // ⚠️ 拿不到数据（null）时不画数字 —— 不兜成 0
  const total = stats?.totalUsers;
  const average = stats?.averageCreditScore ?? null;

  return (
    <div className="grid grid-cols-1 gap-space-lg md:grid-cols-2">
      <div className="flex flex-col justify-between rounded border border-outline-variant/50 bg-surface-container-lowest p-space-lg shadow-sm">
        <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant">
          注册用户总数 · Registered Users
        </span>
        <div
          className="mt-space-xs flex items-baseline gap-space-xs"
          data-stat="total-users"
        >
          <span className="font-display-stat text-display-stat text-on-surface">
            {total === undefined ? "—" : total.toLocaleString("en-US")}
          </span>
          <span className="font-label-md text-label-md text-on-surface-variant">
            人
          </span>
        </div>
        {/* ⚠️ **口径说明**：这两张卡是**全站聚合**，不随下面的搜索变 ——
            不写清楚，运营搜完会以为「只剩搜出来的这么多人」。 */}
        <span className="mt-space-xs font-label-sm text-label-sm text-on-surface-variant">
          全站口径，不随搜索与分页变化
        </span>
      </div>

      <div className="flex flex-col justify-between rounded border border-outline-variant/50 bg-surface-container-lowest p-space-lg shadow-sm">
        <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant">
          平均信用分 · Average Credit Score
        </span>
        <div
          className="mt-space-xs flex items-baseline gap-space-xs"
          data-stat="average-credit-score"
        >
          {average === null ? (
            <span className="font-body-md text-body-md text-on-surface-variant">
              暂无数据（还没有用户）
            </span>
          ) : (
            <>
              <span className="font-display-stat text-display-stat text-on-surface">
                {average.toFixed(1)}
              </span>
              <span className="font-label-md text-label-md text-on-surface-variant">
                分
              </span>
            </>
          )}
        </div>
        <span className="mt-space-xs font-label-sm text-label-sm text-on-surface-variant">
          全站口径，不随搜索与分页变化
        </span>
      </div>
    </div>
  );
}
