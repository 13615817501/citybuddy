import { AdminSidebar } from "@/components/admin-sidebar";
import { AdminHeader } from "@/components/admin-header";
import { apiFetch } from "@/lib/api";
import { adminPaths } from "@/lib/paths";
import { getProfile, requireToken } from "@/lib/session";

/**
 * 后台页面的公共布局（设计稿 B02 的骨架）：
 * 左侧 w-72 固定导航 + 顶部 fixed header + `pl-72 pt-16` 主区。
 *
 * ⚠️ **会话守卫**：`requireToken()` 没有令牌直接 307 回登录页；
 * 令牌是否仍有效由每次 `apiFetch` 的 401 兜底（各页面自行 redirect）。
 *
 * ⚠️ 侧边栏/顶栏的**待处理举报 badge 是真实数据**（取自看板接口）；
 * 接口失败时传 `null` —— badge 不显示，而不是显示假的 0 或设计稿里的 18。
 */
export default async function ConsoleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireToken();
  const profile = await getProfile();

  let pendingReports: number | null = null;
  try {
    const stats = await apiFetch<{ pendingReports?: number }>(
      adminPaths.dashboard,
    );
    if (typeof stats.pendingReports === "number") {
      pendingReports = stats.pendingReports;
    }
  } catch {
    // badge 拿不到就不显示 —— 不阻塞页面
  }

  return (
    <div className="min-h-screen bg-surface">
      <AdminSidebar pendingReports={pendingReports} profile={profile} />
      <AdminHeader
        pendingReports={pendingReports}
        nickname={profile?.nickname ?? "运营人员"}
      />
      <main className="relative w-full pl-72 pt-16">
        <div className="flex w-full flex-col gap-space-xl px-space-xl py-space-xl">
          {children}
        </div>
      </main>
    </div>
  );
}
