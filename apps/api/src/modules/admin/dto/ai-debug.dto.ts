import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import type {
  AiDebugChannel,
  AiDebugChannelName,
  AiDebugContribution,
  AiDebugDegradeReason,
  AiDebugEvalSnapshot,
  AiDebugEvalStrategy,
  AiDebugExcluded,
  AiDebugFusedItem,
  AiDebugHit,
  AiDebugIntent,
  AiDebugMatchLog,
  AiDebugMatchLogPage,
  AiDebugAiStatus,
  AiDebugRunRequest,
  AiDebugRunResponse,
} from "@citybuddy/shared";

/**
 * B 端「AI 意图检索调试台」的 DTO（`0010a`）。
 *
 * ⚠️ **这里只 import type** —— `apps/api` 运行时不能 `import` shared 的**值**
 * （shared 只发 `.ts` 源码，api 是 CommonJS；见
 * `apps/api/src/common/constants/activity-capacity.ts` 的论证）。
 * 契约形状由文件末尾的**编译期断言**绑定：shared 改了而这里没跟上 → 直接编译不过。
 *
 * ⚠️ **响应 DTO 只是给 Swagger 看的声明**；运行时返回的对象由
 * `DiscoveryService.debugRun()` 直接按 `AiDebugRunResponse` 构造（编译期检查），
 * 两者的一致性由 `test/dto-drift.spec.ts` 断言字段集合。
 */

// ---------------------------------------------------------------- 请求

/** 调试台试跑请求 —— 校验口径与 C 端 `DiscoverDto` 一致。 */
export class AiDebugRunRequestDto {
  @ApiProperty({
    description: "自然语言描述，如「周末滨江羽毛球，50元以内，新手友好」",
    maxLength: 200,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  query!: string;

  @ApiPropertyOptional({
    description: "返回条数上限；缺省 10",
    minimum: 1,
    maximum: 50,
    default: 10,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

// ---------------------------------------------------------------- 响应

/** 识别出的意图。未识别到的维度是 `null` —— 前端据此不渲染该维度。 */
export class AiDebugIntentDto {
  @ApiProperty({
    description: "类别（库里的枚举大写，如 SPORTS）",
    type: [String],
  })
  categories!: string[];

  @ApiProperty({
    description: "类别之间的关系：all = 每个都要满足，any = 任一满足",
    enum: ["all", "any"],
  })
  categoryMode!: "all" | "any";

  @ApiProperty({
    description:
      "城市编码（GB/T 2260）；试跑不带用户上下文，一律是产品默认城市",
  })
  cityCode!: string;

  @ApiProperty({ description: "区域中文名；未识别到为 null", nullable: true })
  district!: string | null;

  @ApiProperty({
    description: "区域编码（GB/T 2260）；未识别到为 null",
    nullable: true,
  })
  districtCode!: string | null;

  @ApiProperty({
    description: "预算硬上限（分）；未识别到为 null",
    nullable: true,
  })
  budgetCents!: number | null;

  @ApiProperty({
    description: "一天中的最早开始小时（0–23）；未识别到为 null",
    nullable: true,
  })
  earliestHour!: number | null;

  @ApiProperty({
    description: "一天中的最晚开始小时（0–23）；未识别到为 null",
    nullable: true,
  })
  latestHour!: number | null;

  @ApiProperty({
    description: "意图来自模型（llm）还是规则降级（rules）",
    enum: ["llm", "rules"],
  })
  source!: "llm" | "rules";
}

/** 某一路通道里的一条命中。 */
export class AiDebugHitDto {
  @ApiProperty({ description: "活动标识" })
  activityId!: string;

  @ApiProperty({ description: "活动标题" })
  title!: string;

  @ApiProperty({ description: "该通道内的排名（1 起）", minimum: 1 })
  rank!: number;

  @ApiProperty({
    description: "该通道内的原始分数（稀疏是 BM25 分，稠密是余弦相似度）",
  })
  score!: number;
}

/** 一路召回通道。`available=false` 时 `hits` 恒为空、`unavailableReason` 说明原因。 */
export class AiDebugChannelDto {
  @ApiProperty({
    description: "通道名：sparse 稀疏 BM25 / dense 稠密向量",
    enum: ["sparse", "dense"],
  })
  channel!: AiDebugChannelName;

  @ApiProperty({
    description: "本次是否可用；不可用时显示「缺席」而不是空列表",
  })
  available!: boolean;

  @ApiProperty({ description: "缺席原因；可用时为 null", nullable: true })
  unavailableReason!: string | null;

  @ApiProperty({
    description: "该通道的命中列表（按通道内排名）",
    type: [AiDebugHitDto],
  })
  hits!: AiDebugHit[];
}

/** 被排除的候选及原因（基础可见性 + 意图约束，两类都算）。 */
export class AiDebugExcludedDto {
  @ApiProperty({ description: "活动标识" })
  activityId!: string;

  @ApiProperty({ description: "活动标题" })
  title!: string;

  @ApiProperty({
    description:
      "排除原因（至少一条），如「超出预算（人均 128 元 > 50 元）」「已满员」",
    type: [String],
  })
  reasons!: string[];
}

/** 兜底层保留的活动：通过结构过滤但没被任何通道命中。 */
export class AiDebugFallbackDto {
  @ApiProperty({ description: "活动标识" })
  activityId!: string;

  @ApiProperty({ description: "活动标题" })
  title!: string;
}

/** 融合分的一路贡献：`term = 1 / (k + rank)`。 */
export class AiDebugContributionDto {
  @ApiProperty({ description: "通道名", enum: ["sparse", "dense"] })
  channel!: AiDebugChannelName;

  @ApiProperty({ description: "该通道内的排名", minimum: 1 })
  rank!: number;

  @ApiProperty({ description: "这一路对融合分的贡献 1 / (k + rank)" })
  term!: number;
}

/** 各路通道内的排名；未命中为 null。 */
export class AiDebugChannelRanksDto {
  @ApiProperty({ description: "稀疏通道内排名；未命中为 null", nullable: true })
  sparse!: number | null;

  @ApiProperty({ description: "稠密通道内排名；未命中为 null", nullable: true })
  dense!: number | null;
}

/** 同分 tie-break 标记：先后由热度 → 团长信用分决定。 */
export class AiDebugTieBreakDto {
  @ApiProperty({
    description: "是否与列表内另一条结果同分（页面只在 true 时标「同分」）",
  })
  applied!: boolean;

  @ApiProperty({ description: "报名人数（热度）", minimum: 0 })
  enrolledCount!: number;

  @ApiProperty({ description: "团长有效信用分" })
  hostCreditScore!: number;
}

/** 最终排序里的一条结果。 */
export class AiDebugFusedItemDto {
  @ApiProperty({ description: "活动标识" })
  activityId!: string;

  @ApiProperty({ description: "活动标题" })
  title!: string;

  @ApiProperty({ description: "库里的类别枚举（大写）" })
  category!: string;

  @ApiProperty({ description: "区域中文名；活动没填为 null", nullable: true })
  district!: string | null;

  @ApiProperty({
    description: "人均费用（分）；免费或未填为 null",
    nullable: true,
  })
  feeCents!: number | null;

  @ApiProperty({ description: "开始时刻（ISO 8601）" })
  scheduledAt!: string;

  @ApiProperty({ description: "招募人数", minimum: 0 })
  capacity!: number;

  @ApiProperty({ description: "已报名人数", minimum: 0 })
  enrolledCount!: number;

  @ApiProperty({ description: "是否官方活动" })
  isOfficial!: boolean;

  @ApiProperty({
    description: "团长有效信用分（人工纠偏在有效期内时是调整值）",
  })
  hostCreditScore!: number;

  @ApiProperty({
    description: "各路通道内的排名；未命中为 null",
    type: AiDebugChannelRanksDto,
  })
  channelRanks!: AiDebugChannelRanksDto;

  @ApiProperty({
    description: "RRF 融合得分；兜底层的结果没有通道命中，得分为 0",
    minimum: 0,
  })
  rrfScore!: number;

  @ApiProperty({
    description: "融合分的构成；各项相加等于 rrfScore",
    type: [AiDebugContributionDto],
  })
  contributions!: AiDebugContributionDto[];

  @ApiProperty({ description: "同分 tie-break 标记", type: AiDebugTieBreakDto })
  tieBreak!: AiDebugTieBreakDto;

  @ApiProperty({
    description: "匹配度 0–100（融合分归一化）",
    minimum: 0,
    maximum: 100,
  })
  matchScore!: number;

  @ApiProperty({ description: "匹配理由（每条结果都有，缺了就用规则文案补）" })
  reason!: string;

  @ApiProperty({
    description:
      "理由来源：llm = AI 服务返回且该批未降级；rules = 平台侧规则文案；unknown = AI 服务返回但该批已降级、逐条来源不可分",
    enum: ["llm", "rules", "unknown"],
  })
  reasonSource!: "llm" | "rules" | "unknown";

  @ApiProperty({ description: "通过结构过滤但没被任何通道命中、靠兜底层保留" })
  fromFallback!: boolean;
}

/** 召回区块：两路打分通道 + 结构过滤对候选集的约束结果。 */
export class AiDebugRecallDto {
  @ApiProperty({
    description: "参与打分的两路通道（结构过滤不在其中）",
    type: [AiDebugChannelDto],
  })
  channels!: AiDebugChannelDto[];

  @ApiProperty({ description: "结构过滤后的候选数量", minimum: 0 })
  candidateCount!: number;

  @ApiProperty({
    description: "被排除的候选及原因",
    type: [AiDebugExcludedDto],
  })
  excluded!: AiDebugExcludedDto[];

  @ApiProperty({ description: "兜底层保留的活动", type: [AiDebugFallbackDto] })
  fallback!: AiDebugFallbackDto[];
}

/** 本次试跑**实际使用**的配置（只读展示，不可调）。 */
export class AiDebugConfigDto {
  @ApiProperty({ description: "RRF 融合常数 k" })
  rrfK!: number;

  @ApiProperty({
    description: "向量模型名；拿不到查询向量时为 null",
    nullable: true,
  })
  embeddingModel!: string | null;
}

/** 调试台试跑响应。 */
export class AiDebugRunResponseDto {
  @ApiProperty({ description: "本次试跑的查询词" })
  query!: string;

  @ApiProperty({ description: "识别出的意图", type: AiDebugIntentDto })
  intent!: AiDebugIntentDto;

  @ApiProperty({ description: "召回明细", type: AiDebugRecallDto })
  recall!: AiDebugRecallDto;

  @ApiProperty({
    description: "最终排序（空数组 = 没有满足条件的活动）",
    type: [AiDebugFusedItemDto],
  })
  fused!: AiDebugFusedItemDto[];

  @ApiProperty({ description: "整体是否降级（任一环节降级即 true）" })
  degraded!: boolean;

  @ApiProperty({
    description:
      "降级原因：intent 意图降级 / embedding 稠密通道缺席 / reason 理由降级",
    enum: ["intent", "embedding", "reason"],
    isArray: true,
  })
  degradeReasons!: AiDebugDegradeReason[];

  @ApiProperty({ description: "是否触发冷启动排序" })
  coldStart!: boolean;

  @ApiProperty({ description: "本次试跑耗时（毫秒）", minimum: 0 })
  latencyMs!: number;

  @ApiProperty({
    description: "本次试跑实际使用的配置",
    type: AiDebugConfigDto,
  })
  config!: AiDebugConfigDto;
}

/** 评测快照里的一路策略指标。 */
export class AiDebugEvalStrategyDto {
  @ApiProperty({ description: "策略名（如 sparse / dense / hybrid-all）" })
  strategy!: string;

  @ApiProperty({ description: "Recall@10 均值" })
  avgRecall!: number;

  @ApiProperty({ description: "MRR 均值" })
  avgMrr!: number;

  @ApiProperty({ description: "NDCG@10 均值" })
  avgNdcg!: number;

  @ApiProperty({
    description: "无解 query 被返回了结果的条数（越低越好）",
    minimum: 0,
  })
  noMatchFalsePositive!: number;

  @ApiProperty({ description: "总误召回条数", minimum: 0 })
  totalFalsePositives!: number;
}

/** 检索评测快照。读不到任何快照时接口返回 `null`。 */
export class AiDebugEvalSnapshotDto {
  @ApiProperty({ description: "评测日期（YYYY-MM-DD，取自结果文件名）" })
  date!: string;

  @ApiProperty({
    description: "意图口径：rules 规则版 / llm 模型版",
    enum: ["rules", "llm"],
  })
  intentMode!: "rules" | "llm";

  @ApiProperty({ description: "样本量（评测集条数）", minimum: 0 })
  sampleSize!: number;

  @ApiProperty({
    description: "结果文件名（便于追溯到 evals/results/ 下的原件）",
  })
  file!: string;

  @ApiProperty({ description: "各策略指标", type: [AiDebugEvalStrategyDto] })
  strategies!: AiDebugEvalStrategyDto[];
}

/** 匹配记录的一行（历史抽屉与最近记录用）。 */
export class AiDebugMatchLogDto {
  @ApiProperty({ description: "匹配记录标识" })
  id!: string;

  @ApiProperty({ description: "用户的自然语言查询词" })
  query!: string;

  @ApiProperty({ description: "那次匹配是否走了降级路径" })
  degraded!: boolean;

  @ApiProperty({ description: "那次匹配的耗时（毫秒）", minimum: 0 })
  latencyMs!: number;

  @ApiProperty({ description: "记录时间（ISO 8601）" })
  createdAt!: string;
}

/** 匹配记录的分页响应。 */
export class AiDebugMatchLogPageDto {
  @ApiProperty({ description: "当前页的记录", type: [AiDebugMatchLogDto] })
  items!: AiDebugMatchLogDto[];

  @ApiProperty({
    description: "**过滤后**的总条数（不是全表条数）—— 前端据此算总页数",
    minimum: 0,
  })
  total!: number;
}

/** AI 微服务连通状态 —— 调试台顶部警告条的唯一依据。 */
export class AiDebugAiStatusDto {
  @ApiProperty({
    description:
      "AI 微服务是否连通（真实探测 `/health` 的结果）；false 时界面显示「当前为纯结构化检索」",
  })
  available!: boolean;
}

// ---------------------------------------------------------------- 编译期绑定

/**
 * shared 契约与本文件 DTO 的**键集合**必须一致 —— 编译期断言，运行时零依赖。
 *
 * 任一侧多了或少了键，`AssertSameKeys` 就不是 `true`，下面这些常量赋值直接编译不过。
 */
type AssertSameKeys<A, B> = [
  Exclude<keyof A, keyof B>,
  Exclude<keyof B, keyof A>,
] extends [never, never]
  ? true
  : {
      missingInDto: Exclude<keyof A, keyof B>;
      extraInDto: Exclude<keyof B, keyof A>;
    };

const _runRequestInSync: AssertSameKeys<
  AiDebugRunRequest,
  AiDebugRunRequestDto
> = true;
const _runResponseInSync: AssertSameKeys<
  AiDebugRunResponse,
  AiDebugRunResponseDto
> = true;
const _intentInSync: AssertSameKeys<AiDebugIntent, AiDebugIntentDto> = true;
const _channelInSync: AssertSameKeys<AiDebugChannel, AiDebugChannelDto> = true;
const _hitInSync: AssertSameKeys<AiDebugHit, AiDebugHitDto> = true;
const _excludedInSync: AssertSameKeys<AiDebugExcluded, AiDebugExcludedDto> =
  true;
const _fusedItemInSync: AssertSameKeys<AiDebugFusedItem, AiDebugFusedItemDto> =
  true;
const _contributionInSync: AssertSameKeys<
  AiDebugContribution,
  AiDebugContributionDto
> = true;
const _evalSnapshotInSync: AssertSameKeys<
  AiDebugEvalSnapshot,
  AiDebugEvalSnapshotDto
> = true;
const _evalStrategyInSync: AssertSameKeys<
  AiDebugEvalStrategy,
  AiDebugEvalStrategyDto
> = true;
const _recallInSync: AssertSameKeys<
  AiDebugRunResponse["recall"],
  AiDebugRecallDto
> = true;
const _configInSync: AssertSameKeys<
  AiDebugRunResponse["config"],
  AiDebugConfigDto
> = true;
const _channelRanksInSync: AssertSameKeys<
  AiDebugFusedItem["channelRanks"],
  AiDebugChannelRanksDto
> = true;
const _tieBreakInSync: AssertSameKeys<
  AiDebugFusedItem["tieBreak"],
  AiDebugTieBreakDto
> = true;
const _matchLogInSync: AssertSameKeys<AiDebugMatchLog, AiDebugMatchLogDto> =
  true;
const _matchLogPageInSync: AssertSameKeys<
  AiDebugMatchLogPage,
  AiDebugMatchLogPageDto
> = true;
const _aiStatusInSync: AssertSameKeys<AiDebugAiStatus, AiDebugAiStatusDto> =
  true;

/** 这些常量只为触发上面的编译期断言；不导出、不被引用。 */
void [
  _runRequestInSync,
  _runResponseInSync,
  _intentInSync,
  _channelInSync,
  _hitInSync,
  _excludedInSync,
  _fusedItemInSync,
  _contributionInSync,
  _evalSnapshotInSync,
  _evalStrategyInSync,
  _recallInSync,
  _configInSync,
  _channelRanksInSync,
  _tieBreakInSync,
  _matchLogInSync,
  _matchLogPageInSync,
  _aiStatusInSync,
];
