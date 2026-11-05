interface Stats {
  openRequests: number;
  activeOrders: number;
  helpersOnline: number;
  aiMatchFailures: number;
}

const LABELS: Record<keyof Stats, { title: string; hint: string; tone: string }> = {
  openRequests: { title: '待匹配需求', hint: '超过 30 分钟未匹配会告警', tone: 'text-neutral-900' },
  activeOrders: { title: '进行中订单', hint: '含已接单未开始', tone: 'text-neutral-900' },
  helpersOnline: { title: '在线帮手', hint: '状态为 available', tone: 'text-emerald-600' },
  aiMatchFailures: { title: 'AI 降级次数', hint: '近 24 小时', tone: 'text-amber-600' },
};

export function DashboardCards({ stats }: { stats: Stats }) {
  return (
    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {(Object.keys(LABELS) as (keyof Stats)[]).map((key) => (
        <article key={key} className="rounded-xl border border-neutral-200 bg-white p-5">
          <p className="text-sm text-neutral-500">{LABELS[key].title}</p>
          <p className={`mt-2 text-3xl font-semibold tabular-nums ${LABELS[key].tone}`}>
            {stats[key]}
          </p>
          <p className="mt-1 text-xs text-neutral-400">{LABELS[key].hint}</p>
        </article>
      ))}
    </section>
  );
}
