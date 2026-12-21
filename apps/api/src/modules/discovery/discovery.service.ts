import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Prisma } from "@prisma/client";
import type { Activity } from "@citybuddy/shared";
import type {
  AiDebugChannel,
  AiDebugDegradeReason,
  AiDebugFusedItem,
  AiDebugRunResponse,
} from "@citybuddy/shared";
import { PrismaService } from "../../prisma/prisma.service";
import { DEFAULT_CITY_CODE } from "../../common/geo/districts";
import { AiServiceClient } from "../../common/ai/ai-service.client";
import { toActivity } from "../activity/activity.service";
import { StorageService } from "../storage/storage.service";
import type { ActivityRow } from "../activity/activity.repository";
import {
  parseAiEmbeddingResponse,
  parseAiIntentResponse,
  parseAiReasonResponse,
  toIntent,
  toReasonMap,
} from "./ai-contract";
import type { DiscoverDto } from "./dto/discovery.dto";
import { extractIntentByRules } from "./retrieval/intent";
import type { Intent } from "./retrieval/intent";
import { RetrievalService } from "./retrieval/retrieval.service";
import type {
  ActivityRow as RetrievalActivityRow,
  ChannelHit,
  RetrievalResult,
} from "./retrieval/retrieval.service";
import { RRF_K } from "./retrieval/retrieval.service";
import { DiscoveryRateLimiter } from "./rate-limit.service";
import { buildMatchReasons, type MatchReason } from "./retrieval/match-reasons";

export interface DiscoveryResult {
  items: Array<
    Activity & {
      /** 匹配度 0–100，来自融合排序的归一化 */
      matchScore?: number;
      /** 一句话匹配理由 */
      matchReason?: string;
      /** **结构化**匹配理由（位置 / 费用 / 偏好）—— 见 `retrieval/match-reasons.ts` */
      matchReasons?: MatchReason[];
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

/**
 * **整个请求**的 AI 预算（毫秒）—— 不是每次调用各自的超时。
 *
 * PRD 要求匹配接口 3 秒内响应，超时（>5s）或不可用时必须降级；
 * 规格「AI 响应超时」那条 Scenario 写的是「系统在 5 秒后返回降级结果」。
 *
 * 之前这里是「每次调用 5 秒」，而一次匹配要调三次 AI
 * （意图提取 → 向量化 → 理由生成）—— 上游挂死时总耗时 3×5 = **15 秒**，
 * 实测过（`MatchLog.latencyMs=15069`），规格被违反。
 *
 * 现在改成**请求级预算**：预算在请求开始时算好，各次调用共享；
 * 预算耗尽后**不再发起新的 AI 调用**，直接用规则版兜底并标 `degraded=true`。
 */
const AI_BUDGET_MS = 5000;

/**
 * 冷启动阈值默认值。
 *
 * 真正的取值来自配置 `DISCOVERY_COLD_START_THRESHOLD`（默认 5）——
 * 这里只是配置读不到时的兜底，**不要**把它当成「唯一出处」：
 * 规格里「阈值可配置」是一条 Scenario，写死会让规格与实现不一致。
 */
const COLD_START_THRESHOLD_FALLBACK = 5;

/**
 * 意图提取结果。
 *
 * `intent` 已经过 `ai-contract` 落到 API 内部的 `Intent` 形状，
 * 下游（检索层、日志、前端）不再关心 AI 服务那边是 snake_case 还是 camelCase。
 */
interface IntentResult {
  intent: Intent;
  source: "llm" | "rules";
  degraded: boolean;
}

/** 理由来源（与 `packages/shared` 的 `AiDebugFusedItem.reasonSource` 同口径）。 */
type ReasonSource = "llm" | "rules" | "unknown";

/**
 * 一次匹配的**过程信息** —— 调试台要的就是这些，正常链路不看。
 *
 * 抽成独立形状而不是塞进 `DiscoveryResult`：C 端响应契约不能因为调试台要多几个字段而变形。
 */
interface MatchDiagnostics {
  /** 意图来自模型还是规则 */
  intentSource: "llm" | "rules";
  /** 向量化模型名；没拿到向量时为 null */
  embeddingModel: string | null;
  /** 活动 id → 理由来源 */
  reasonSources: Record<string, ReasonSource>;
  /** 降级原因（意图 / 向量化 / 理由） */
  degradeReasons: AiDebugDegradeReason[];
  /** 检索层的完整返回（试跑时带 `explain` 信息） */
  retrieval: RetrievalResult;
  latencyMs: number;
}

/**
 * AI 找局。
 *
 * 链路（与评测器跑的是同一条，保证「评测的数字 = 用户看到的」）：
 *
 *   自然语言
 *     → 限流闸（超限则完全不调 AI，直接走条件筛选）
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
    private readonly rateLimiter: DiscoveryRateLimiter,
    private readonly storage: StorageService,
    /**
     * AI 服务客户端（与合规判定、帮写共用同一个）——
     * HTTP 调用 + 超时 + 错误转译只写一份，抄三遍必然漂移。
     */
    private readonly ai: AiServiceClient,
  ) {}

  async discover(
    userId: string | undefined,
    dto: DiscoverDto,
    roles: string[] = [],
  ): Promise<DiscoveryResult> {
    const startedAt = Date.now();

    // ---- 0. 限流闸：超限就完全不调 AI，直接走条件筛选
    //
    // 限流放在最前面，因为它是**成本闸**：一旦超限，后面的意图提取、embedding、
    // 理由生成每一次调用都是白花钱。
    const rateLimit = this.rateLimiter.check(userId, roles);
    if (rateLimit.limited) {
      return (await this.match(userId, dto, { useAi: false, startedAt }))
        .result;
    }

    return (await this.match(userId, dto, { useAi: true, startedAt })).result;
  }

  /**
   * B 端调试台试跑（`0010a`）。
   *
   * **与用户匹配跑同一条链路**（同一个私有 `match()`），区别只有三处：
   *   · 不调限流闸（试跑不该消耗 C 端额度，也不该被限流拦成降级）
   *   · 不取用户上下文（一律按产品默认城市，理由不引用任何人的偏好）
   *   · 不写 `match_logs`（试跑不是「用户的一次匹配」，写进去会污染成功率 / 降级率口径）
   *
   * 检索层额外开 `explain`，拿到被排除项及原因、兜底层与实际使用的 RRF 常数。
   */
  async debugRun(query: string, limit = 10): Promise<AiDebugRunResponse> {
    const startedAt = Date.now();
    const { result, diagnostics } = await this.match(
      undefined,
      { query, limit },
      {
        useAi: true,
        startedAt,
        dryRun: true,
      },
    );
    return this.toDebugResponse(query, result, diagnostics);
  }

  /** `match()` 的过程信息 + 结果 → 调试台响应。 */
  private toDebugResponse(
    query: string,
    result: DiscoveryResult,
    diagnostics: MatchDiagnostics,
  ): AiDebugRunResponse {
    const { retrieval } = diagnostics;

    // 标题查表：命中、兜底、被排除的三类行里都有
    const rowsById = new Map<string, RetrievalActivityRow>();
    for (const row of [
      ...retrieval.activities,
      ...(retrieval.fallback ?? []),
      ...(retrieval.excluded ?? []).map((e) => e.activity),
    ]) {
      rowsById.set(row.id, row);
    }

    const rankOf = (channel: "sparse" | "dense", id: string): number | null =>
      retrieval.channels[channel]?.find((hit) => hit.id === id)?.rank ?? null;

    const channels: AiDebugChannel[] = (["sparse", "dense"] as const).map(
      (channel) => {
        const hits = retrieval.channels[channel] ?? [];
        // 稠密通道拿不到查询向量时是「缺席」，不是「零命中」
        const unavailable =
          channel === "dense" && diagnostics.embeddingModel === null;
        return {
          channel,
          available: !unavailable,
          unavailableReason: unavailable
            ? "查询向量化失败，稠密通道缺席"
            : null,
          hits: hits.map((hit) => ({
            activityId: hit.id,
            title: rowsById.get(hit.id)?.title ?? hit.id,
            rank: hit.rank,
            score: hit.score,
          })),
        };
      },
    );

    const rrfById = new Map(retrieval.fused.map((f) => [f.id, f.rrfScore]));
    const k = retrieval.rrfK ?? RRF_K;

    const fused: AiDebugFusedItem[] = result.items.map((item) => {
      const id = item.id;
      const row = rowsById.get(id);
      const sparseRank = rankOf("sparse", id);
      const denseRank = rankOf("dense", id);
      const contributions = [
        sparseRank !== null
          ? {
              channel: "sparse" as const,
              rank: sparseRank,
              term: 1 / (k + sparseRank),
            }
          : null,
        denseRank !== null
          ? {
              channel: "dense" as const,
              rank: denseRank,
              term: 1 / (k + denseRank),
            }
          : null,
      ].filter((c): c is NonNullable<typeof c> => c !== null);

      const rrfScore = rrfById.get(id) ?? 0;
      // 与列表内**相邻**结果同分（被 topK 截断掉的同分结果不参与检测）
      const neighbours = result.items.filter((other) => other.id !== id);
      const tieBreakApplied = neighbours.some(
        (other) => (rrfById.get(other.id) ?? 0) === rrfScore && rrfScore > 0,
      );

      return {
        activityId: id,
        title: item.title,
        category: row?.category ?? item.category,
        district: row?.district ?? item.district,
        feeCents: row?.feeCents ?? item.feeCents,
        scheduledAt: (
          row?.scheduledAt ?? new Date(item.scheduledAt)
        ).toISOString(),
        capacity: row?.capacity ?? item.capacity,
        enrolledCount: row?.enrolledCount ?? item.enrolledCount,
        isOfficial: row?.isOfficial ?? item.isOfficial,
        hostCreditScore: row?.hostCreditScore ?? 0,
        channelRanks: { sparse: sparseRank, dense: denseRank },
        rrfScore,
        contributions,
        tieBreak: {
          applied: tieBreakApplied,
          enrolledCount: row?.enrolledCount ?? item.enrolledCount,
          hostCreditScore: row?.hostCreditScore ?? 0,
        },
        matchScore: item.matchScore ?? 0,
        reason: item.matchReason ?? "",
        reasonSource: diagnostics.reasonSources[id] ?? "rules",
        fromFallback: !rrfById.has(id),
      };
    });

    const intent = result.intent;
    return {
      query,
      intent: {
        categories: intent.categories,
        categoryMode: intent.categoryMode ?? "all",
        cityCode: intent.cityCode ?? this.defaultCityCode(),
        district: intent.district ?? null,
        districtCode: intent.districtCode ?? null,
        budgetCents: intent.budgetCents ?? null,
        earliestHour: intent.earliestHour ?? null,
        latestHour: intent.latestHour ?? null,
        source: diagnostics.intentSource,
      },
      recall: {
        channels,
        candidateCount: retrieval.candidateCount ?? retrieval.activities.length,
        excluded: (retrieval.excluded ?? []).map((e) => ({
          activityId: e.activity.id,
          title: e.activity.title,
          reasons: e.reasons,
        })),
        fallback: (retrieval.fallback ?? []).map((a) => ({
          activityId: a.id,
          title: a.title,
        })),
      },
      fused,
      degraded: result.degraded,
      degradeReasons: diagnostics.degradeReasons,
      coldStart: result.coldStart,
      latencyMs: diagnostics.latencyMs,
      config: {
        rrfK: k,
        embeddingModel: diagnostics.embeddingModel,
      },
    };
  }

  /**
   * 匹配主流程。
   *
   * `useAi` 为 false 时是**限流降级路径**：
   * 不调 AI，意图走规则版，召回只走结构通道，理由走规则文案，响应标 `degraded=true`。
   *
   * `dryRun` 为 true 时是**调试台试跑**：同一套流程，但
   * 不取用户上下文、不写匹配日志，并让检索层额外返回可解释信息。
   */
  private async match(
    userId: string | undefined,
    dto: DiscoverDto,
    options: { useAi: boolean; startedAt: number; dryRun?: boolean },
  ): Promise<{ result: DiscoveryResult; diagnostics: MatchDiagnostics }> {
    const { useAi, startedAt } = options;
    const dryRun = options.dryRun ?? false;
    let degraded = !useAi;
    const degradeReasons: AiDebugDegradeReason[] = [];

    // 请求级 AI 预算：三次 AI 调用共享这一份预算。
    // 预算耗尽后不再发起新调用（`callAi` 直接抛错 → 走降级），
    // 保证「系统在 5 秒后返回降级结果」（规格「AI 响应超时」）。
    const deadline = startedAt + AI_BUDGET_MS;

    // ---- 1. 意图提取：LLM 优先，失败降级到规则
    //
    // 城市维度：**用户常住城市 ?? 产品默认城市**
    // （0004a 起 `User.homeCityCode` 落地了 —— 这正是 0003 规格里那句
    //  「用户常住城市缺失时回落为建号时写入的默认城市」）
    // 试跑（dryRun）**不取用户上下文** —— 运营账号的常住城市与偏好不该影响调试结果。
    const userCtx = dryRun ? null : await this.userContext(userId);
    const fallbackCityCode = userCtx?.homeCityCode ?? this.defaultCityCode();

    let intent: Intent;
    let intentSource: "llm" | "rules";
    if (useAi) {
      const intentResult = await this.extractIntent(
        dto.query,
        deadline,
        fallbackCityCode,
      );
      intent = intentResult.intent;
      intentSource = intentResult.source;
      degraded = degraded || intentResult.degraded;
      if (intentResult.degraded) degradeReasons.push("intent");
    } else {
      // 限流路径：不调 AI，意图只能用规则版
      intent = extractIntentByRules(
        dto.query,
        await this.knownDistricts(fallbackCityCode),
        fallbackCityCode,
      );
      intentSource = "rules";
      degradeReasons.push("intent");
    }

    // ---- 2. 召回：结构过滤约束候选集，稀疏 + 稠密做 RRF 融合
    const embedding = useAi
      ? await this.embedQuery(dto.query, deadline)
      : { vector: null, model: null };
    const queryVector = embedding.vector;
    if (useAi && !queryVector) {
      // 一级降级：embedding 不可用 -> 稠密通道缺席，只走稀疏 + 结构
      degraded = true;
      degradeReasons.push("embedding");
    }

    const retrieval = useAi
      ? await this.retrieval.retrieve(dto.query, intent, {
          channels: ["sparse", "dense"],
          queryVector,
          explain: dryRun,
        })
      : await this.retrieval.retrieve(dto.query, intent, {
          structuredOnly: true,
          explain: dryRun,
        });

    const diagnostics = (latencyMs: number): MatchDiagnostics => ({
      intentSource,
      embeddingModel: embedding.model,
      reasonSources: {},
      degradeReasons,
      retrieval,
      latencyMs,
    });

    if (retrieval.activities.length === 0) {
      await this.logMatch(
        userId,
        dto.query,
        intent,
        retrieval,
        degraded,
        Date.now() - startedAt,
        dryRun,
      );
      return {
        result: {
          items: [],
          summary: "暂时没有满足条件的活动，要不要自己发起一个？",
          degraded,
          coldStart: false,
          intent,
        },
        diagnostics: diagnostics(Date.now() - startedAt),
      };
    }

    // ---- 3. 冷启动排序：候选不足时官方活动与高信用分优先
    const limit = dto.limit ?? 10;
    const coldStart = retrieval.activities.length < this.coldStartThreshold();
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
    const reasonResult = useAi
      ? await this.generateReasons(dto.query, topCandidates, deadline)
      : {
          reasons: this.fallbackReasons(topCandidates),
          sources: Object.fromEntries(
            topCandidates.map((c) => [c.id, "rules" as const]),
          ),
          summary: "",
          degraded: true,
        };
    degraded = degraded || reasonResult.degraded;
    if (reasonResult.degraded) degradeReasons.push("reason");

    const maxRrf = retrieval.fused[0]?.rrfScore ?? 0;
    const items = fullRows.map((row, index) => {
      // 融合分归一化到 0–100：第一名 100 分，按 RRF 分数比例衰减
      const rrf = retrieval.fused.find((f) => f.id === row.id)?.rrfScore ?? 0;
      const matchScore =
        maxRrf > 0 ? Math.round((rrf / maxRrf) * 100) : 100 - index;
      return {
        ...toActivity(row, { publicBaseUrl: this.storage.publicBaseUrl }),
        matchScore,
        matchReason: reasonResult.reasons[row.id],
        // **结构化理由**（位置 / 费用 / 偏好）—— 每条都是真实字段的复述
        matchReasons: buildMatchReasons({
          activity: {
            city: row.city,
            district: row.district,
            address: row.address,
            category: row.category,
            description: row.description,
            feeMode: row.feeMode,
            feeCents: row.feeCents,
            tags: row.tags,
          },
          intent: {
            district: intent.district,
            budgetCents: intent.budgetCents,
          },
          preferenceSubTags: userCtx?.preferenceSubTags,
          preferenceTags: userCtx?.preferenceTags,
        }),
      };
    });

    await this.logMatch(
      userId,
      dto.query,
      intent,
      retrieval,
      degraded,
      Date.now() - startedAt,
      dryRun,
    );

    const latencyMs = Date.now() - startedAt;
    return {
      result: {
        items,
        summary:
          reasonResult.summary ||
          (useAi
            ? "为你找到以下匹配的活动"
            : "请求太频繁，先按条件给你筛了一波活动"),
        degraded,
        coldStart,
        intent,
      },
      diagnostics: {
        ...diagnostics(latencyMs),
        reasonSources: reasonResult.sources,
      },
    };
  }

  /**
   * 冷启动阈值（候选数少于它就启用「官方优先 + 高信用分优先」）。
   *
   * 规格见 `openspec/specs/activity-discovery/spec.md` 的
   * 「冷启动时优先推荐官方与高信用分活动」，其中有一条 Scenario 是
   * 「阈值可配置」—— 所以它必须是配置项，不是常量。
   */
  private coldStartThreshold(): number {
    return (
      this.config.get<number>("app.discoveryColdStartThreshold") ??
      COLD_START_THRESHOLD_FALLBACK
    );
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
  private async extractIntent(
    query: string,
    deadline: number,
    fallbackCityCode: string,
  ): Promise<IntentResult> {
    // ⚠️ **按城市取白名单**（0012）—— 两座城的区名混在一起会让
    // 上海用户说「滨江」时命中杭州滨江，把上海的活动全滤掉。
    const knownDistricts = await this.knownDistricts(fallbackCityCode);

    try {
      const payload = await this.callAi(
        "/discovery/intent",
        {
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
        },
        deadline,
      );

      const parsed = parseAiIntentResponse(payload);
      const intent = toIntent(parsed.intent, fallbackCityCode);
      if (parsed.intent.district && !intent.districtCode) {
        this.logger.warn(
          `discovery.intent-unknown-district district=${parsed.intent.district}`,
        );
      }
      return {
        ...parsed,
        intent,
      };
    } catch (error) {
      this.logger.warn(
        `discovery.intent-degraded error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return {
        intent: extractIntentByRules(query, knownDistricts, fallbackCityCode),
        source: "rules",
        degraded: true,
      };
    }
  }

  /**
   * 默认城市代码（产品维度）。
   *
   * **用户常住城市优先**：0004a 之后 `User.homeCityCode` 落地了，
   * 结构过滤的城市维度应当是「用户常住城市 ?? 产品默认城市」
   * —— 这正是 0003 规格里那句「用户常住城市缺失时回落为建号时写入的默认城市」。
   */
  private defaultCityCode(): string {
    return this.config.get<string>("app.defaultCityCode") ?? DEFAULT_CITY_CODE;
  }

  /**
   * 用户的匹配上下文：常住城市 + **偏好细分标签**。
   *
   * 偏好细分标签是**用户自己勾的那些**（不可推导）——
   * 拼「偏好吻合」那条理由时用它（见 `match-reasons.ts`）。
   *
   * 查不到用户、用户没填常住城市 → 返回 `null`，
   * 由调用方回落到产品默认城市。
   *
   * **查不到用户不能让整个匹配失败** —— 匹配接口要能匿名调用（未登录也能逛），
   * 所以这里的错误一律吞掉并记日志。
   */
  private async userContext(userId: string | undefined): Promise<{
    homeCityCode: string | null;
    preferenceSubTags: string[];
    preferenceTags: string[];
  } | null> {
    if (!userId) return null;
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          homeCityCode: true,
          preferenceSubTags: true,
          preferenceTags: true,
        },
      });
      if (!user) return null;
      return {
        homeCityCode: user.homeCityCode ?? null,
        preferenceSubTags: user.preferenceSubTags ?? [],
        preferenceTags: user.preferenceTags ?? [],
      };
    } catch (error) {
      this.logger.warn(
        `discovery.home-city-failed userId=${userId} error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  /**
   * 库中已知的区域名 —— **按城市取**（0012）。
   *
   * ⚠️ **为什么必须按城市取**：
   * 这份名单有两个用途 —— ① 给 AI 的 `known_districts` 白名单；
   * ② 规则版的区名候选。多城市下若把两座城的区名混在一起：
   * - 上海用户说「周末滨江羽毛球」⇒ 命中**杭州**的「滨江」⇒
   *   `cityCode` 仍是上海而 `districtCode` 是杭州滨江
   *   ⇒ 结构过滤「城市 + 区域」同时生效 ⇒ **上海的活动被全部滤掉**；
   * - AI 也可能被诱导返回别的城市的区名。
   *
   * ⚠️ **白名单仍来自「库里有活动的区」而不是字典全集**（既有设计，保留）：
   * 若用字典全集，AI 会返回**库里根本没有活动的区**（「建德」一条都没有）
   * ⇒ 结构过滤把候选全滤掉 ⇒ **比现在更差**。
   * 代价：**冷启动城市**（一个活动都没有）拿不到区粒度，只按城市过滤 ——
   * 这是**正确**行为（库里没有该市的区，再细分也没意义）。
   */
  private async knownDistricts(cityCode: string): Promise<string[]> {
    const rows = await this.prisma.activity.findMany({
      where: { cityCode },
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
    deadline: number,
  ): Promise<{
    reasons: Record<string, string>;
    /** 活动 id → 理由来源（调试台用） */
    sources: Record<string, ReasonSource>;
    summary: string;
    degraded: boolean;
  }> {
    try {
      const payload = await this.callAi(
        "/discovery/reason",
        {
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
        },
        deadline,
      );

      const parsed = parseAiReasonResponse(payload);
      const allowed = new Set(candidates.map((c) => c.id));
      const { reasons, unknownIds } = toReasonMap(parsed.reasons, allowed);
      for (const id of unknownIds) {
        this.logger.warn(`discovery.reason-unknown-candidate id=${id}`);
      }

      // 白名单过滤后可能一个理由都不剩（模型全给了候选外的 id）。
      // 规格要求「每个结果都要有理由」—— 缺了就用规则文案补上，
      // 不能让结果里出现空理由。
      const missing = candidates.filter((c) => !reasons[c.id]);
      if (missing.length > 0) {
        this.logger.warn(
          `discovery.reason-missing-after-whitelist count=${missing.length}`,
        );
        Object.assign(reasons, this.fallbackReasons(missing));
      }

      /**
       * 理由来源。
       *
       * AI 服务只给**批级** `degraded`，不给逐条来源 —— 它内部的幻觉守卫
       * 可能已把其中若干条回退成规则文案。所以这一批降级时，AI 给的那几条
       * 只能标 `unknown`（不把规则文案呈现为 AI 解释）；API 侧补的一律 `rules`。
       */
      const fromAi: ReasonSource = parsed.degraded ? "unknown" : "llm";
      const sources: Record<string, ReasonSource> = {};
      for (const candidate of candidates) {
        sources[candidate.id] = missing.some((m) => m.id === candidate.id)
          ? "rules"
          : fromAi;
      }

      return {
        reasons,
        sources,
        summary: parsed.summary,
        degraded: parsed.degraded || missing.length > 0,
      };
    } catch (error) {
      this.logger.warn(
        `discovery.reason-degraded error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return {
        reasons: this.fallbackReasons(candidates),
        sources: Object.fromEntries(candidates.map((c) => [c.id, "rules"])),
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

  /**
   * 查询向量 + 实际使用的向量模型名。AI 服务不可用时向量为 null（稠密通道缺席，
   * 不影响其余链路）；模型名如实返回，调试台展示它而不是写死一个。
   */
  private async embedQuery(
    query: string,
    deadline: number,
  ): Promise<{ vector: number[] | null; model: string | null }> {
    try {
      const payload = await this.callAi(
        "/embedding",
        { texts: [query] },
        deadline,
      );
      const parsed = parseAiEmbeddingResponse(payload);
      const vector = parsed.vectors[0];
      return {
        vector: Array.isArray(vector) ? vector : null,
        model: parsed.model || null,
      };
    } catch (error) {
      this.logger.warn(
        `discovery.embed-degraded error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return { vector: null, model: null };
    }
  }

  // -------------------------------------------------------------- AI 调用

  /**
   * 调 AI 微服务；超时即视为不可用。
   *
   * `deadline` 是**整个请求**的截止时间戳（不是本次调用的超时）——
   * 三次 AI 调用共享一份预算，预算耗尽后直接抛错走降级，
   * 保证「系统在 5 秒后返回降级结果」（规格「AI 响应超时」）。
   *
   * 返回 `unknown` 而不是泛型 `T` —— 响应的形状由调用方通过 `ai-contract`
   * 显式解析，不在这里做类型断言。断言等于把「两端契约对不上」这件事藏起来，
   * 而这类不匹配的失败方式恰恰是**静默失效**。
   */
  private async callAi(
    path: string,
    body: unknown,
    deadline: number,
  ): Promise<unknown> {
    return this.ai.post(path, body, { deadline });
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
    /** 调试台试跑**不写日志** —— 它不是用户的一次匹配，写进去会污染成功率 / 降级率口径 */
    dryRun = false,
  ): Promise<void> {
    if (dryRun) return;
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
