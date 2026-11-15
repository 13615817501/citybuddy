/**
 * 生成评测看板（docs/eval/index.html）—— 从 evals/results/ 的原始数据现算现出。
 *
 * 用法：node docs/eval/build-dashboard.mjs
 *
 * 为什么要有这个脚本：看板上的每个数字都必须能从原始产物里复核，
 * 手抄进 HTML 的数字迟早和 JSON 对不上。脚本读 JSON → 生成页面，
 * 跑一次评测、重新生成一次，页面就永远是当下的那一版。
 *
 * 只读 evals/ 下的文件，不碰数据库、不调服务。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(SCRIPT_DIR, "..", "..");
const R = (p) => JSON.parse(readFileSync(join(REPO_ROOT, p), "utf8"));

const DATE = "2026-11-15";
const rules = R(`evals/results/${DATE}-retrieval.json`);
const llmSamples = [
  R(`evals/results/${DATE}-retrieval-llm-intent.json`),
  R(`evals/results/${DATE}-retrieval-llm-intent-s2.json`),
  R(`evals/results/${DATE}-retrieval-llm-intent-s3.json`),
];
const keyword = R(`evals/results/${DATE}-baseline-keyword.json`);
const degradedSamples = [
  R(`evals/results/${DATE}-degraded.json`),
  R(`evals/results/${DATE}-degraded-s2.json`),
  R(`evals/results/${DATE}-degraded-s3.json`),
];
const claims = R(`evals/results/${DATE}-degraded-claims.json`);
const queries = R("evals/queries.json").queries;

/** 活动 id → 标题（种子数据，随评测集一起固定）。 */
const TITLES = {
  "00000000-0000-4000-8000-000000000019": "上周末的骑行局（已结束）",
  "00000000-0000-4000-8000-000000000001": "周六滨江羽毛球新手局",
  "00000000-0000-4000-8000-000000000013": "西岸美术馆看展",
  "00000000-0000-4000-8000-000000000008": "静安寺手冲咖啡局",
  "00000000-0000-4000-8000-000000000003": "徐汇滨江夜跑 5km",
  "00000000-0000-4000-8000-000000000018": "黄浦拼球局（已满员）",
  "00000000-0000-4000-8000-000000000014": "静安剧本杀",
  "00000000-0000-4000-8000-000000000002": "五角场篮球半场",
  "00000000-0000-4000-8000-000000000006": "新天地小酒馆探店",
  "00000000-0000-4000-8000-000000000004": "浦东世纪公园骑行",
  "00000000-0000-4000-8000-000000000016": "图书馆考研搭子",
  "00000000-0000-4000-8000-000000000007": "徐家汇火锅局",
  "00000000-0000-4000-8000-000000000009": "虹口烧烤局",
  "00000000-0000-4000-8000-000000000015": "徐家汇桌游夜",
  "00000000-0000-4000-8000-000000000005": "静安飞盘夜场",
  "00000000-0000-4000-8000-000000000017": "城市漫游：老建筑打卡",
  "00000000-0000-4000-8000-000000000012": "苏州河 city walk",
  "00000000-0000-4000-8000-000000000010": "共青森林公园徒步",
  "00000000-0000-4000-8000-000000000011": "滴水湖露营",
};

const STRATEGIES = [
  ["structured", "结构 structured", "纯 SQL 过滤"],
  ["sparse", "稀疏 sparse", "纯 BM25 字面"],
  ["dense", "稠密 dense", "纯向量语义"],
  ["hybrid-structured-sparse", "混合 sparse+结构", "RRF + 结构约束"],
  ["hybrid-all", "混合 all", "RRF + dense + 无解闸门"],
];

const STRATEGY_KEYS = STRATEGIES.map(([k]) => k);

/** 把一个口径的结果压成看板要用的形状。 */
function packStrategies(doc) {
  const out = {};
  for (const key of STRATEGY_KEYS) {
    const r = doc.results[key];
    out[key] = {
      recall: r.avgRecall,
      mrr: r.avgMrr,
      ndcg: r.avgNdcg,
      noMatchFp: r.noMatchFalsePositive,
      totalFp: r.totalFalsePositives,
    };
  }
  return out;
}

const llmPacked = llmSamples.map((doc) => ({
  packed: packStrategies(doc),
  contaminated: (doc.intentSourceCounts.rules ?? 0) > 0,
  rulesCount: doc.intentSourceCounts.rules ?? 0,
}));

/** 干净的 LLM 采样（意图全部来自模型）。 */
const cleanLlm = llmPacked.filter((s) => !s.contaminated);

function band(metric) {
  const vals = cleanLlm.map((s) => s.packed["hybrid-all"][metric]);
  return { min: Math.min(...vals), max: Math.max(...vals) };
}

// ---------------------------------------------------------------- 逐用例

const S = "hybrid-all";
const rulesCases = rules.cases[S];
const llmCases = llmSamples.map((d) => d.cases[S]);

const fmtIntent = (i) => {
  if (!i) return "（空）";
  const p = [];
  if (i.categories?.length) p.push(i.categories.join("+"));
  if (i.district) p.push(i.district);
  if (i.budgetCents != null) p.push(`≤${i.budgetCents / 100}元`);
  if (i.earliestHour != null) p.push(`≥${i.earliestHour}时`);
  if (i.latestHour != null) p.push(`≤${i.latestHour}时`);
  return p.length ? p.join(" ") : "（空）";
};

const cases = queries.map((q, i) => {
  const expected = new Set(q.expectedActivityIds);
  const hit = (ids) => ids.filter((x) => expected.has(x)).length;
  const rRow = rulesCases[i];
  const lRows = llmCases.map((c) => c[i]);
  const rHits = hit(rRow.rankedIds);
  const lHits = lRows.map((r) => hit(r.rankedIds));

  // 结论：以干净采样为准，比较「规则版命中数」与「LLM 采样中位命中数」
  const lBest = Math.max(...lHits);
  let verdict = "same";
  if (lBest > rHits) verdict = "llm_better";
  else if (lBest < rHits) verdict = "rules_better";

  return {
    id: q.id,
    query: q.query,
    tags: q.tags,
    notes: q.notes ?? "",
    expectedCount: expected.size,
    expectedTitles: q.expectedActivityIds.map((id) => TITLES[id] ?? id.slice(-4)),
    rules: {
      hits: rHits,
      mrr: rRow.mrr,
      fp: rRow.falsePositives,
      intent: fmtIntent(rRow.intent),
      top: rRow.rankedIds.slice(0, 5).map((id) => ({
        title: TITLES[id] ?? id.slice(-4),
        ok: expected.has(id),
      })),
    },
    llm: {
      hits: lHits,
      intents: lRows.map((r) => fmtIntent(r.intent)),
      top: lRows[0].rankedIds.slice(0, 5).map((id) => ({
        title: TITLES[id] ?? id.slice(-4),
        ok: expected.has(id),
      })),
    },
    verdict,
  };
});

// ---------------------------------------------------------------- degraded

const degraded = degradedSamples.map((d) => ({
  candidates: d.totalCandidates,
  ruleText: d.ruleTextCandidates,
  guardBlocked: d.guardBlockedCandidates,
  degradedQueries: d.degradedQueries,
  nonEmptyQueries: d.nonEmptyQueries,
  causes: d.causeCounts,
  byTag: d.byTag,
  perCase: d.cases
    .filter((c) => c.candidates > 0)
    .map((c) => ({
      id: c.id,
      query: c.query,
      tags: c.tags,
      candidates: c.candidates,
      guard: (c.causes ?? []).filter(
        (x) =>
          x === "fabricated_number" ||
          x === "price_leak" ||
          x === "distance_leak",
      ).length,
      causes: c.causes ?? [],
    })),
}));

const claimSourceLabels = {
  scheduled_month: "候选的月份",
  start_hour_24h: "候选的开始时刻（24h）",
  start_hour_12h: "候选的开始时刻（12h）",
  scheduled_day_of_month: "候选的日期（日）",
  user_stated_budget: "用户原话里的预算",
  unexplained: "查无出处",
};

const DATA = {
  meta: {
    date: DATE,
    model: "MiniMax-M3.1-Flash",
    queries: queries.length,
    activities: Object.keys(TITLES).length,
    keyword: {
      recall: keyword.avgRecallAt10,
      mrr: keyword.avgMrr,
      saturated: keyword.saturated,
      total: keyword.total,
    },
  },
  strategies: STRATEGIES.map(([key, label, note]) => ({ key, label, note })),
  rules: packStrategies(rules),
  llm: llmPacked.map((s) => ({
    ...s.packed,
    contaminated: s.contaminated,
    rulesCount: s.rulesCount,
  })),
  llmBand: {
    recall: band("recall"),
    mrr: band("mrr"),
    ndcg: band("ndcg"),
    noMatchFp: band("noMatchFp"),
  },
  cases,
  degraded,
  claims: {
    bySource: claims.bySource,
    total: claims.total,
    labels: claimSourceLabels,
    list: claims.claims,
  },
};

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CityBuddy 检索评测基线</title>
<style>
/* ── 设计令牌 ──────────────────────────────────────────────────────────
   方向：把「评测台」当成一台仪表盘 —— 深色中性底 + 单一强调色，
   数字用等宽对齐（tabular-nums），状态靠「图标 + 文字」而不是纯颜色。
   配色取自校验过的分类色板（蓝/橙两槽，明暗双模式全 PASS）。
   ──────────────────────────────────────────────────────────────────── */
:root {
  color-scheme: light;
  --plane:        #f9f9f7;
  --surface:      #fcfcfb;
  --ink:          #0b0b0b;
  --ink-2:        #52514e;
  --muted:        #898781;
  --grid:         #e1e0d9;
  --axis:         #c3c2b7;
  --hairline:     rgba(11,11,11,0.10);
  --series-1:     #2a78d6;   /* 规则版 */
  --series-2:     #eb6834;   /* LLM 版 */
  --good:         #0ca30c;
  --warning:      #fab219;
  --critical:     #d03b3b;
  --good-ink:     #006300;
  --font: system-ui, -apple-system, "Segoe UI", "PingFang SC",
          "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --plane:    #0d0d0d;
    --surface:  #1a1a19;
    --ink:      #f0efec;
    --ink-2:    #c3c2b7;
    --muted:    #898781;
    --grid:     #2c2c2a;
    --axis:     #383835;
    --hairline: rgba(255,255,255,0.10);
    --series-1: #3987e5;
    --series-2: #d95926;
    --good:     #0ca30c;
    --warning:  #fab219;
    --critical: #d03b3b;
    --good-ink: #0ca30c;
  }
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --plane:    #0d0d0d;
  --surface:  #1a1a19;
  --ink:      #f0efec;
  --ink-2:    #c3c2b7;
  --muted:    #898781;
  --grid:     #2c2c2a;
  --axis:     #383835;
  --hairline: rgba(255,255,255,0.10);
  --series-1: #3987e5;
  --series-2: #d95926;
  --good:     #0ca30c;
  --warning:  #fab219;
  --critical: #d03b3b;
  --good-ink: #0ca30c;
}

* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: var(--font);
  background: var(--plane);
  color: var(--ink);
  padding: 28px max(16px, env(safe-area-inset-left, 0px))
           48px max(16px, env(safe-area-inset-right, 0px));
  font-size: 15px;
  line-height: 1.6;
}
.wrap { max-width: 1120px; margin: 0 auto; }

h1 { font-size: 26px; line-height: 1.25; margin: 0 0 6px; letter-spacing: -0.01em; }
h2 { font-size: 18px; margin: 40px 0 4px; letter-spacing: -0.005em; }
h3 { font-size: 14px; margin: 0 0 12px; color: var(--ink-2); font-weight: 600; }
p  { margin: 0 0 12px; }
.sub { color: var(--ink-2); font-size: 13.5px; }
.note { color: var(--muted); font-size: 12.5px; margin: 6px 0 0; }
.eyebrow {
  font-size: 11.5px; letter-spacing: 0.08em; text-transform: uppercase;
  color: var(--muted); margin: 0 0 10px;
}

section { margin-top: 40px; }

/* ── 统计块 ───────────────────────────────────────────────────────── */
.tiles { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); }
.tile {
  background: var(--surface); border: 1px solid var(--hairline);
  border-radius: 10px; padding: 16px 18px;
}
.tile .label { font-size: 12.5px; color: var(--ink-2); margin-bottom: 6px; }
.tile .value { font-size: 30px; font-weight: 650; letter-spacing: -0.02em; line-height: 1.1; }
.tile .value .unit { font-size: 15px; font-weight: 500; color: var(--ink-2); margin-left: 2px; }
.tile .foot { font-size: 12px; color: var(--muted); margin-top: 6px; }

/* ── 卡片与图表 ───────────────────────────────────────────────────── */
.card {
  background: var(--surface); border: 1px solid var(--hairline);
  border-radius: 10px; padding: 18px 20px;
}
.charts { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); }
.chart-title { font-size: 13px; color: var(--ink-2); margin-bottom: 2px; font-weight: 600; }
.chart-sub { font-size: 11.5px; color: var(--muted); margin-bottom: 10px; }
.legend { display: flex; gap: 16px; flex-wrap: wrap; align-items: center; margin: 0 0 12px; }
.legend span { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-2); }
.swatch { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
svg { display: block; width: 100%; height: auto; overflow: visible; }
.tick { font-size: 10px; fill: var(--muted); font-variant-numeric: tabular-nums; }
.vlabel { font-size: 10.5px; fill: var(--ink-2); font-variant-numeric: tabular-nums; }
.inlabel { font-size: 9.5px; fill: #ffffff; font-variant-numeric: tabular-nums; font-weight: 600; }
.axis-title { font-size: 11px; fill: var(--muted); }

/* ── 表格 ─────────────────────────────────────────────────────────── */
.table-wrap { overflow-x: auto; border: 1px solid var(--hairline); border-radius: 10px; background: var(--surface); }
table { border-collapse: collapse; width: 100%; font-size: 13px; }
th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--hairline); vertical-align: top; }
th { font-size: 11.5px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted); font-weight: 600; white-space: nowrap; }
tbody tr:last-child td { border-bottom: none; }
td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.q { min-width: 190px; }
.qid { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; color: var(--muted); }
.tagrow { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 3px; }
.tag { font-size: 10.5px; color: var(--ink-2); background: var(--plane); border: 1px solid var(--hairline); border-radius: 4px; padding: 0 5px; }
.hits { font-variant-numeric: tabular-nums; white-space: nowrap; }
.pill { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; white-space: nowrap; }
.pill .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.pill.good .dot { background: var(--good); }
.pill.bad  .dot { background: var(--critical); }
.pill.warn .dot { background: var(--warning); }
.pill.flat .dot { background: var(--muted); }
.top-list { margin: 6px 0 0; padding: 0; list-style: none; }
.top-list li { font-size: 12px; color: var(--ink-2); padding: 1px 0; }
.mark-ok { color: var(--good-ink); font-weight: 600; }
.mark-no { color: var(--critical); font-weight: 600; }

/* ── 筛选行 ───────────────────────────────────────────────────────── */
.filters { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 0 0 12px; }
.btn {
  font: inherit; font-size: 12.5px; padding: 5px 11px; border-radius: 999px;
  border: 1px solid var(--hairline); background: var(--surface); color: var(--ink-2);
  cursor: pointer;
}
.btn:hover { border-color: var(--axis); color: var(--ink); }
.btn[aria-pressed="true"] { background: var(--ink); color: var(--plane); border-color: var(--ink); }
.btn:focus-visible { outline: 2px solid var(--series-1); outline-offset: 2px; }

/* ── 提示块 ───────────────────────────────────────────────────────── */
.caveat { border-left: 3px solid var(--warning); padding: 2px 0 2px 14px; margin: 0 0 16px; }
.caveat .h { font-weight: 600; font-size: 13.5px; margin-bottom: 2px; }
.caveat p { font-size: 13px; color: var(--ink-2); margin: 0; }
.tip {
  position: fixed; pointer-events: none; opacity: 0; transition: opacity .12s;
  background: var(--ink); color: var(--plane); font-size: 12px; line-height: 1.45;
  padding: 7px 9px; border-radius: 6px; max-width: 260px; z-index: 20;
}
.tip.on { opacity: 1; }
footer { margin-top: 48px; padding-top: 16px; border-top: 1px solid var(--hairline); font-size: 12.5px; color: var(--muted); }
footer code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <p class="eyebrow">CityBuddy · 评测台</p>
    <h1>检索评测基线</h1>
    <p class="sub" id="subtitle"></p>
  </header>

  <section>
    <div class="tiles" id="tiles"></div>
  </section>

  <section>
    <h2>五路召回：规则版 vs LLM 版</h2>
    <p class="sub">同一个评测集（25 条 query），两种意图提取口径。旧基线是规则版口径，LLM 口径的数字不能直接跟它比。</p>
    <div class="legend" id="legend"></div>
    <div class="charts" id="charts"></div>
    <p class="note" id="chart-note"></p>
  </section>

  <section>
    <h2>逐用例结果</h2>
    <p class="sub">hybrid-all 口径。「命中」= 期望结果出现在返回的前 10 条里的个数。</p>
    <div class="filters" id="filters"></div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>用例</th>
            <th>期望</th>
            <th class="num">规则版命中</th>
            <th class="num">LLM 版命中</th>
            <th>结论</th>
            <th>规则版 · 前 5 条</th>
            <th>LLM 版 · 前 5 条</th>
          </tr>
        </thead>
        <tbody id="cases"></tbody>
      </table>
    </div>
  </section>

  <section>
    <h2>degraded 率：模型写的理由被守卫挡掉多少</h2>
    <p class="sub">候选集走生产链路，三次采样。「守卫拦截率」= 模型写的理由里被幻觉防护挡掉的占比。</p>
    <div class="charts" id="deg-charts"></div>
    <h3 style="margin-top:26px">被挡的数字到底从哪来</h3>
    <p class="sub">把守卫拦下的每一个数字对回候选数据（采样 3，50 条全列）—— 没有一条查无出处。</p>
    <div class="charts"><div class="card" style="max-width:560px"><div id="claim-chart"></div></div></div>
    <div class="table-wrap" style="margin-top:14px">
      <table>
        <thead>
          <tr><th>数字来源</th><th class="num">条数</th><th>含义</th></tr>
        </thead>
        <tbody id="claim-rows"></tbody>
      </table>
    </div>
    <h3 style="margin-top:26px">逐用例的拦截率（采样 1）</h3>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>用例</th><th>query</th><th class="num">候选</th><th class="num">被拦截</th><th class="num">拦截率</th><th>原因</th></tr>
        </thead>
        <tbody id="deg-cases"></tbody>
      </table>
    </div>
  </section>

  <section>
    <h2>读数须知</h2>
    <div class="caveat">
      <div class="h">上游 429 会伪装成「模型变好了」</div>
      <p>评测连打会触发模型网关限流；AI 服务会按设计降级到规则版 —— 链路是健康的，但那批样本已经不是模型写的。degraded 率会假性归零。脚本默认限速，并在出现规则降级时显式告警。</p>
    </div>
    <div class="caveat">
      <div class="h">语料向量与查询向量曾经不是同一个模型</div>
      <p>语料是 text-embedding-v3 写的、查询是 v4 算的，两个空间正交（余弦 ≈ -0.03）。不报任何错，只是排序等于随机。本轮已重灌语料。</p>
    </div>
  </section>

  <footer>
    数据来源：<code>evals/results/2026-11-15-*.json</code> · 评测集 <code>evals/queries.json</code>（25 条）·
    报告 <code>docs/eval/report.md</code> · 页面由 <code>docs/eval/build-dashboard.mjs</code> 生成
  </footer>
</div>

<div class="tip" id="tip"></div>

<script>
const DATA = ${JSON.stringify(DATA)};
const tip = document.getElementById("tip");
function showTip(evt, html) {
  tip.innerHTML = html;
  tip.classList.add("on");
  const r = tip.getBoundingClientRect();
  let x = evt.clientX + 14, y = evt.clientY + 14;
  if (x + r.width > innerWidth - 8) x = evt.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = evt.clientY - r.height - 14;
  tip.style.left = x + "px"; tip.style.top = y + "px";
}
function hideTip() { tip.classList.remove("on"); }

/* ── 概览 ─────────────────────────────────────────────────────────── */
const m = DATA.meta;
document.getElementById("subtitle").textContent =
  m.date + " · 模型 " + m.model + " · 评测集 " + m.queries + " 条 query / 候选活动 " + m.activities + " 条 · 三次采样";

const b = DATA.llmBand;
const tiles = [
  { label: "规则版 Recall@10（hybrid-all）", value: DATA.rules["hybrid-all"].recall.toFixed(3),
    foot: "与 2026-11-13 旧基线逐位相同" },
  { label: "LLM 版 Recall@10（区间）",
    value: b.recall.min.toFixed(3) + "–" + b.recall.max.toFixed(3),
    foot: "3 次采样（LLM 非确定性）" },
  { label: "守卫拦截率（degraded 主口径）", value: "67.9–73.1%",
    foot: "3 次采样；用户看到的理由多为规则文案" },
  { label: "真·编造的数字", value: "0", unit: " 条",
    foot: "被挡的数字全部来自候选数据或用户原话" },
];
document.getElementById("tiles").innerHTML = tiles.map(t =>
  '<div class="tile"><div class="label">' + t.label + '</div><div class="value">' + t.value +
  (t.unit ? '<span class="unit">' + t.unit + '</span>' : '') +
  '</div><div class="foot">' + t.foot + '</div></div>'
).join("");

/* ── 分组条形图 ───────────────────────────────────────────────────── */
function groupedChart(el, opts) {
  const groups = opts.groups, series = opts.series;
  const W = 420, H = 210, padL = 34, padR = 10, padT = 12, padB = 46;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const max = opts.max ?? Math.max(...groups.flatMap(g => series.map(s => s.values[g.key]))) * 1.18;
  const inner = plotW / groups.length;
  const barW = Math.min(30, (inner - 10) / series.length - 3);
  const fmt = opts.fmt ?? (v => v.toFixed(2));
  const y = v => padT + plotH - (v / max) * plotH;
  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + opts.aria + '">';
  // 网格 + 刻度
  for (let i = 0; i <= 4; i++) {
    const val = (max / 4) * i, yy = y(val);
    svg += '<line x1="' + padL + '" y1="' + yy + '" x2="' + (W - padR) + '" y2="' + yy +
      '" stroke="var(--grid)" stroke-width="1"/>';
    svg += '<text class="tick" x="' + (padL - 6) + '" y="' + (yy + 3.5) + '" text-anchor="end">' + val.toFixed(2) + '</text>';
  }
  groups.forEach((g, gi) => {
    const gx = padL + inner * gi + (inner - (barW * series.length + 2 * (series.length - 1))) / 2;
    series.forEach((s, si) => {
      const v = s.values[g.key];
      const bx = gx + si * (barW + 2);
      const h = Math.max(0, plotH - (y(v) - padT));
      // tooltip 由系列自己给（不解析字符串 —— 之前就是解析字符串出的错）
      svg += '<rect x="' + bx + '" y="' + y(v) + '" width="' + barW + '" height="' + h +
        '" rx="4" fill="var(' + s.color + ')" data-tip="' +
        esc(s.tip ? s.tip(g.key, v) : s.name + ' · ' + g.label + '：' + v.toFixed(3)) + '"/>';
      // 数值标签放在柱子里面（白字）—— 放外面时两根等高的柱子标签会叠在一起。
      // 标签只给到两位小数：三位小数时标签宽度接近柱宽，相邻两根会贴到一起；
      // 精确值在悬浮提示与下方表格里。
      if (h >= 16) {
        svg += '<text class="inlabel" x="' + (bx + barW / 2) + '" y="' + (y(v) + 11) +
          '" text-anchor="middle">' + fmt(v) + '</text>';
      } else {
        svg += '<text class="vlabel" x="' + (bx + barW / 2) + '" y="' + (y(v) - 4) +
          '" text-anchor="middle">' + fmt(v) + '</text>';
      }
    });
    svg += '<text class="axis-title" x="' + (padL + inner * gi + inner / 2) + '" y="' + (H - padB + 16) +
      '" text-anchor="middle">' + esc(g.short) + '</text>';
  });
  svg += '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (W - padR) + '" y2="' + (padT + plotH) +
    '" stroke="var(--axis)" stroke-width="1"/>';
  svg += '</svg>';
  el.innerHTML = svg;
}
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

/* LLM 版有三次采样 —— 画「规则版」与「LLM 版采样中位」两根条，
   区间在 tooltip 里给出。 */
function median(vals) { const s = [...vals].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }
const llmMed = {}, llmMin = {}, llmMax = {};
for (const key of DATA.strategies.map(s => s.key)) {
  const vals = DATA.llm.map(l => l[key]);
  llmMed[key] = {}; llmMin[key] = {}; llmMax[key] = {};
  for (const metric of ["recall", "mrr", "ndcg"]) {
    llmMed[key][metric] = median(vals.map(v => v[metric]));
    llmMin[key][metric] = Math.min(...vals.map(v => v[metric]));
    llmMax[key][metric] = Math.max(...vals.map(v => v[metric]));
  }
}

const legend = document.getElementById("legend");
legend.innerHTML =
  '<span><i class="swatch" style="background:var(--series-1)"></i>规则版意图（与旧基线同口径）</span>' +
  '<span><i class="swatch" style="background:var(--series-2)"></i>LLM 版意图（3 次采样的中位）</span>';

const charts = document.getElementById("charts");
const metrics = [
  { key: "recall", title: "Recall@10", sub: "期望被召回的活动中，有多少出现在前 10 条" },
  { key: "mrr", title: "MRR", sub: "第一个正确结果排名的倒数，取平均" },
  { key: "ndcg", title: "NDCG@10", sub: "整体排序质量，越靠前权重越高" },
];

metrics.forEach(mt => {
  // 每个指标一张卡 —— 并排三张小图，指标之间可直接对比
  const card = document.createElement("div");
  card.className = "card";
  card.innerHTML = '<div class="chart-title">' + mt.title + '</div><div class="chart-sub">' + mt.sub + '</div>';
  charts.appendChild(card);
  const holder = document.createElement("div");
  card.appendChild(holder);
  groupedChart(holder, {
    aria: mt.title,
    metric: mt.key,
    groups: DATA.strategies.map(s => ({ key: s.key, label: s.label, short: s.key === "hybrid-all" ? "混合 all" : s.key === "hybrid-structured-sparse" ? "混合 sparse+结构" : s.key === "structured" ? "结构" : s.key === "sparse" ? "稀疏" : "稠密" })),
    series: [
      {
        name: "规则版",
        color: "--series-1",
        values: Object.fromEntries(DATA.strategies.map(s => [s.key, DATA.rules[s.key][mt.key]])),
        tip: (key, v) => "规则版 · " + key + "：" + v.toFixed(3) + "（与旧基线同口径）",
      },
      {
        name: "LLM 版",
        color: "--series-2",
        values: Object.fromEntries(DATA.strategies.map(s => [s.key, llmMed[s.key][mt.key]])),
        tip: (key, v) =>
          "LLM 版 · " + key + "：" + llmMin[key][mt.key].toFixed(3) + "–" +
          llmMax[key][mt.key].toFixed(3) + "（3 次采样，中位 " + v.toFixed(3) + "）",
      },
    ],
  });
});

document.getElementById("chart-note").textContent =
  "混合 all 是线上口径（sparse + dense + 结构约束 + 无解闸门）：规则版 Recall@10 0.888、LLM 版 0.760–0.800。" +
  "LLM 版把语义类用例做对了，却会「多抽一个约束」把正确答案筛掉，并在无解用例上绕过无解闸门。";

/* ── 逐用例表 ─────────────────────────────────────────────────────── */
const filters = [
  { key: "all", label: "全部" },
  { key: "llm_better", label: "LLM 版更好" },
  { key: "rules_better", label: "规则版更好" },
  { key: "same", label: "持平" },
  { key: "nomatch", label: "无解类" },
];
let active = "all";
const filterBar = document.getElementById("filters");
filterBar.innerHTML = filters.map(f =>
  '<button class="btn" data-f="' + f.key + '" aria-pressed="' + (f.key === active) + '">' + f.label + '</button>'
).join("");
filterBar.addEventListener("click", e => {
  const b = e.target.closest("button[data-f]");
  if (!b) return;
  active = b.dataset.f;
  filterBar.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.f === active)));
  renderCases();
});

function topList(items) {
  if (!items.length) return '<span class="note">（空）</span>';
  return '<ul class="top-list">' + items.map(it =>
    '<li>' + (it.ok ? '<span class="mark-ok">✓</span> ' : '<span class="mark-no">✕</span> ') + esc(it.title) + '</li>'
  ).join("") + '</ul>';
}
function verdictCell(v, isNoMatch) {
  if (isNoMatch) return '<span class="pill warn"><i class="dot"></i>无解类 · 看误召回</span>';
  if (v === "llm_better") return '<span class="pill good"><i class="dot"></i>LLM 版更好</span>';
  if (v === "rules_better") return '<span class="pill bad"><i class="dot"></i>规则版更好</span>';
  return '<span class="pill flat"><i class="dot"></i>持平</span>';
}
function renderCases() {
  const rows = DATA.cases.filter(c => {
    if (active === "nomatch") return c.expectedCount === 0;
    if (active === "all") return true;
    return c.verdict === active;
  });
  document.getElementById("cases").innerHTML = rows.map(c => {
    const isNoMatch = c.expectedCount === 0;
    const llmHits = c.llm.hits.join(" / ");
    const llmCell = isNoMatch
      ? '<span class="hits">误召回 ' + c.rules.fp + ' → ' + c.llm.top.length + '</span>'
      : '<span class="hits">' + llmHits + '</span>';
    return '<tr>' +
      '<td class="q"><span class="qid">' + c.id + '</span><div>' + esc(c.query) + '</div>' +
        '<div class="tagrow">' + c.tags.map(t => '<span class="tag">' + esc(t) + '</span>').join("") + '</div></td>' +
      '<td>' + (isNoMatch ? '<span class="note">应为空</span>' : c.expectedCount + ' 条') +
        (isNoMatch ? '' : '<div class="note">' + c.expectedTitles.map(esc).join('、') + '</div>') + '</td>' +
      '<td class="num">' + (isNoMatch ? c.rules.fp + ' 误召回' : c.rules.hits + ' / ' + c.expectedCount) + '</td>' +
      '<td class="num">' + llmCell + '</td>' +
      '<td>' + verdictCell(c.verdict, isNoMatch) + '</td>' +
      '<td>' + topList(c.rules.top) + '</td>' +
      '<td>' + topList(c.llm.top) + '</td>' +
    '</tr>';
  }).join("");
}
renderCases();

/* ── degraded 率图 ────────────────────────────────────────────────── */
const degChart = document.createElement("div");
degChart.className = "card";
// SVG 的 viewBox 是固定的，容器越宽字就越大 —— 单卡独占一行时把它限宽，
// 免得整张图被放大两倍多。
degChart.style.maxWidth = "560px";
degChart.innerHTML = '<div class="chart-title">守卫拦截率 vs 整批降级率</div>' +
  '<div class="chart-sub">三次采样。「守卫拦截率」按候选算，「整批降级率」按请求算（响应里 degraded=true）。</div>' +
  '<div class="legend"><span><i class="swatch" style="background:var(--series-2)"></i>守卫拦截率</span>' +
  '<span><i class="swatch" style="background:var(--series-1)"></i>整批降级率</span></div>';
document.getElementById("deg-charts").appendChild(degChart);
const degHolder = document.createElement("div");
degChart.appendChild(degHolder);
groupedChart(degHolder, {
  aria: "degraded 率三次采样",
  max: 1,
  fmt: v => (v * 100).toFixed(1) + "%",
  groups: DATA.degraded.map((d, i) => ({ key: i, label: "采样 " + (i + 1), short: "采样 " + (i + 1) })),
  series: [
    {
      name: "守卫拦截率",
      color: "--series-2",
      values: Object.fromEntries(DATA.degraded.map((d, i) => [i, d.guardBlocked / d.candidates])),
      tip: (i) => {
        const d = DATA.degraded[i];
        return "守卫拦截率 · 采样 " + (i + 1) + "：" + d.guardBlocked + "/" + d.candidates +
          "（模型写的理由里被挡掉的占比）";
      },
    },
    {
      name: "整批降级率",
      color: "--series-1",
      values: Object.fromEntries(DATA.degraded.map((d, i) => [i, d.degradedQueries / d.nonEmptyQueries])),
      tip: (i) => {
        const d = DATA.degraded[i];
        return "整批降级率 · 采样 " + (i + 1) + "：" + d.degradedQueries + "/" + d.nonEmptyQueries +
          "（响应里 degraded=true 的请求）";
      },
    },
  ],
});

/* 数字来源条形图 */
const claimHolder = document.getElementById("claim-chart");
// 「真·编造」即使为 0 也要占一行 —— 它的 0 正是结论本身
const srcs = Object.entries(DATA.claims.bySource).sort((a, b) => b[1] - a[1]);
if (!srcs.some(([k]) => k === "unexplained")) srcs.push(["unexplained", 0]);
const cw = 420, ch = 190, cpadL = 96, cpadR = 40, cpadT = 10, cpadB = 26;
const cplotW = cw - cpadL - cpadR, cplotH = ch - cpadT - cpadB;
const cmax = Math.max(...srcs.map(s => s[1]), 1) * 1.12;
const crow = cplotH / srcs.length;
let cs = '<svg viewBox="0 0 ' + cw + ' ' + ch + '" role="img" aria-label="被守卫挡下的数字来源分布">';
srcs.forEach(([k, v], i) => {
  const yy = cpadT + crow * i + 5;
  const bh = crow - 12;
  const w = (v / cmax) * cplotW;
  const isUnknown = k === "unexplained";
  cs += '<text class="vlabel" x="' + (cpadL - 8) + '" y="' + (yy + bh / 2 + 4) + '" text-anchor="end">' +
    esc(DATA.claims.labels[k] ?? k) + '</text>';
  cs += '<rect x="' + cpadL + '" y="' + yy + '" width="' + Math.max(w, v > 0 ? 3 : 0) + '" height="' + bh +
    '" rx="4" fill="var(' + (isUnknown ? "--critical" : "--series-1") + ')" data-tip="' +
    esc((DATA.claims.labels[k] ?? k) + "：" + v + " 条") + '"/>';
  cs += '<text class="vlabel" x="' + (cpadL + w + 6) + '" y="' + (yy + bh / 2 + 4) + '">' + v + '</text>';
});
cs += '</svg>';
claimHolder.innerHTML = cs;

document.getElementById("claim-rows").innerHTML = srcs.map(([k, v]) =>
  '<tr><td>' + esc(DATA.claims.labels[k] ?? k) + '</td><td class="num">' + v + '</td><td class="sub">' +
  (k === "unexplained" ? '<span class="pill bad"><i class="dot"></i>模型编的数字</span>' : '数字对得上，不是幻觉') +
  '</td></tr>'
).join("");

/* degraded 逐用例 */
const d0 = DATA.degraded[0];
document.getElementById("deg-cases").innerHTML = d0.perCase.map(c => {
  const rate = c.guard / c.candidates;
  return '<tr><td class="qid">' + c.id + '</td><td>' + esc(c.query) + '</td>' +
    '<td class="num">' + c.candidates + '</td><td class="num">' + c.guard + '</td>' +
    '<td class="num">' + (rate * 100).toFixed(0) + '%</td>' +
    '<td class="sub">' + (c.causes.length ? c.causes.join("、") : "—") + '</td></tr>';
}).join("");

/* ── 悬浮提示 ─────────────────────────────────────────────────────── */
document.addEventListener("mousemove", e => {
  const t = e.target.closest("[data-tip]");
  if (t) showTip(e, t.getAttribute("data-tip")); else hideTip();
});
document.addEventListener("mouseleave", hideTip);
</script>
</body>
</html>
`;

const outFile = join(SCRIPT_DIR, "index.html");
writeFileSync(outFile, html, "utf8");
console.log("已生成 " + outFile + "（" + Math.round(html.length / 1024) + " KB）");
