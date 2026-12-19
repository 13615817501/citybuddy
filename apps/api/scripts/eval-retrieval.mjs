/**
 * 检索评测器 —— 跑评测集，输出各召回策略的指标与对比表。
 *
 * 用法（必须用 tsx —— 本脚本 import 了 TS 模块）：
 *   pnpm --filter @citybuddy/api eval
 *   pnpm --filter @citybuddy/api eval -- --channels=structured,sparse
 *   pnpm --filter @citybuddy/api eval -- --save
 *   pnpm --filter @citybuddy/api eval -- --intent=llm --save
 *
 * **意图提取的口径（--intent=rules|llm，默认 rules）**：
 *   rules  规则版（`extractIntentByRules`）—— 关键词表 + 正则，不调 AI
 *   llm    LLM 版（调 AI 服务 `/discovery/intent`，与线上同一条链路）
 *
 * 两种口径必须**分别跑、分别标注**：2026-11-12/13 的旧基线是 rules 口径，
 * 直接拿 llm 口径的数字去比会得出假结论（意图提取换了人，比的却不是同一件事）。
 *
 * 策略定义（与 retrieval.service.ts 的实现一致）：
 *   structured  纯结构过滤（SQL 精确匹配）—— 只有这一路时不做融合，直接按结构命中排
 *   sparse      纯稀疏检索（BM25 字面匹配）
 *   dense       纯稠密检索（pgvector 向量语义）—— 需要已写入 embedding，否则该通道为空
 *   hybrid-*    稀疏 + 稠密做 RRF 融合，再叠加结构过滤
 *
 * **关键区别**：structured 不是「第三路打分通道」，而是**叠加在融合结果上的过滤器**。
 * 过滤不改变打分，只做取舍。这与旧实现（旧版把 structured 也塞进 RRF）不同，
 * 旧版导致结构通道给几乎所有候选加了常数偏置、反而拉低了融合质量。
 *
 * 指标：
 *   Recall@10  期望被召回的活动中，有多少出现在前 10 条
 *   MRR        第一个正确结果排名的倒数，取平均
 *   NDCG@10    整体排序质量（越靠前权重越高）
 *   误召回     期望为空的用例里，返回了多少条无关结果
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { RetrievalService } from "../src/modules/discovery/retrieval/retrieval.service";
import { extractIntentByRules } from "../src/modules/discovery/retrieval/intent";
import {
  parseAiIntentResponse,
  toIntent,
} from "../src/modules/discovery/ai-contract";
import { DEFAULT_CITY_CODE } from "../src/common/geo/districts";

// 路径以脚本自身位置推算，不依赖 cwd —— 从仓库根或 apps/api 跑都一样。
// 注意：本脚本 import 了 TS 模块，必须用 tsx 跑（见 package.json 的 eval 脚本）。
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(SCRIPT_DIR, "..", "..", "..");

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const argValue = (name) =>
  args
    .find((a) => a.startsWith(`--${name}=`))
    ?.split("=")
    .slice(1)
    .join("=");

const TOP_K = 10;
const QUERIES = JSON.parse(
  readFileSync(join(REPO_ROOT, "evals", "queries.json"), "utf8"),
).queries;

const retrieval = new RetrievalService(prisma);

/**
 * 区名白名单 —— **按城市分组**（0012）。
 *
 * ⚠️ 原先是一份全局列表（所有活动的区名混在一起）。多城市之后这会出错：
 * 上海用户说「滨江」会命中杭州的行政区「滨江」，而结构过滤的城市维度是必选的
 * ⇒ 上海的活动被全部滤掉。生产链路（`discovery.service.ts` 的 `knownDistricts`）
 * 已经按城市切片，评测必须同口径，否则测的不是生产路径。
 *
 * 与生产一致：白名单来自**库里有活动的区**（不是字典全集）——
 * 字典全集会让意图解析出库里根本没有活动的区，结构过滤把候选全滤掉。
 */
const districtsByCity = new Map();
for (const row of await prisma.activity.findMany({
  select: { district: true, cityCode: true },
})) {
  if (!row.district) continue;
  const cityCode = row.cityCode ?? DEFAULT_CITY_CODE;
  const set = districtsByCity.get(cityCode) ?? new Set();
  set.add(row.district);
  districtsByCity.set(cityCode, set);
}
const districtsOf = (cityCode) => [...(districtsByCity.get(cityCode) ?? [])];

// ---------------------------------------------------------------- 意图提取

/**
 * 意图提取口径。
 *
 * `rules` —— 规则版（`extractIntentByRules`）：关键词表 + 正则，不调 AI。
 * `llm`   —— LLM 版：调 AI 服务 `/discovery/intent`，**与线上同一条链路**
 *            （同一份 prompt、同一个模型、同一套仲裁规则）。
 *
 * 为什么要两种口径各跑一遍：
 *   旧基线（2026-11-12/13）是 rules 口径。意图提取换了实现（模型层迁移）之后，
 *   拿 llm 口径的数字直接去比旧基线，比的其实不是同一件事 —— 差异里混着
 *   「意图提取变强了」和「其它没变」两部分，分不开就只能说假话。
 *
 *   所以：两种口径分别跑、分别落盘、分别标注，再各自跟同口径的旧基线比。
 */
const INTENT_MODE = argValue("intent") ?? "rules";

/**
 * 调用间隔（毫秒）—— `--pace=MS`。
 *
 * **为什么要限速**：上游模型网关有速率限制，连打 25 次意图提取会被 429 限流，
 * 而 AI 服务遇到 429 会**自己降级到规则版**（这正是它该做的事）。
 * 对评测来说，那不是「模型答错了」，是「这条样本根本没走模型」——
 *   混进 LLM 口径的组里，这组数字就既不是 LLM 的成绩也不是规则版的成绩，
 *   是两者的加权平均，谁也代表不了。
 *
 * 所以：LLM 口径默认限速 2.5 秒一次（`--pace=0` 可关掉，但不建议）。
 */
const PACE_MS = Number(argValue("pace") ?? (INTENT_MODE === "llm" ? 2500 : 0));

let lastLlmCallAt = 0;

/** 限速闸：两次模型调用之间至少隔 PACE_MS。 */
async function throttle() {
  if (PACE_MS <= 0) return;
  const wait = PACE_MS - (Date.now() - lastLlmCallAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastLlmCallAt = Date.now();
}

/** 产品定义的 7 类（与 `discovery.service.ts` 传给 AI 服务的白名单一致）。 */
const INTENT_CATEGORIES = [
  "sports",
  "food",
  "outdoor",
  "culture",
  "boardgame",
  "study",
  "other",
];

/**
 * LLM 版意图提取。
 *
 * 返回 `source`（llm / rules）—— AI 服务在模型不可用时会**自己**降级到规则，
 * 那时候意图其实是规则版的，但这次评测的意图口径仍算 llm，必须标出来，
 * 否则「LLM 版」这组数字里混着规则版的样本而没人知道。
 */
async function extractIntentByLlm(query, cityCode) {
  const baseUrl = process.env.AI_SERVICE_URL ?? "http://localhost:8765";
  const apiKey = process.env.AI_SERVICE_API_KEY ?? "";
  await throttle();
  const res = await fetch(`${baseUrl}/api/v1/discovery/intent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { "X-API-Key": apiKey } : {}),
    },
    body: JSON.stringify({
      query,
      known_categories: INTENT_CATEGORIES,
      // ⚠️ 白名单按城市给（0012）—— 与生产链路同口径
      known_districts: districtsOf(cityCode),
    }),
  });
  if (!res.ok) {
    throw new Error(
      `ai-service /discovery/intent 返回 ${res.status}（${baseUrl}）—— ` +
        `LLM 口径的意图提取必须真的走那条链路，测不通就报错，不拿规则版冒充。`,
    );
  }
  const parsed = parseAiIntentResponse(await res.json());
  return {
    // ⚠️ 区名解析限定在该城市内（toIntent 内部走 districtCodeOfInCity）
    intent: toIntent(parsed.intent, cityCode),
    source: parsed.source,
    degraded: parsed.degraded,
  };
}

/**
 * 按当前口径提取意图。
 *
 * LLM 口径下，**调不通就报错退出**，不静默回落规则版 ——
 * 「脚本跑通了」不等于「测的是生产路径」：静默回落会让这组数字看着正常，
 * 实际却是规则版的成绩，标注也就失真了。
 *
 * @param cityCode 这条 query 的评测口径城市（query 没写则用产品默认城市）
 */
async function extractIntent(query, cityCode) {
  if (INTENT_MODE !== "llm") {
    return {
      intent: extractIntentByRules(query, districtsOf(cityCode), cityCode),
      source: "rules",
      degraded: false,
    };
  }
  const result = await extractIntentByLlm(query, cityCode);
  return result;
}

// ---------------------------------------------------------------- 指标

/** DCG@K：越靠前的相关结果贡献越大 */
function dcgAtK(rankedIds, relevantIds, k) {
  let sum = 0;
  for (let i = 0; i < Math.min(k, rankedIds.length); i++) {
    if (relevantIds.includes(rankedIds[i])) {
      sum += 1 / Math.log2(i + 2);
    }
  }
  return sum;
}

/** IDCG@K：理想排序（所有相关结果排在最前）下的 DCG */
function idcgAtK(relevantCount, k) {
  let sum = 0;
  for (let i = 0; i < Math.min(k, relevantCount); i++) {
    sum += 1 / Math.log2(i + 2);
  }
  return sum;
}

function evaluate(rankedIds, expectedIds) {
  if (expectedIds.length === 0) {
    // 无解用例：期望为空 —— 任何结果都是误召回
    return {
      recall: rankedIds.length === 0 ? 1 : 0,
      mrr: 0,
      ndcg: rankedIds.length === 0 ? 1 : 0,
      falsePositives: rankedIds.length,
      hitRank: null,
    };
  }

  const hits = expectedIds.filter((id) => rankedIds.includes(id));
  const hitIndex = rankedIds.findIndex((id) => expectedIds.includes(id));
  const idcg = idcgAtK(expectedIds.length, TOP_K);

  return {
    recall: hits.length / expectedIds.length,
    mrr: hitIndex >= 0 ? 1 / (hitIndex + 1) : 0,
    ndcg: idcg > 0 ? dcgAtK(rankedIds, expectedIds, TOP_K) / idcg : 0,
    falsePositives: rankedIds.filter((id) => !expectedIds.includes(id)).length,
    hitRank: hitIndex >= 0 ? hitIndex + 1 : null,
  };
}

// ---------------------------------------------------------------- 查询向量

/**
 * 把所有 query 向量化。
 *
 * **dense 通道必须有查询向量** —— 没有它，那一路召回是空的，
 * 评测出来的「纯向量 Recall@10 = 0.120」测的是一条空通道，
 * 不是「向量检索很弱」。这两个结论差别巨大，不能混。
 *
 * 所以：取不到向量就**报错退出**，而不是产出一行看起来正常的数字。
 */
async function embedQueries(texts) {
  const baseUrl = process.env.AI_SERVICE_URL ?? "http://localhost:8765";
  const apiKey = process.env.AI_SERVICE_API_KEY ?? "";
  const res = await fetch(`${baseUrl}/api/v1/embedding`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { "X-API-Key": apiKey } : {}),
    },
    body: JSON.stringify({ texts }),
  });
  if (!res.ok) {
    throw new Error(
      `查询向量化失败：AI 服务返回 ${res.status}（${baseUrl}）。` +
        `dense 通道需要向量才能评测 —— 先跑 backfill-embeddings 并确认 EMBEDDING_API_KEY 可用。`,
    );
  }
  const body = await res.json();
  if (!Array.isArray(body.vectors) || body.vectors.length !== texts.length) {
    throw new Error(
      `查询向量化返回的向量数不对：期望 ${texts.length}，实际 ${body.vectors?.length ?? 0}`,
    );
  }
  return body.vectors;
}

// ---------------------------------------------------------------- 跑各策略

/**
 * 策略定义。
 *
 * `scoring` —— 参与 RRF 融合的打分通道（稀疏 / 稠密）
 * `filter`  —— 是否叠加结构过滤
 * `filterOnly` —— 只用结构过滤的结果（纯结构对照组，不融合）
 */
const STRATEGIES = {
  structured: { scoring: [], filterOnly: true },
  sparse: { scoring: ["sparse"], filter: false },
  dense: { scoring: ["dense"], filter: false },
  "hybrid-structured-sparse": { scoring: ["sparse"], filter: true },
  "hybrid-all": { scoring: ["sparse", "dense"], filter: true },
};

const requested = argValue("channels");

/**
 * 采样编号（`--sample=N`）—— LLM 口径那条链路不是确定性的，
 * 单次跑出来的数字没有意义，要连跑几次看**波动区间**。
 * 带编号落盘，多次采样互不覆盖。
 */
const SAMPLE = argValue("sample") ? `s${argValue("sample")}` : "";
const strategies = requested
  ? Object.fromEntries(
      requested.split(",").map((name) => {
        const key = name === "hybrid" ? "hybrid-all" : name;
        return [name, STRATEGIES[key] ?? STRATEGIES.sparse];
      }),
    )
  : STRATEGIES;

const results = {};
const perCase = {};

// dense 通道要查询向量 —— 只在真的用到 dense 的策略时才去取
const needsDense = Object.values(strategies).some((spec) =>
  spec.scoring.includes("dense"),
);
const queryVectors = needsDense
  ? await embedQueries(QUERIES.map((q) => q.query))
  : [];
if (needsDense) {
  console.log(
    `查询向量：已向量化 ${queryVectors.length} 条 query（dim=${queryVectors[0]?.length ?? 0}）`,
  );
}

// 意图先统一提取一次 —— 5 组策略比的是**召回通道**，不是意图提取。
// 意图一变，所有策略一起变；逐策略重提既慢（LLM 口径要调 5×25 次）又不公平
//（同一组策略之间甚至可能拿到不同的意图）。
const intents = [];
for (const q of QUERIES) {
  // ⚠️ 每条 query 按它自己的城市口径评测（0012）：
  // `cityCode` 缺省 = 产品默认城市（上海）—— 既有 25 条的行为逐字不变。
  intents.push(await extractIntent(q.query, q.cityCode ?? DEFAULT_CITY_CODE));
}
const intentSourceCounts = intents.reduce((acc, i) => {
  acc[i.source] = (acc[i.source] ?? 0) + 1;
  return acc;
}, {});
console.log(
  `意图提取口径：${INTENT_MODE}　来源分布：${Object.entries(intentSourceCounts)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ")}`,
);
if (INTENT_MODE === "llm" && (intentSourceCounts.rules ?? 0) > 0) {
  console.warn(
    `⚠️ 有 ${intentSourceCounts.rules} 条用例的意图提取走了**规则降级**（模型不可用/被限流），` +
      `不是 LLM 的成绩 —— 这组数字是「LLM + 规则」的加权平均，不能当 LLM 基线用。` +
      `先看限速（--pace）能不能避开上游 429。`,
  );
}

for (const [name, spec] of Object.entries(strategies)) {
  const rows = [];
  for (const [index, q] of QUERIES.entries()) {
    const intent = intents[index].intent;

    let rankedIds;
    if (spec.filterOnly) {
      // 纯结构对照组：只有结构过滤的结果，按时间升序排（与产品降级路径一致）
      const res = await retrieval.retrieve(q.query, intent, {
        structuredOnly: true,
      });
      rankedIds = res.activities.map((a) => a.id);
    } else {
      const res = await retrieval.retrieve(q.query, intent, {
        channels: spec.scoring,
        applyFilter: spec.filter ?? false,
        ...(spec.scoring.includes("dense")
          ? { queryVector: queryVectors[index] }
          : {}),
      });
      rankedIds = res.activities.map((a) => a.id);
    }

    const metrics = evaluate(rankedIds, q.expectedActivityIds);
    rows.push({
      id: q.id,
      ...metrics,
      rankedIds,
      intent,
      intentSource: intents[index].source,
      intentDegraded: intents[index].degraded,
    });
  }

  const n = rows.length;
  const avg = (k) => rows.reduce((s, r) => s + r[k], 0) / n;
  const noMatchCases = QUERIES.filter(
    (q) => q.expectedActivityIds.length === 0,
  );
  const noMatchFalsePositive = noMatchCases.reduce((s, q) => {
    const row = rows.find((r) => r.id === q.id);
    return s + (row ? row.falsePositives : 0);
  }, 0);

  results[name] = {
    avgRecall: avg("recall"),
    avgMrr: avg("mrr"),
    avgNdcg: avg("ndcg"),
    noMatchFalsePositive,
    totalFalsePositives: rows.reduce((s, r) => s + r.falsePositives, 0),
  };
  perCase[name] = rows;
}

// ---------------------------------------------------------------- 报告

const noMatchCount = QUERIES.filter(
  (q) => !q.expectedActivityIds.length,
).length;

console.log(
  `\n检索策略对比（评测集 ${QUERIES.length} 条，意图提取口径：${INTENT_MODE}）\n`,
);
console.log(
  "  策略                    Recall@10   MRR     NDCG@10   无解误召回   总误召回",
);
console.log("  " + "─".repeat(76));
for (const [name, r] of Object.entries(results)) {
  console.log(
    `  ${name.padEnd(22)}  ${r.avgRecall.toFixed(3)}       ${r.avgMrr.toFixed(3)}   ${r.avgNdcg.toFixed(3)}     ${r.noMatchFalsePositive}/${noMatchCount}         ${r.totalFalsePositives}`,
  );
}

// 分组统计：按 tags 看短板
const tagStats = {};
for (const q of QUERIES) {
  const row = perCase[Object.keys(strategies)[0]]?.find((r) => r.id === q.id);
  for (const tag of q.tags) {
    tagStats[tag] ??= { recall: 0, n: 0 };
    tagStats[tag].recall += row?.recall ?? 0;
    tagStats[tag].n += 1;
  }
}
console.log("\n  按用例类型看召回（以第一组策略为准）:");
for (const [tag, s] of Object.entries(tagStats).sort(
  (a, b) => a[1].recall / a[1].n - b[1].recall / b[1].n,
)) {
  const bar = "█".repeat(Math.round((s.recall / s.n) * 20)).padEnd(20, "░");
  console.log(
    `    ${tag.padEnd(24)} ${bar} ${(s.recall / s.n).toFixed(2)} (${s.n} 条)`,
  );
}

// 无解用例明细：定位是哪几条在误召回
console.log("\n  无解用例明细:");
for (const q of QUERIES.filter((x) => x.expectedActivityIds.length === 0)) {
  const parts = Object.entries(perCase).map(
    ([name, rows]) =>
      `${name}=${rows.find((r) => r.id === q.id)?.falsePositives ?? "?"}`,
  );
  console.log(`    ${q.id} ${q.query.padEnd(18)} ${parts.join("  ")}`);
}

// 落盘
if (args.includes("--save")) {
  const stamp = new Date().toISOString().slice(0, 10);
  const dir = join(REPO_ROOT, "evals", "results");
  mkdirSync(dir, { recursive: true });
  // **两种口径落两个文件** —— 名字里必须带口径，否则过两天就分不清
  // 哪个文件是规则版、哪个是 LLM 版（这正是本轮要避免的混比）。
  const file = join(
    dir,
    INTENT_MODE === "llm"
      ? `${stamp}-retrieval-llm-intent${SAMPLE ? `-${SAMPLE}` : ""}.json`
      : `${stamp}-retrieval${SAMPLE ? `-${SAMPLE}` : ""}.json`,
  );
  writeFileSync(
    file,
    JSON.stringify(
      {
        date: stamp,
        intentMode: INTENT_MODE,
        intentSourceCounts,
        strategies,
        results,
        cases: perCase,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\n结果已写入 ${file}`);
}

await prisma.$disconnect();
