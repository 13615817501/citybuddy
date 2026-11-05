import { DashboardCards } from '@/components/dashboard-cards';

/**
 * 首页看板。数据获取走 Server Component —— 能服务端取就不要用 client 组件。
 */
export default async function AdminHomePage() {
  const stats = await loadStats();

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-8">
        <h1 className="text-2xl font-semibold">运营概览</h1>
        <p className="mt-1 text-sm text-neutral-500">数据每 5 分钟刷新一次</p>
      </header>
      <DashboardCards stats={stats} />
    </main>
  );
}

interface Stats {
  openRequests: number;
  activeOrders: number;
  helpersOnline: number;
  aiMatchFailures: number;
}

async function loadStats(): Promise<Stats> {
  // TODO(spec): 接入真实的看板接口；失败时返回占位而不是抛错，避免后台白屏
  return {
    openRequests: 128,
    activeOrders: 64,
    helpersOnline: 312,
    aiMatchFailures: 3,
  };
}
