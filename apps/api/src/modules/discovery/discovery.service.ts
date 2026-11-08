import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Prisma } from "@prisma/client";
import type { Activity } from "@citybuddy/shared";
import { PrismaService } from "../../prisma/prisma.service";
import { toActivity } from "../activity/activity.service";
import type { ActivityRow } from "../activity/activity.repository";
import type { DiscoverDto } from "./dto/discovery.dto";
import { extractIntentByRules } from "./retrieval/intent";
import type { Intent } from "./retrieval/intent";
import { RetrievalService } from "./retrieval/retrieval.service";
import type {
  ActivityRow as RetrievalActivityRow,
  ChannelHit,
} from "./retrieval/retrieval.service";

/**
 * AI 服务返回的匹配结果。
 *
 * 字段名是 snake_case —— 服务间契约由 AI 服务的 Pydantic 模型定义，
 * 这边用类型断言对齐（跨进程 HTTP 契约不在 packages/shared 的管辖范围内）。
 */
interface AiReasonResult {
  /** 候选 activityId -> 匹配理由 */
  reasons: Record<string, string>;
  summary: string;
  degraded: boolean;
}

/** AI 服务返回的意图提取结果。 */
interface AiIntentResult {
  intent: Intent;
  source: "llm" | "rules";
  degraded: boolean;
}

export interface DiscoveryResult {
  items: Array<
    Activity & {
      /** 匹配度 0–100，来自融合排序的归一化 */
      matchScore?: number;
      /** 一句话匹配理由 */
      matchReason?: string;
    }
  >;
  summary: string;
  /** true 表示走了降级路径（AI 超时或不可用） */
  degraded: boolean;
  /** 是否触发了冷启动排序（候选不足时的官方优先规则） */
  coldStart: boolean;
  /** 结构化意图，透传给前端与 B 端调试台 */
  intent: Intent;
}

/** AI 服务整体超时预算（毫秒）。PRD 要求匹配接口 3 秒内，超时降级。 */
const AI_TIMEOUT_MS = 5000;

/**
 * 冷启动阈值：候选少于这个数时启用「官方活动与高信用分优先」排序。
 *
 * 规格见 `openspec/specs/activity-discovery/spec.md` 的
 * 「冷启动时优先推荐官方与高信用分活动」。
 */
const COLD_START_THRESHOLD = 5;

/**
 * AI 找局。
 *
 * 链路（与评测器跑的是同一条，保证「评测的数字 = 用户看到的」）：
 *
 *   自然语言
 *     → 意图提取（LLM，失败降级到规则）
 *     → 三路召回：结构过滤约束候选集 + 稀疏/稠密做 RRF 融合
 *     → 冷启动排序（候选不足时官方与高信用分优先）
 *     → 理由生成（LLM，失败降级到规则文案）
 *     → 结果 + 降级标记 + 三路原始排名（写入 MatchLog）
 *
 * PRD 要求：AI 接口 3 秒内响应；超时（>5s）或不可用时必须降级为
 * 普通条件筛选，并明确告知用户已降级。
 */
@Injectable()
export class DiscoveryService {
  private readonly logger = new Logger(DiscoveryService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly retrieval: RetrievalService,
  ) {}

  async discover(
    userId: string | undefined,
    dto: DiscoverDto,
  ): Promise<DiscoveryResult> {
    const startedAt = Date.now();
    let degraded = false;

    // ---- 1. 意图提取：LLM 优先，失败降级到规则
    const intentResult = await this.extractIntent(dto.query);
    const intent = intentResult.intent;
    degraded = degraded || intentResult.degraded;

    // ---- 2. 召回：结构过滤约束候选集，稀疏 + 稠密做 RRF 融合
    const queryVector = await this.embedQuery(dto.query);
    if (!queryVector) {
      // 一级降级：embedding 不可用 -> 稠密通道缺席，只走稀疏 + 结构
      degraded = true;
    }

    const retrieval = await this.retrieval.retrieve(dto.query, intent, {
      channels: ["sparse", "dense"],
      queryVector,
    });

    if (retrieval.activities.length === 0) {
      await this.logMatch(
        userId,
        dto.query,
        intent,
        retrieval,
        degraded,
        Date.now() - startedAt,
      );
      return {
        items: [],
        summary: "暂时没有满足条件的活动，要不要自己发起一个？",
        degraded,
        coldStart: false,
        intent,
      };
    }

    // ---- 3. 冷启动排序：候选不足时官方活动与高信用分优先
    const limit = dto.limit ?? 10;
    const coldStart = retrieval.activities.length < COLD_START_THRESHOLD;
    const ranked = coldStart
      ? this.applyColdStartOrder(retrieval.activities)
      : retrieval.activities;

    // 检索层用的是轻量投影（够排序即可），响应要完整的活动信息 ——
    // 按 id 批量取回完整行，并保持检索给出的顺序。
    const fullRows = await this.loadActivitiesInOrder(
      ranked.slice(0, limit).map((a) => a.id),
    );

    // ---- 4. 理由生成：LLM 生成，失败降级到规则文案
    const topCandidates = ranked.slice(0, limit);
    const reasonResult = await this.generateReasons(dto.query, topCandidates);
    degraded = degraded || reasonResult.degraded;

    const maxRrf = retrieval.fused[0]?.rrfScore ?? 0;
    const items = fullRows.map((row, index) => {
      // 融合分归一化到 0–100：第一名 100 分，按 RRF 分数比例衰减
      const rrf = retrieval.fused.find((f) => f.id === row.id)?.rrfScore ?? 0;
      const matchScore =
        maxRrf > 0 ? Math.round((rrf / maxRrf) * 100) : 100 - index;
      return {
        ...toActivity(row),
        matchScore,
        matchReason: reasonResult.reasons[row.id],
      };
    });

    await this.logMatch(
      userId,
      dto.query,
      intent,
      retrieval,
      degraded,
      Date.now() - startedAt,
    );

    return {
      items,
      summary: reasonResult.summary || "为你找到以下匹配的活动",
      degraded,
      coldStart,
      intent,
    };
  }

  // -------------------------------------------------------------- 冷启动排序

  /**
   * 冷启动排序：官方活动优先，其次按局长信用分降序。
   *
   * 只在候选数少于阈值时启用 —— 活动充足时按原打分排序，不额外施加规则。
   */
  private applyColdStartOrder(
    activities: RetrievalActivityRow[],
  ): RetrievalActivityRow[] {
    return [...activities].sort((a, z) => {
      if (a.isOfficial !== z.isOfficial) return a.isOfficial ? -1 : 1;
      return z.hostCreditScore - a.hostCreditScore;
    });
  }

  /**
   * 按给定 id 批量取回完整活动行，并保持传入顺序。
   *
   * 检索层用轻量投影（够排序与过滤即可），响应需要完整活动信息。
   * 一次查询取回，避免逐条查库。
   */
  private async loadActivitiesInOrder(ids: string[]): Promise<ActivityRow[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.activity.findMany({
      where: { id: { in: ids } },
      include: { host: { select: { nickname: true, creditScore: true } } },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    // 保持检索给出的顺序（数据库返回顺序不保证一致）
    return ids
      .map((id) => byId.get(id))
      .filter((r): r is ActivityRow => Boolean(r));
  }

  // -------------------------------------------------------------- 意图提取

  /**
   * 意图提取。LLM 优先，失败降级到规则版。
   *
   * 降级是**产品要求**（AI 不可用时匹配功能不能整体不可用），
   * 不是异常处理的副作用。规则版的短板写在 `retrieval/intent.ts` 里。
   */
  private async extractIntent(query: string): Promise<AiIntentResult> {
    const knownDistricts = await this.knownDistricts();

    try {
      const payload = await this.callAi<AiIntentResult>("/discovery/intent", {
        query,
        known_categories: [
          "sports",
          "food",
          "outdoor",
          "culture",
          "boardgame",
          "study",
          "other",
        ],
        known_districts: knownDistricts,
      });

      if (!payload?.intent) throw new Error("ai-service returned no intent");
      return {
        intent: this.normalizeIntent(payload.intent),
        source: payload.source ?? "llm",
        degraded: payload.degraded ?? false,
      };
    } catch (error) {
      this.logger.warn(
        `discovery.intent-degraded error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return {
        intent: extractIntentByRules(query, knownDistricts),
        source: "rules",
        degraded: true,
      };
    }
  }

  /** 把 AI 服务返回的意图规整成 `Intent` 形状（缺字段补默认值）。 */
  private normalizeIntent(
    raw: Partial<Intent> & { categories?: string[] },
  ): Intent {
    const categories = (raw.categories ?? []).map((c) => c.toUpperCase());
    const intent: Intent = {
      categories,
      categoryMode: raw.categoryMode ?? "all",
    };
    if (raw.district) intent.district = raw.district;
    if (typeof raw.budgetCents === "number")
      intent.budgetCents = raw.budgetCents;
    if (typeof raw.earliestHour === "number")
      intent.earliestHour = raw.earliestHour;
    if (typeof raw.latestHour === "number") intent.latestHour = raw.latestHour;
    if (raw.dateFrom) intent.dateFrom = raw.dateFrom;
    if (raw.dateTo) intent.dateTo = raw.dateTo;
    return intent;
  }

  private async knownDistricts(): Promise<string[]> {
    const rows = await this.prisma.activity.findMany({
      select: { district: true },
      distinct: ["district"],
    });
    return rows.map((r) => r.district).filter((d): d is string => Boolean(d));
  }

  // -------------------------------------------------------------- 理由生成

  /**
   * 理由生成。LLM 不可用时降级到规则文案（由数据模板拼出，不经 LLM）。
   *
   * 候选 ID 白名单由 AI 服务侧执行（它拿到的是候选数组），
   * 这边再兜一层：不在候选里的理由直接丢弃。
   */
  private async generateReasons(
    query: string,
    candidates: RetrievalActivityRow[],
  ): Promise<AiReasonResult> {
    try {
      const payload = await this.callAi<AiReasonResult>("/discovery/reason", {
        query,
        candidates: candidates.map((row) => ({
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
        })),
      });

      const allowed = new Set(candidates.map((c) => c.id));
      const reasons: Record<string, string> = {};
      for (const [id, reason] of Object.entries(payload?.reasons ?? {})) {
        if (!allowed.has(id)) {
          this.logger.warn(`discovery.reason-unknown-candidate id=${id}`);
          continue;
        }
        reasons[id] = reason;
      }

      return {
        reasons,
        summary: payload?.summary ?? "",
        degraded: payload?.degraded ?? false,
      };
    } catch (error) {
      this.logger.warn(
        `discovery.reason-degraded error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return {
        reasons: this.fallbackReasons(candidates),
        summary: "AI 服务暂时不可用，已按匹配度为你排序。",
        degraded: true,
      };
    }
  }

  /**
   * 规则文案降级：由候选数据模板拼出，不经 LLM。
   *
   * 这也是「理由数值必须可追溯」的兜底 —— 模板里的每个值都直接来自候选数据。
   */
  private fallbackReasons(
    candidates: RetrievalActivityRow[],
  ): Record<string, string> {
    const reasons: Record<string, string> = {};
    for (const row of candidates) {
      const parts = [row.title];
      if (row.district) parts.push(row.district);
      if (row.feeCents !== null && row.feeCents > 0) {
        parts.push(`${row.feeCents / 100}元`);
      } else {
        parts.push("免费");
      }
      reasons[row.id] = parts.join(" · ");
    }
    return reasons;
  }

  // -------------------------------------------------------------- 向量化

  /** 查询向量。AI 服务不可用时返回 null（稠密通道缺席，不影响其余链路）。 */
  private async embedQuery(query: string): Promise<number[] | null> {
    try {
      const payload = await this.callAi<{ vectors?: number[][] }>(
        "/embedding",
        { texts: [query] },
      );
      const vector = payload?.vectors?.[0];
      return Array.isArray(vector) ? vector : null;
    } catch (error) {
      this.logger.warn(
        `discovery.embed-degraded error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  // -------------------------------------------------------------- AI 调用

  /** 调 AI 微服务；超时即视为不可用。 */
  private async callAi<T>(path: string, body: unknown): Promise<T> {
    const baseUrl = this.config.get<string>(
      "app.aiServiceUrl",
      "http://localhost:8000",
    );
    const apiKey = this.config.get<string>("app.aiServiceApiKey", "");

    const res = await fetch(`${baseUrl}/api/v1${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { "X-API-Key": apiKey } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });

    if (!res.ok) {
      throw new Error(`ai-service ${path} responded ${res.status}`);
    }
    return (await res.json()) as T;
  }

  // -------------------------------------------------------------- 匹配日志

  /**
   * 记录匹配日志，供 B 端 AI 调试台查看三路召回打分。
   *
   * 埋点失败不能影响主流程。
   */
  private async logMatch(
    userId: string | undefined,
    query: string,
    intent: Intent,
    retrieval: {
      channels: Record<string, ChannelHit[]>;
      fused: Array<{ id: string; rrfScore: number }>;
    },
    degraded: boolean,
    latencyMs: number,
  ): Promise<void> {
    try {
      await this.prisma.matchLog.create({
        data: {
          userId: userId ?? null,
          query,
          intent: intent as unknown as Prisma.InputJsonValue,
          recalls: {
            channels: retrieval.channels,
            fused: retrieval.fused,
          } as unknown as Prisma.InputJsonValue,
          engine: degraded ? "FALLBACK" : "AI",
          degraded,
          latencyMs,
        },
      });
    } catch (error) {
      this.logger.debug(
        `match log failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
