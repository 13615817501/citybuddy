/**
 * 检索评测快照读取（`0010a` 调试台用）。
 *
 * 只读 `evals/results/` 下的评测产物 —— **不在页面里现场跑评测**。
 *
 * 规则（design D5）：
 *   1. 只看文件名含 `retrieval` 的（排除 `baseline-keyword` 与 `degraded*`）；
 *   2. 取文件名日期最新的一份；同日优先 `-llm-intent`（线上口径）；
 *      同日同为 llm 时优先**不带采样后缀**（`-s2` / `-s3` 是采样）的那份；
 *   3. 目录不存在 / 没有候选 / 文件损坏 / 口径不明 → 返回 `null`（前端整块不显示）。
 *
 * ⚠️ 为什么不读 `degraded*.json`：那是 2026-11-15 换模型时的理由降级率，
 * 技术债 ⑱ 已定性为 prompt 要求写具体时刻而非模型编数字 —— 展示一个已知过期
 * 且根因已定位的比率只会误导，它归 `0009b` 的评测报告。
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  AiDebugEvalSnapshot,
  AiDebugEvalStrategy,
} from "@citybuddy/shared";

/** 文件名形如 `2026-11-15-retrieval-llm-intent-s2.json`。 */
const RETRIEVAL_FILE = /^\d{4}-\d{2}-\d{2}-.*retrieval.*\.json$/;
const SAMPLE_SUFFIX = /-s\d+\.json$/;

interface Candidate {
  file: string;
  date: string;
  isLlm: boolean;
  isSample: boolean;
}

/** 候选文件的排序键：日期新 > llm 口径 > 非采样 > 文件名（保证确定性）。 */
function compareCandidates(a: Candidate, b: Candidate): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.isLlm !== b.isLlm) return a.isLlm ? 1 : -1;
  if (a.isSample !== b.isSample) return a.isSample ? -1 : 1;
  return a.file < b.file ? -1 : a.file > b.file ? 1 : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * 把一份结果文件解析成快照；形状不对就返回 `null`（跳过这份，不让它顶掉别的）。
 */
export function parseEvalSnapshot(
  file: string,
  raw: unknown,
): AiDebugEvalSnapshot | null {
  if (!isRecord(raw)) return null;

  const intentMode = raw.intentMode;
  if (intentMode !== "rules" && intentMode !== "llm") return null;

  const results = raw.results;
  if (!isRecord(results)) return null;

  const strategies: AiDebugEvalStrategy[] = [];
  for (const [strategy, value] of Object.entries(results)) {
    if (!isRecord(value)) return null;
    const avgRecall = asNumber(value.avgRecall);
    const avgMrr = asNumber(value.avgMrr);
    const avgNdcg = asNumber(value.avgNdcg);
    const noMatchFalsePositive = asNumber(value.noMatchFalsePositive);
    const totalFalsePositives = asNumber(value.totalFalsePositives);
    if (
      avgRecall === null ||
      avgMrr === null ||
      avgNdcg === null ||
      noMatchFalsePositive === null ||
      totalFalsePositives === null
    ) {
      return null;
    }
    strategies.push({
      strategy,
      avgRecall,
      avgMrr,
      avgNdcg,
      noMatchFalsePositive,
      totalFalsePositives,
    });
  }
  if (strategies.length === 0) return null;

  // 样本量：各策略的用例数（同一份评测集，取任一策略的条数）
  const cases = isRecord(raw.cases) ? raw.cases : {};
  const firstCases = Object.values(cases)[0];
  const sampleSize = Array.isArray(firstCases) ? firstCases.length : 0;

  const date = file.slice(0, 10);
  return { date, intentMode, sampleSize, file, strategies };
}

/**
 * 读目录里最新的一份检索评测快照。
 *
 * @param dir `evals/results` 的绝对路径
 */
export function readLatestEvalSnapshot(
  dir: string,
): AiDebugEvalSnapshot | null {
  let files: string[];
  try {
    if (!existsSync(dir)) return null;
    files = readdirSync(dir);
  } catch {
    return null;
  }

  const candidates: Candidate[] = files
    .filter((file) => RETRIEVAL_FILE.test(file))
    .map((file) => ({
      file,
      date: file.slice(0, 10),
      isLlm: file.includes("-llm-intent"),
      isSample: SAMPLE_SUFFIX.test(file),
    }))
    .sort(compareCandidates)
    .reverse();

  // 从最新往回找：第一份**能解析**的就是答案（坏文件不该顶掉次新的好文件）
  for (const candidate of candidates) {
    try {
      const raw: unknown = JSON.parse(
        readFileSync(join(dir, candidate.file), "utf8"),
      );
      const snapshot = parseEvalSnapshot(candidate.file, raw);
      if (snapshot) return snapshot;
    } catch {
      // 损坏的文件：跳过，继续看次新的
    }
  }
  return null;
}

/**
 * 定位 `evals/results` 目录。
 *
 * 候选位置按「最可能」排序：仓库根（`pnpm dev` / `pnpm start` 的 cwd）、
 * monorepo 子包（`apps/api`）、以及从本文件位置往上找几层。
 * 部署镜像里没有 `evals/` 时返回 `null` —— 调用方据此整块不显示。
 */
export function resolveEvalResultsDir(): string | null {
  const roots = [process.cwd(), join(process.cwd(), "..", "..")];
  for (const root of roots) {
    const dir = join(root, "evals", "results");
    if (existsSync(dir)) return dir;
  }

  let current = __dirname;
  for (let depth = 0; depth < 8; depth += 1) {
    const dir = join(current, "evals", "results");
    if (existsSync(dir)) return dir;
    const parent = join(current, "..");
    if (parent === current) break;
    current = parent;
  }
  return null;
}
