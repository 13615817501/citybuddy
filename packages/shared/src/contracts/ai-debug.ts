import { z } from "zod";

/**
 * B 端「AI 意图检索调试台」的跨端契约（`0010a`）。
 *
 * **只放链路里真实存在的维度**。设计稿 B06 画了但链路里没有的
 * （意图置信度、细分类目与标签映射号、解析出的绝对日期区间、地标坐标 / 半径 / 距离、
 * 社交氛围倾向、独立的「标签与履约信用」打分通道、敏感词拦截率、向量索引类型、链路 P99 耗时）
 * **一律不写进契约** —— 契约里没有字段，前端就没有「必须编一个数字填上去」的压力。
 * `test/ai-debug.spec.ts` 用键集合断言守住这条。
 *
 * ⚠️ **本文件被 `apps/api` 引用时只能用 `import type`** —— shared 只发 `.ts` 源码，
 * 而 api 是 CommonJS（见 `apps/api/src/common/constants/activity-capacity.ts` 的论证）。
 */

/** 参与打分的召回通道。结构过滤**不在其中** —— 它只约束候选集，不给相关性分数。 */
export const AiDebugChannelNameSchema = z.enum(["sparse", "dense"]);
export type AiDebugChannelName = z.infer<typeof AiDebugChannelNameSchema>;

/** 降级原因：意图降级到规则版 / 查询向量拿不到（稠密通道缺席）/ 理由回退规则文案。 */
export const AiDebugDegradeReasonSchema = z.enum([
  "intent",
  "embedding",
  "reason",
]);
export type AiDebugDegradeReason = z.infer<typeof AiDebugDegradeReasonSchema>;

/** 调试台试跑请求。校验口径与 C 端 `POST /discovery` 一致（1–200 字，limit 1–50）。 */
export const AiDebugRunRequestSchema = z.object({
  /** 自然语言描述，如「周末滨江羽毛球，50元以内，新手友好」 */
  query: z.string().min(1).max(200),
  /** 返回条数上限，缺省 10 */
  limit: z.number().int().min(1).max(50).default(10),
});
export type AiDebugRunRequest = z.infer<typeof AiDebugRunRequestSchema>;

/**
 * 识别出的意图。
 *
 * 未识别到的维度是 `null`（**字段恒定存在**）—— 前端据此不渲染该维度，
 * 而不是渲染成「0 元」「无限制」这类编造值。
 */
export const AiDebugIntentSchema = z.object({
  /** 类别（库里的枚举大写，如 `SPORTS`） */
  categories: z.array(z.string()),
  /** 类别之间的关系：all = 每个都要满足，any = 任一满足 */
  categoryMode: z.enum(["all", "any"]),
  /** 城市编码（GB/T 2260）；试跑不带用户上下文，一律是产品默认城市 */
  cityCode: z.string(),
  district: z.string().nullable(),
  districtCode: z.string().nullable(),
  /** 预算硬上限（分） */
  budgetCents: z.number().int().nullable(),
  /** 一天中的最早开始小时（0–23） */
  earliestHour: z.number().int().min(0).max(23).nullable(),
  /** 一天中的最晚开始小时（0–23） */
  latestHour: z.number().int().min(0).max(23).nullable(),
  /** 意图来自模型还是规则降级 */
  source: z.enum(["llm", "rules"]),
});
export type AiDebugIntent = z.infer<typeof AiDebugIntentSchema>;

/** 某一路通道里的一条命中。 */
export const AiDebugHitSchema = z.object({
  activityId: z.string(),
  title: z.string(),
  /** 该通道内的排名（1 起） */
  rank: z.number().int().min(1),
  /** 该通道内的原始分数（稀疏是 BM25 分，稠密是余弦相似度） */
  score: z.number(),
});
export type AiDebugHit = z.infer<typeof AiDebugHitSchema>;

/**
 * 一路召回通道。
 *
 * `available: false` 时 `hits` 恒为空数组、`unavailableReason` 说明原因
 * （例如查询向量拿不到）—— 前端显示「缺席」而不是空列表。
 */
export const AiDebugChannelSchema = z.object({
  channel: AiDebugChannelNameSchema,
  available: z.boolean(),
  unavailableReason: z.string().nullable(),
  hits: z.array(AiDebugHitSchema),
});
export type AiDebugChannel = z.infer<typeof AiDebugChannelSchema>;

/** 被排除的候选及原因（基础可见性不满足 + 不满足意图，两类都算）。 */
export const AiDebugExcludedSchema = z.object({
  activityId: z.string(),
  title: z.string(),
  /** 至少一条原因 */
  reasons: z.array(z.string()).min(1),
});
export type AiDebugExcluded = z.infer<typeof AiDebugExcludedSchema>;

/** 融合分的一路贡献：`term = 1 / (k + rank)`。 */
export const AiDebugContributionSchema = z.object({
  channel: AiDebugChannelNameSchema,
  rank: z.number().int().min(1),
  term: z.number(),
});
export type AiDebugContribution = z.infer<typeof AiDebugContributionSchema>;

/** 最终排序里的一条结果。 */
export const AiDebugFusedItemSchema = z.object({
  activityId: z.string(),
  title: z.string(),
  /** 库里的类别枚举（大写） */
  category: z.string(),
  district: z.string().nullable(),
  /** 人均费用（分）；`null` 表示免费或未填 */
  feeCents: z.number().int().nullable(),
  /** 开始时刻（ISO 8601） */
  scheduledAt: z.string(),
  capacity: z.number().int().min(0),
  enrolledCount: z.number().int().min(0),
  isOfficial: z.boolean(),
  /** 团长**有效**信用分（人工纠偏在有效期内时是调整值） */
  hostCreditScore: z.number(),
  /** 各路通道内的排名；未命中为 `null` */
  channelRanks: z.object({
    sparse: z.number().int().min(1).nullable(),
    dense: z.number().int().min(1).nullable(),
  }),
  /** RRF 融合得分；兜底层的结果没有通道命中，得分为 0 */
  rrfScore: z.number().min(0),
  /** 融合分的构成；各项相加等于 `rrfScore` */
  contributions: z.array(AiDebugContributionSchema),
  /**
   * 与列表内相邻结果同分、先后由热度 → 团长信用分决定。
   *
   * `applied` 为 false 时另外两项仍给出真实值（便于运营对照），
   * 但页面只在 `applied` 为 true 时标「同分」。
   */
  tieBreak: z.object({
    applied: z.boolean(),
    enrolledCount: z.number().int().min(0),
    hostCreditScore: z.number(),
  }),
  /** 匹配度 0–100（融合分归一化） */
  matchScore: z.number().int().min(0).max(100),
  /** 匹配理由（每条结果都有，缺了就用规则文案补） */
  reason: z.string(),
  /**
   * 理由来源。
   *
   * - `llm`     AI 服务返回，且**该批理由响应未降级** —— 逐条来自模型。
   * - `rules`   API 侧规则模板补的（AI 不可用 / 白名单丢弃 / 模型漏给）。
   * - `unknown` AI 服务返回，但**该批标记了降级** —— AI 服务内部的幻觉守卫
   *   可能已把其中若干条回退成规则文案，而它只给批级 `degraded`、不给逐条来源，
   *   API 层无从区分。标成 `unknown` 是为了**不把规则文案呈现为 AI 解释**。
   */
  reasonSource: z.enum(["llm", "rules", "unknown"]),
  /** 通过结构过滤但没被任何通道命中、靠兜底层保留 */
  fromFallback: z.boolean(),
});
export type AiDebugFusedItem = z.infer<typeof AiDebugFusedItemSchema>;

/**
 * 调试台试跑响应。
 *
 * 试跑与用户匹配走同一条链路，但**不写匹配日志、不消耗限流额度、不带用户上下文**。
 */
export const AiDebugRunResponseSchema = z.object({
  query: z.string(),
  intent: AiDebugIntentSchema,
  recall: z.object({
    /** 参与打分的两路通道（结构过滤不在其中） */
    channels: z.array(AiDebugChannelSchema),
    /** 结构过滤后的候选数量 */
    candidateCount: z.number().int().min(0),
    /** 被排除的候选及原因 */
    excluded: z.array(AiDebugExcludedSchema),
    /** 兜底层保留的活动 */
    fallback: z.array(z.object({ activityId: z.string(), title: z.string() })),
  }),
  /** 最终排序（空数组 = 没有满足条件的活动） */
  fused: z.array(AiDebugFusedItemSchema),
  /** 整体是否降级（任一环节降级即 true） */
  degraded: z.boolean(),
  degradeReasons: z.array(AiDebugDegradeReasonSchema),
  /** 是否触发冷启动排序 */
  coldStart: z.boolean(),
  /** 本次试跑耗时（毫秒） */
  latencyMs: z.number().int().min(0),
  /** 本次试跑**实际使用**的配置（只读展示，不可调） */
  config: z.object({
    /** RRF 常数 k */
    rrfK: z.number().int().positive(),
    /** 向量化模型名；拿不到查询向量时为 `null` */
    embeddingModel: z.string().nullable(),
  }),
});
export type AiDebugRunResponse = z.infer<typeof AiDebugRunResponseSchema>;

/** 评测快照里的一路策略指标。 */
export const AiDebugEvalStrategySchema = z.object({
  /** 策略名（如 `sparse` / `dense` / `hybrid-all`） */
  strategy: z.string(),
  avgRecall: z.number(),
  avgMrr: z.number(),
  avgNdcg: z.number(),
  /** 无解 query 被返回了结果的条数（越低越好） */
  noMatchFalsePositive: z.number().int().min(0),
  totalFalsePositives: z.number().int().min(0),
});
export type AiDebugEvalStrategy = z.infer<typeof AiDebugEvalStrategySchema>;

/**
 * 匹配记录的一行（历史抽屉与首页最近记录用）。
 *
 * ⚠️ **只有这五项** —— 调试台要的是「谁在什么时候问了什么、有没有降级、多快」，
 * 不是匹配日志的完整内容（完整内容在 `MatchLog` 表里，运维能查库）。
 */
export const AiDebugMatchLogSchema = z.object({
  id: z.string(),
  query: z.string(),
  /** 那次匹配是否走了降级路径 */
  degraded: z.boolean(),
  latencyMs: z.number().int().min(0),
  /** ISO 8601 */
  createdAt: z.string(),
});
export type AiDebugMatchLog = z.infer<typeof AiDebugMatchLogSchema>;

/**
 * 匹配记录的**分页**响应。
 *
 * `total` 是**过滤后**的总条数（不是全表条数）—— 前端据此算总页数。
 */
export const AiDebugMatchLogPageSchema = z.object({
  items: z.array(AiDebugMatchLogSchema),
  total: z.number().int().min(0),
});
export type AiDebugMatchLogPage = z.infer<typeof AiDebugMatchLogPageSchema>;

/**
 * AI 微服务连通状态 —— 调试台顶部警告条的唯一依据。
 *
 * ⚠️ **这是真实探测的结果**（打 AI 服务的 `/health`），不是猜的：
 * 连不上时页面显示「当前为纯结构化检索」。
 */
export const AiDebugAiStatusSchema = z.object({
  available: z.boolean(),
});
export type AiDebugAiStatus = z.infer<typeof AiDebugAiStatusSchema>;

/**
 * 检索评测快照 —— 读 `evals/results/` 下最新的一份。
 *
 * 读不到任何快照时接口返回 `null`（不是空对象）—— 前端整块不显示。
 * 日期与口径必须一起展示，避免把过期快照当成现状。
 */
export const AiDebugEvalSnapshotSchema = z.object({
  /** 评测日期（`YYYY-MM-DD`，取自结果文件名） */
  date: z.string(),
  /** 意图口径：规则版 / 模型版 */
  intentMode: z.enum(["rules", "llm"]),
  /** 样本量（评测集条数） */
  sampleSize: z.number().int().min(0),
  /** 结果文件名（便于追溯到 `evals/results/` 下的原件） */
  file: z.string(),
  strategies: z.array(AiDebugEvalStrategySchema),
});
export type AiDebugEvalSnapshot = z.infer<typeof AiDebugEvalSnapshotSchema>;
