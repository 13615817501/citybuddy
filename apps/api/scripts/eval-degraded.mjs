/**
 * AI 输出质量评测 —— **degraded 率**（幻觉防护触发率）。
 *
 * 口径见 `harness/evals/README.md`「AI 输出质量口径」：
 *   `apps/ai-service/app/services/reason.py` 的 `_check_reason` 是 PRD「幻觉防护」的落点 ——
 *   理由里出现的数字必须能在候选数据里核对上，对不上就丢掉这条理由、退回规则文案，
 *   并把这次响应标成 `degraded=true`。
 *
 * **degraded 率 = 模型写的理由里被守卫挡掉的占比**。它衡量的是**模型的数字纪律**，
 * 不是我们的策略 —— 守卫永远在，降级是它的正常表现。
 *
 * 候选集怎么来：**走生产链路**（LLM 意图提取 → 查询向量化 → 三路召回 → 冷启动排序 → 前 10 条），
 * 与 `discovery.service.ts` 同一条路径 —— 否则测的是「我另写的一套候选」，没有意义。
 *
 * 为什么还要读 AI 服务的日志：
 *   响应里的 `degraded` 是**整批**的标志（有一个候选被挡掉，整批就是 true），
 *   答不出「哪几条被挡了、被挡的原因是什么」。日志里
 *   `ai.reason.fabricated_number` / `price_leak` / `distance_leak` 逐条记了原因。
 *   **归因靠日志的时序**：请求是串行发的，`ai.reason.generated` 每请求一条，
 *   它前面的守卫事件就属于这个请求。
 *
 * 用法：
 *   pnpm --filter @citybuddy/api eval:degraded
 *   AI_SERVICE_LOG=/path/ai-service.log pnpm --filter @citybuddy/api eval:degraded
 *
 *   `AI_SERVICE_LOG` 可选 —— 不给就只报 degraded 率，不报原因分布。
 *   注意：日志归因要求**同一个 AI 服务实例**处理本次全部请求，
 *   所以要么指向那个实例，要么把日志重定向到 `AI_SERVICE_LOG` 再跑。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { RetrievalService } from "../src/modules/discovery/retrieval/retrieval.service";
import { extractIntentByRules } from "../src/modules/discovery/retrieval/intent";
import {
  parseAiEmbeddingResponse,
  parseAiIntentResponse,
  toIntent,
} from "../src/modules/discovery/ai-contract";
import { DEFAULT_CITY_CODE } from "../src/common/geo/districts";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(SCRIPT_DIR, "..", "..", "..");

const prisma = new PrismaClient();
const QUERIES = JSON.parse(
  readFileSync(join(REPO_ROOT, "evals", "queries.json"), "utf8"),
).queries;

const AI_SERVICE_URL = process.env.AI_SERVICE_URL ?? "http://localhost:8765";
const AI_SERVICE_API_KEY = process.env.AI_SERVICE_API_KEY ?? "";
const AI_SERVICE_LOG = process.env.AI_SERVICE_LOG ?? "";

/**
 * 采样编号（`--sample=N`）—— LLM 那条链路不是确定性的，
 * 单次跑出来的数字没有意义，要连跑几次看**波动区间**。
 * 带编号落盘，多次采样互不覆盖。
 */
const SAMPLE = (() => {
  const arg = process.argv
    .slice(2)
    .find((a) => a.startsWith("--sample="))
    ?.split("=")
    .slice(1)
    .join("=");
  return arg ? `s${arg}` : "";
})();

/** 生产链路的返回条数（`discovery.service.ts` 的默认 limit）。 */
const LIMIT = 10;
/** 冷启动阈值（候选不足这个数就启用官方优先 + 高信用分优先）。 */
const COLD_START_THRESHOLD = 5;

const INTENT_CATEGORIES = [
  "sports",
  "food",
  "outdoor",
  "culture",
  "boardgame",
  "study",
  "other",
];

const retrieval = new RetrievalService(prisma);

const districts = [
  ...new Set(
    (await prisma.activity.findMany({ select: { district: true } }))
      .map((a) => a.district)
      .filter(Boolean),
  ),
];

// ---------------------------------------------------------------- AI 调用

/**
 * 调用间隔（毫秒）—— `--pace=MS`。
 *
 * **为什么要限速**：上游模型网关有速率限制。本脚本一轮要打 25 次意图提取
 * + 25 次理由生成（同一分钟里 50 次），连打会被 429 限流；
 * AI 服务遇到 429 会**自己降级到规则版**（这正是它该做的事）。
 * 但对评测来说那是「这批理由压根不是模型写的」——
 * degraded 率会假性归零（模型没出手，守卫当然拦不到东西）。
 *
 * 所以默认限速 3 秒一次（`--pace=0` 可关掉，但不建议）。
 */
const PACE_MS = Number(
  (() => {
    const arg = process.argv
      .slice(2)
      .find((a) => a.startsWith("--pace="))
      ?.split("=")
      .slice(1)
      .join("=");
    return arg ?? 3000;
  })(),
);

let lastLlmCallAt = 0;

/** 限速闸：两次模型调用之间至少隔 PACE_MS。 */
async function throttle() {
  if (PACE_MS <= 0) return;
  const wait = PACE_MS - (Date.now() - lastLlmCallAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastLlmCallAt = Date.now();
}

async function callAi(path, body) {
  // 只有走模型的两个端点需要限速；向量化走的是另一个供应商
  if (path === "/discovery/intent" || path === "/discovery/reason") {
    await throttle();
  }
  const res = await fetch(`${AI_SERVICE_URL}/api/v1${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(AI_SERVICE_API_KEY ? { "X-API-Key": AI_SERVICE_API_KEY } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`ai-service ${path} 返回 ${res.status}`);
  }
  return res.json();
}

/** LLM 意图提取（与线上同一条链路）。 */
async function extractIntent(query) {
  const payload = await callAi("/discovery/intent", {
    query,
    known_categories: INTENT_CATEGORIES,
    known_districts: districts,
  });
  const parsed = parseAiIntentResponse(payload);
  return {
    intent: toIntent(parsed.intent, DEFAULT_CITY_CODE),
    source: parsed.source,
  };
}

/** 查询向量化（稠密通道用）。 */
async function embedQuery(query) {
  const payload = await callAi("/embedding", { texts: [query] });
  const vectors = parseAiEmbeddingResponse(payload).vectors;
  return vectors[0] ?? null;
}

// ---------------------------------------------------------------- 生产链路

/**
 * 走一遍生产链路，取出「用户会看到的 10 条候选」。
 *
 * 顺序照抄 `discovery.service.ts`：
 *   意图提取（LLM）→ 查询向量化 → 三路召回（稀疏+稠密+结构约束）→ 冷启动排序 → 前 N 条
 */
async function productionCandidates(query) {
  const { intent } = await extractIntent(query);
  const queryVector = await embedQuery(query);
  const result = await retrieval.retrieve(query, intent, {
    channels: ["sparse", "dense"],
    queryVector,
  });

  // 冷启动排序：候选不足阈值时官方优先、再按信用分降序
  const coldStart = result.activities.length < COLD_START_THRESHOLD;
  const ranked = coldStart
    ? [...result.activities].sort((a, z) => {
        if (a.isOfficial !== z.isOfficial) return a.isOfficial ? -1 : 1;
        return z.hostCreditScore - a.hostCreditScore;
      })
    : result.activities;

  return {
    coldStart,
    rows: ranked.slice(0, LIMIT),
  };
}

/** 候选 → AI 服务理由生成接口要的形状（照抄 discovery.service.ts 的映射）。 */
function toReasonCandidate(row) {
  return {
    activity_id: row.id,
    title: row.title,
    description: row.description,
    category: row.category.toLowerCase(),
    tags: row.tags,
    district: row.district,
    scheduled_at: row.scheduledAt.toISOString(),
    fee_cents: row.feeCents,
    enrolled_count: row.enrolledCount,
    host_credit_score: row.hostCreditScore,
  };
}

// ---------------------------------------------------------------- 规则文案

/**
 * 规则文案（`reason.py` 的 `_rule_reason`）的 **镜像**。
 *
 * 为什么要在评测脚本里重写一遍：
 *   响应里只说「整批 degraded 了」，答不出**哪几条**退回规则文案 ——
 *   而「哪几条退回」正是 degraded 率的分母口径。
 *   这里按同样的规则算出规则文案，跟响应逐条比对：
 *   一样的就是退回规则文案，不一样的就是模型自己写的。
 *
 * 这里是**刻意的重复**：AI 服务那边改了文案模板，这边就对不上 ——
 * 对不上会被下面的自检报出来（而不是悄悄算出一个错的数）。
 * 规则本身照抄 `apps/ai-service/app/core/parsing.py` 与 `reason.py`。
 */
const BUDGET_MENTION =
  /元|块钱|块|¥|￥|rmb|预算|价格|费用|花费|人均|收费|多少钱|便宜|划算|免单/i;
const DISTANCE_MENTION =
  /距离|多远|附近|周边|步行|公里|千米|km|\d+\s*米|顺路|地铁/i;

/** 截断到 40 字，且不把数字劈成两半（劈开会变成另一个数）。 */
function truncateReason(text, limit = 40) {
  if (text.length <= limit) return text;
  let cut = limit;
  while (cut > 0 && /\d/.test(text[cut - 1]) && /\d/.test(text[cut])) {
    cut -= 1;
  }
  return text.slice(0, cut);
}

function ruleReason(candidate, query) {
  const parts = [];
  parts.push(
    candidate.district
      ? `${candidate.district}的${candidate.title}`
      : candidate.title,
  );
  if (BUDGET_MENTION.test(query) && candidate.fee_cents != null) {
    parts.push(`${candidate.fee_cents / 100}元`);
  }
  if (DISTANCE_MENTION.test(query) && candidate.distance_m != null) {
    parts.push(`距你${candidate.distance_m}米`);
  }
  return truncateReason(parts.join("，"));
}

// ---------------------------------------------------------------- 主流程

const rows = [];

for (const q of QUERIES) {
  const { coldStart, rows: candidates } = await productionCandidates(q.query);

  if (candidates.length === 0) {
    // 没候选就没有理由可生成 —— 这条不计入分母（线上也是直接返回空列表）
    rows.push({
      id: q.id,
      query: q.query,
      tags: q.tags,
      coldStart,
      candidates: 0,
      degraded: false,
      reasons: [],
      causes: [],
    });
    continue;
  }

  const payload = await callAi("/discovery/reason", {
    query: q.query,
    candidates: candidates.map(toReasonCandidate),
  });

  const reasonById = new Map(
    (payload.reasons ?? []).map((r) => [r.activity_id, r.reason]),
  );

  // 逐条判定：这条理由是模型写的，还是退回规则文案的
  const perCandidate = candidates.map((row) => {
    const candidate = toReasonCandidate(row);
    const reason = reasonById.get(row.id) ?? "";
    const expected = ruleReason(candidate, q.query);
    return {
      activityId: row.id,
      title: row.title,
      reason,
      fellBack: reason.trim() === expected.trim(),
    };
  });

  rows.push({
    id: q.id,
    query: q.query,
    tags: q.tags,
    coldStart,
    candidates: candidates.length,
    degraded: payload.degraded === true,
    summary: payload.summary ?? "",
    fellBack: perCandidate.filter((c) => c.fellBack).length,
    perCandidate,
    causes: [],
  });
}

// ---------------------------------------------------------------- 日志归因

/**
 * 从 AI 服务日志里把「哪条候选被挡、为什么」归到请求上。
 *
 * 归因靠时序：请求串行发，日志里每个请求的形态是
 *
 *   [守卫事件 ...] → ai.reason.generated
 *
 * —— 守卫事件在候选循环里打，汇总行在循环之后打，
 * 所以**守卫事件属于它后面那条 generated**，不是前面那条。
 * （这个顺序搞反了，每条原因都会挂到隔壁请求头上，
 *   表现出来就是「某个用例 1 条候选却报了 5 次降级」这种离谱数字。）
 */
function attributeCauses(logText, requests) {
  const events = [];
  let pending = [];
  for (const line of logText.split(/\r?\n/)) {
    if (line.includes("ai.reason.generated")) {
      events.push({ causes: pending });
      pending = [];
      continue;
    }
    for (const [event, cause] of [
      ["ai.reason.fabricated_number", "fabricated_number"],
      ["ai.reason.price_leak", "price_leak"],
      ["ai.reason.distance_leak", "distance_leak"],
      ["ai.reason.unknown_candidate", "unknown_candidate"],
      ["ai.reason.degraded", "model_unavailable"],
    ]) {
      if (line.includes(event)) {
        pending.push(cause);
        break;
      }
    }
  }

  // 请求顺序 = 日志里 generated 的顺序（请求是串行发的）
  const nonEmpty = requests.filter((r) => r.candidates > 0);
  if (events.length !== nonEmpty.length) {
    console.warn(
      `⚠️ 日志里的请求数（${events.length}）与实际请求数（${nonEmpty.length}）对不上 —— ` +
        `归因不可靠，原因分布按「未知」处理。` +
        `（多半是 AI 服务日志没被重定向到 AI_SERVICE_LOG，或期间有别的请求混进来）`,
    );
    return nonEmpty.map(() => ({ causes: [] }));
  }
  return events.map((e) => e.causes);
}

if (AI_SERVICE_LOG && existsSync(AI_SERVICE_LOG)) {
  const causes = attributeCauses(readFileSync(AI_SERVICE_LOG, "utf8"), rows);
  const nonEmpty = rows.filter((r) => r.candidates > 0);
  nonEmpty.forEach((r, i) => {
    r.causes = causes[i] ?? [];
  });
}

// ---------------------------------------------------------------- 统计

/**
 * 三个口径，分开报，别混：
 *
 *   规则文案率   退回规则文案的候选 / 候选总数
 *                —— 「用户看到的理由里，有多少不是模型写的」
 *   守卫拦截率   被幻觉防护挡掉的候选 / 候选总数
 *                —— 「模型写的理由里，有多少编了数字」← **degraded 率的主口径**
 *   整批降级率   degraded=true 的请求 / 有候选的请求
 *                —— 线上响应上的那个标志位
 *
 * 规则文案率 ≥ 守卫拦截率：差额是「模型压根没给这条候选的理由」（也退回规则文案，
 * 但不是被守卫挡的）。分母不同，别拿错口径去比旧记录。
 */
const totalCandidates = rows.reduce((s, r) => s + r.candidates, 0);
const ruleTextCandidates = rows.reduce((s, r) => s + (r.fellBack ?? 0), 0);
const guardBlockedCandidates = rows.reduce(
  (s, r) =>
    s +
    (r.causes ?? []).filter(
      (c) =>
        c === "fabricated_number" ||
        c === "price_leak" ||
        c === "distance_leak",
    ).length,
  0,
);
const degradedQueries = rows.filter((r) => r.degraded).length;
const nonEmptyQueries = rows.filter((r) => r.candidates > 0).length;

const causeCounts = {};
for (const r of rows) {
  for (const cause of r.causes ?? []) {
    causeCounts[cause] = (causeCounts[cause] ?? 0) + 1;
  }
}

/** 按用例类型（queries.json 的 tags）分组 —— 口径要求「模型 × query 类型」。 */
const byTag = {};
for (const r of rows) {
  for (const tag of r.tags) {
    byTag[tag] ??= {
      candidates: 0,
      fellBack: 0,
      guardBlocked: 0,
      queries: 0,
      degradedQueries: 0,
    };
    byTag[tag].candidates += r.candidates;
    byTag[tag].fellBack += r.fellBack ?? 0;
    byTag[tag].guardBlocked += (r.causes ?? []).filter(
      (c) =>
        c === "fabricated_number" ||
        c === "price_leak" ||
        c === "distance_leak",
    ).length;
    byTag[tag].queries += 1;
    byTag[tag].degradedQueries += r.degraded ? 1 : 0;
  }
}

/** 自检：被守卫挡掉的候选数不该超过退回规则文案的候选数。 */
for (const r of rows) {
  const guard = (r.causes ?? []).filter(
    (c) =>
      c === "fabricated_number" || c === "price_leak" || c === "distance_leak",
  ).length;
  if (guard > (r.fellBack ?? 0)) {
    console.warn(
      `⚠️ ${r.id}：守卫挡了 ${guard} 条，但只有 ${r.fellBack} 条退回规则文案 —— ` +
        `归因或规则文案镜像对不上，这组数不可信`,
    );
  }
}

// ---------------------------------------------------------------- 报告

console.log("\nAI 输出质量：理由生成的 degraded 率（幻觉防护触发率）\n");
console.log(`  AI 服务：${AI_SERVICE_URL}`);
console.log(
  `  候选总数：${totalCandidates}　有候选的用例：${nonEmptyQueries}/${rows.length}`,
);
console.log(
  `  规则文案率：${
    totalCandidates
      ? ((ruleTextCandidates / totalCandidates) * 100).toFixed(1)
      : "0.0"
  }%  (${ruleTextCandidates}/${totalCandidates})  ← 用户看到的理由里不是模型写的比例`,
);
console.log(
  `  degraded 率（守卫拦截，主口径）：${
    totalCandidates
      ? ((guardBlockedCandidates / totalCandidates) * 100).toFixed(1)
      : "0.0"
  }%  (${guardBlockedCandidates}/${totalCandidates})`,
);
console.log(
  `  degraded 用例（整批级）：${degradedQueries}/${nonEmptyQueries} = ${
    nonEmptyQueries
      ? ((degradedQueries / nonEmptyQueries) * 100).toFixed(1)
      : "0.0"
  }%`,
);

if (Object.keys(causeCounts).length > 0) {
  console.log("\n  降级原因分布：");
  const causeNames = {
    fabricated_number: "理由里写了候选数据里没有的数字",
    price_leak: "泄露了用户没提的价格",
    distance_leak: "泄露了用户没提的距离",
    unknown_candidate: "模型给了候选外的 id（白名单丢弃）",
    model_unavailable: "模型不可用（整批退回规则文案）",
  };
  for (const [cause, count] of Object.entries(causeCounts).sort(
    (a, b) => b[1] - a[1],
  )) {
    console.log(
      `    ${cause.padEnd(20)} ${String(count).padStart(3)}  ${causeNames[cause] ?? ""}`,
    );
  }
  if ((causeCounts.model_unavailable ?? 0) > 0) {
    console.warn(
      `\n⚠️ 有 ${causeCounts.model_unavailable} 次模型调用不可用（多半是上游 429 限流）—— ` +
        `这些请求的理由**全是规则文案**，不是模型写的。` +
        `守卫拦截率会因此**假性偏低**，这组数字不能直接当基线。`,
    );
  }
} else {
  console.log(
    "\n  （未提供 AI_SERVICE_LOG 或日志里没有守卫事件 —— 原因分布不可得）",
  );
}

console.log("\n  按用例类型看（守卫拦截率 / 规则文案率）：");
for (const [tag, s] of Object.entries(byTag).sort(
  (a, b) =>
    b[1].guardBlocked / Math.max(b[1].candidates, 1) -
    a[1].guardBlocked / Math.max(a[1].candidates, 1),
)) {
  const rate = s.candidates ? s.guardBlocked / s.candidates : 0;
  const ruleRate = s.candidates ? s.fellBack / s.candidates : 0;
  const bar = "█".repeat(Math.round(rate * 20)).padEnd(20, "░");
  console.log(
    `    ${tag.padEnd(24)} ${bar} ${(rate * 100).toFixed(0)}% / ${(ruleRate * 100).toFixed(0)}%  (拦截 ${s.guardBlocked}，规则文案 ${s.fellBack}，候选 ${s.candidates}，整批降级 ${s.degradedQueries}/${s.queries})`,
  );
}

console.log("\n逐条：");
for (const r of rows) {
  if (r.candidates === 0) {
    console.log(`  ${r.id}  ${r.query.padEnd(30)} 无候选`);
    continue;
  }
  const guard = (r.causes ?? []).filter(
    (c) =>
      c === "fabricated_number" || c === "price_leak" || c === "distance_leak",
  ).length;
  console.log(
    `  ${r.id}  ${r.query.padEnd(30)} 候选 ${String(r.candidates).padStart(2)}　守卫拦截 ${guard}　规则文案 ${r.fellBack}　${(r.causes ?? []).join(",") || "—"}`,
  );
}

// ---------------------------------------------------------------- 落盘

const stamp = new Date().toISOString().slice(0, 10);
const resultDir = join(REPO_ROOT, "evals", "results");
mkdirSync(resultDir, { recursive: true });
const outFile = join(
  resultDir,
  `${stamp}-degraded${SAMPLE ? `-${SAMPLE}` : ""}.json`,
);
writeFileSync(
  outFile,
  JSON.stringify(
    {
      date: stamp,
      sample: SAMPLE || null,
      metric: "reason-degraded-rate",
      description:
        "理由生成的 degraded 率（幻觉防护触发率）；候选集走生产链路（LLM 意图 → 三路召回 → 前 10 条）",
      aiServiceUrl: AI_SERVICE_URL,
      totalCandidates,
      ruleTextCandidates,
      ruleTextRate: totalCandidates ? ruleTextCandidates / totalCandidates : 0,
      guardBlockedCandidates,
      degradedCandidateRate: totalCandidates
        ? guardBlockedCandidates / totalCandidates
        : 0,
      degradedQueries,
      nonEmptyQueries,
      degradedQueryRate: nonEmptyQueries
        ? degradedQueries / nonEmptyQueries
        : 0,
      causeCounts,
      byTag,
      cases: rows,
    },
    null,
    2,
  ),
  "utf8",
);
console.log(`\n结果已写入 ${outFile}`);

await prisma.$disconnect();
