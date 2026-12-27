/**
 * 检索基线评测 —— 不依赖 AI 链路，纯规则 + 关键词。
 *
 * 目的：给出「三路对比」里的第一组数字（纯规则/结构化基线），
 *      之后与纯向量、混合 RRF 同场对比。
 *
 * 这套规则同时是**结构通道的最小可用实现**（不靠 LLM 也能做）：
 *   预算   「50元以内」  -> 数字 + 「元/块」-> fee_cents <= N*100
 *   区域   「静安寺」    -> 命中库里的区域名 -> district = 静安
 *   类别   「羽毛球」    -> 关键词映射 -> category = SPORTS
 * 语义通道用「字符二元组重合度」做极粗糙的近似（真实实现走 embedding）
 *
 * 用法：pnpm --filter @citybuddy/api eval:baseline
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { DEFAULT_CITY_CODE } from "../src/common/geo/districts";

// 路径以脚本自身位置推算，不依赖 cwd
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(SCRIPT_DIR, "..", "..", "..");

const prisma = new PrismaClient();
const QUERIES = JSON.parse(
  readFileSync(join(REPO_ROOT, "evals", "queries.json"), "utf8"),
).queries;

const TOP_K = 10;

/**
 * **标题脱敏**（写盘前）—— 别把测试库的脏标题原样存进版本库。
 *
 * ## 为什么
 *
 * 评测跑的是**本地演示库**，里面混着 e2e / 冒烟 / 官方冷启验证造出来的活动。
 * 它们的标题形如「官方冷启验证1796813210237 羽毛球新手局」—— 带一个 **13 位时间戳**。
 * 这些标题**没有信息量**（每轮都不一样），却是「一次性测试数据」的原样留存。
 *
 * ## 规则
 *
 * - 标题里带 **≥10 位连续数字**（时间戳 13 位 / 手机号 11 位）⇒ 一次性标识，
 *   脱敏：标题以测试标记开头 ⇒ 整条换成「`<标记>（脱敏）`」，
 *   否则把那段数字换成「（脱敏）」；
 * - **不含长数字的标题原样保留** —— 例如「冒烟只剩一个名额的局」这种
 *   **自解释的测试夹具标题**：它不含任何标识，也不泄漏什么，
 *   抹掉反而让评测记录读不懂。
 *
 * ⚠️ **只动标题文本** —— 指标（Recall / MRR / NDCG）、用例数、意图、query
 * 一律不动；`★`（命中的期望活动）标记也照旧保留。
 *
 * @param title 活动原始标题
 */
function maskTitle(title) {
  // ⚠️ 没有一次性标识 ⇒ 不动
  if (!/\d{10,}/.test(title)) return title;
  const marker = /^(官方冷启验证|e2e 官方局|冒烟)/.exec(title);
  if (marker) return `${marker[1]}（脱敏）`;
  return title.replace(/\d{10,}/g, "（脱敏）");
}

// ---------------------------------------------------------------- 规则意图提取

const CATEGORY_RULES = [
  [/羽毛球|羽球/, "SPORTS"],
  [/篮球/, "SPORTS"],
  [/跑步|夜跑|跑/, "SPORTS"],
  [/骑行|单车/, "SPORTS"],
  [/飞盘/, "SPORTS"],
  [/看展|展览|美术馆/, "CULTURE"],
  [/露营/, "OUTDOOR"],
  [/徒步/, "OUTDOOR"],
  [/city\s*walk|citywalk|散步|漫游|老建筑/i, "OUTDOOR"],
  [/咖啡/, "FOOD"],
  [/火锅/, "FOOD"],
  [/烧烤/, "FOOD"],
  [/探店|小酒馆|吃饭|聚餐|一起吃/, "FOOD"],
  [/桌游/, "BOARDGAME"],
  [/剧本杀/, "BOARDGAME"],
  [/自习|考研|学习/, "STUDY"],
];

const STOPWORDS = new Set([
  "以内",
  "以下",
  "左右",
  "一下",
  "那种",
  "这种",
  "最好",
  "可以",
  "就行",
  "有人",
  "一起",
  "想找",
  "找个",
  "希望",
  "大概",
  "可能",
  "应该",
]);

/**
 * 从查询里抽出结构化意图（规则版）。
 *
 * ⚠️ **区名只在 `knownDistricts` 里找，而这份名单已按城市切片**（0012）——
 * 全局名单会让上海用户的「滨江」命中杭州的行政区「滨江」（330108），
 * 于是硬过滤把上海的活动全滤掉。与生产链路（`extractIntentByRules`）同口径。
 */
function extractIntent(query, knownDistricts) {
  const lower = query.toLowerCase();

  const budgetMatch = lower.match(/(\d+)\s*(元|块|rmb|¥)/);
  const budgetCents = budgetMatch ? Number(budgetMatch[1]) * 100 : null;

  const district = knownDistricts.find((d) => query.includes(d)) ?? null;

  let category = null;
  for (const [re, cat] of CATEGORY_RULES) {
    if (re.test(query)) {
      category = cat;
      break;
    }
  }

  return { budgetCents, district, category };
}

/** 字符二元组 + 数字/字母词，作为极粗糙的「语义」近似 */
function extractFeatures(query) {
  const features = new Set();
  const normalized = query.toLowerCase().replace(/[，。！？、,.!?]/g, " ");

  for (const chunk of normalized.split(/\s+/)) {
    if (!chunk) continue;
    const cjkRuns = chunk.match(/[一-龥]+/g) ?? [];
    const otherRuns = chunk.match(/[a-z0-9]+/g) ?? [];

    for (const run of cjkRuns) {
      if (run.length === 1) {
        features.add(run);
        continue;
      }
      for (let i = 0; i < run.length - 1; i++) {
        const bigram = run.slice(i, i + 2);
        if (!STOPWORDS.has(bigram)) features.add(bigram);
      }
    }
    for (const run of otherRuns) {
      if (run.length > 1 || /\d/.test(run)) features.add(run);
    }
  }
  return [...features];
}

/**
 * 排序的**最后一道确定性 tie-break**（按活动 id 升序）。
 *
 * ⚠️ **为什么必须有它**：分数与报名人数都相同的两条活动，原先的顺序
 * 完全由 Postgres 对 `ORDER BY scheduled_at` 的**并列行返回顺序**决定 ——
 * 而那是**未定义**的（随物理行序变，插入/更新/删除都可能改）。
 *
 * 实测踩到（2026-12-19，0012 加杭州活动时）：q15「有没有便宜点的运动活动」
 * 的第 10 名在 `003 徐汇滨江夜跑`（免费、报名 4）与 `018 黄浦拼球局`（¥30、报名 4）
 * 之间翻面 —— 两者 `scheduled_at` 完全相同、`enrolled_count` 都是 4、二元组得分都是 0。
 * 仅仅因为**往库里插了 5 条杭州活动**，q15 的 Recall 就从 1 变成 0。
 *
 * 这不是检索回归，是**评测器不可复现**：同一份数据、同一份代码，
 * 换个插入历史就给出不同数字 —— 那这份基线就没法当尺子用。
 * 加一道与数据无关的确定性 tie-break 后，结果只由「数据 + 代码」决定。
 *
 * ⚠️ 用 id 而不是别的字段：id 是**稳定且唯一**的，不引入任何新的排序语义
 * （按费用/时间 tie-break 会悄悄改变「什么叫排得对」，那是另一件事）。
 */
function tieBreakId(x, y) {
  return x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
}

function scoreActivity(activity, features) {
  const haystack = [
    activity.title,
    activity.description,
    activity.tags.join(" "),
    activity.category,
    activity.district ?? "",
    activity.city,
  ]
    .join(" ")
    .toLowerCase();

  let score = 0;
  for (const f of features) if (haystack.includes(f)) score += 1;
  return score;
}

// ---------------------------------------------------------------- 主流程

const activities = await prisma.activity.findMany({
  include: { host: { select: { creditScore: true } } },
  orderBy: { scheduledAt: "asc" },
});

/**
 * 区名白名单 —— **按城市分组**（0012）。
 *
 * ⚠️ 原先是一份全局名单。多城市之后，上海用户的「滨江」会命中杭州的
 * 行政区「滨江」，硬过滤就把上海的活动全滤掉了（评测集 q01 正是这个靶子）。
 * 与生产链路（`discovery.service.ts` 的 `knownDistricts(cityCode)`）同口径。
 */
const districtsByCity = new Map();
for (const a of activities) {
  if (!a.district) continue;
  const code = a.cityCode ?? DEFAULT_CITY_CODE;
  const set = districtsByCity.get(code) ?? new Set();
  set.add(a.district);
  districtsByCity.set(code, set);
}

const now = new Date();

const rows = [];

for (const q of QUERIES) {
  // ⚠️ **每条 query 按它自己的城市口径评测**（0012）：
  // `cityCode` 缺省 = 产品默认城市（上海）—— 既有 25 条在「库里只有上海活动」时
  // 行为逐字不变（候选池 = 全部活动），所以与 2026-11-15 存档基线仍可比。
  const cityCode = q.cityCode ?? DEFAULT_CITY_CODE;
  const knownDistricts = [...(districtsByCity.get(cityCode) ?? [])];
  // 城市是**必选维度**（规格：「城市（city）必选」）⇒ 候选池先按城市切，
  // 结构通道与语义补齐都只在这座城里进行 —— 否则另一座城的活动会从
  // 语义补齐那条路漏进 top10（生产链路是 filter-then-rank，不会漏）。
  const cityActivities = activities.filter(
    (a) => (a.cityCode ?? DEFAULT_CITY_CODE) === cityCode,
  );

  const intent = extractIntent(q.query, knownDistricts);
  const features = extractFeatures(q.query);

  // ---- 结构通道（硬约束）：只保留满足条件且状态可报名的活动
  const hardFiltered = cityActivities.filter((a) => {
    if (!["OPEN", "FULL"].includes(a.status)) return false;
    if (a.scheduledAt < now) return false;
    if (intent.category && a.category !== intent.category) return false;
    if (intent.district && a.district !== intent.district) return false;
    if (intent.budgetCents !== null && (a.feeCents ?? 0) > intent.budgetCents)
      return false;
    return true;
  });

  // ---- 语义通道（极粗糙）：二元组重合度
  const scored = cityActivities.map((a) => ({
    a,
    score: scoreActivity(a, features),
  }));

  // ---- 融合：结构优先（硬约束），结构结果不足则用语义补齐（模拟降级）
  const top = [...hardFiltered]
    .sort(
      (x, y) =>
        scoreActivity(y, features) - scoreActivity(x, features) ||
        y.enrolledCount - x.enrolledCount ||
        tieBreakId(x, y),
    )
    .slice(0, TOP_K);

  if (top.length < TOP_K) {
    const seen = new Set(top.map((x) => x.id));
    const filler = scored
      .filter((x) => !seen.has(x.a.id))
      .sort(
        (x, y) =>
          y.score - x.score ||
          y.a.enrolledCount - x.a.enrolledCount ||
          tieBreakId(x.a, y.a),
      )
      .slice(0, TOP_K - top.length);
    top.push(...filler.map((x) => x.a));
  }

  const topIds = top.map((a) => a.id);
  const expected = q.expectedActivityIds;

  let recall;
  let mrr = 0;
  let falsePositives = 0;

  if (expected.length === 0) {
    // 无解类：期望全空，出现任何结果都算误召回
    recall = topIds.length === 0 ? 1 : 0;
    falsePositives = topIds.length;
  } else {
    const hits = expected.filter((id) => topIds.includes(id));
    recall = hits.length / expected.length;
    const firstRank = topIds.findIndex((id) => expected.includes(id));
    mrr = firstRank >= 0 ? 1 / (firstRank + 1) : 0;
    falsePositives = topIds.filter((id) => !expected.includes(id)).length;
  }

  rows.push({
    id: q.id,
    query: q.query,
    recall,
    mrr,
    falsePositives,
    expectedEmpty: expected.length === 0,
    intent,
    top: top.map(
      (a) => `${maskTitle(a.title)}${a.id === expected[0] ? " ★" : ""}`,
    ),
  });
}

// ---------------------------------------------------------------- 报告

console.log("\n基线：纯规则 + 关键词（无 AI）\n");
console.log("  用例   Recall@10  MRR     意图提取                        结果");
console.log("  " + "─".repeat(96));
for (const r of rows) {
  const i = r.intent;
  const intentText = [
    i.category ?? "",
    i.district ?? "",
    i.budgetCents !== null ? `≤${i.budgetCents / 100}元` : "",
  ]
    .filter(Boolean)
    .join(" / ");
  console.log(
    `  ${r.id}   ${r.recall.toFixed(2)}       ${r.mrr.toFixed(2)}   ${intentText.padEnd(28).slice(0, 28)} ${
      r.top[0] ?? "(空)"
    }`,
  );
}

const avgRecall = rows.reduce((s, r) => s + r.recall, 0) / rows.length;
const avgMrr = rows.reduce((s, r) => s + r.mrr, 0) / rows.length;
const noMatchRows = rows.filter((r) => r.expectedEmpty);
console.log("  " + "─".repeat(96));
console.log(
  `  平均 Recall@10 = ${avgRecall.toFixed(3)}    平均 MRR = ${avgMrr.toFixed(3)}`,
);
console.log(
  `  无解用例：${noMatchRows.length} 条，其中误召回（top10 非空）${noMatchRows.filter((r) => r.falsePositives > 0).length} 条`,
);
console.log(
  `  Recall 已饱和：${rows.filter((r) => r.recall === 1).length} / ${rows.length} 条拿满分`,
);

console.log("\n逐条详情：");
for (const r of rows) {
  console.log(`\n  ${r.id}  ${r.query}`);
  console.log(`    意图: ${JSON.stringify(r.intent)}`);
  console.log(`    top10: ${r.top.join(" | ") || "(空)"}`);
}

// ---------------------------------------------------------------- 落盘（保留历史，用于前后对比）
const stamp = new Date().toISOString().slice(0, 10);
const resultDir = join(REPO_ROOT, "evals", "results");
mkdirSync(resultDir, { recursive: true });
const outFile = join(resultDir, `${stamp}-baseline-keyword.json`);
writeFileSync(
  outFile,
  JSON.stringify(
    {
      date: stamp,
      strategy: "baseline-keyword",
      description:
        "纯规则意图提取 + 字符二元组关键词匹配，无 AI、无 embedding、无 RRF",
      avgRecallAt10: Number(avgRecall.toFixed(4)),
      avgMrr: Number(avgMrr.toFixed(4)),
      noMatchFalsePositive: noMatchRows.filter((r) => r.falsePositives > 0)
        .length,
      saturated: rows.filter((r) => r.recall === 1).length,
      total: rows.length,
      cases: rows.map((r) => ({
        id: r.id,
        query: r.query,
        recall: r.recall,
        mrr: r.mrr,
        intent: r.intent,
        top: r.top,
      })),
    },
    null,
    2,
  ),
  "utf8",
);
console.log(`\n结果已写入 ${outFile}`);

await prisma.$disconnect();
