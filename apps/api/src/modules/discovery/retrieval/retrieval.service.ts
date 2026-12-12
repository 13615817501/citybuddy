import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { DEFAULT_CITY_CODE } from "../../../common/geo/districts";
import { PrismaService } from "../../../prisma/prisma.service";
import { BM25Index } from "./bm25";
import type { Intent } from "./intent";
import { isVagueQuery } from "./vagueness";

/**
 * 召回通道标识。
 *   sparse     —— 稀疏检索（BM25 字面匹配）      召回通道
 *   dense      —— 稠密检索（向量语义相似度）      召回通道
 *   structured —— 结构化过滤（SQL 精确匹配）      **候选集约束，不参与打分**
 *   hybrid     —— 结构过滤约束候选集 → sparse + dense 在候选集内做 RRF 融合
 *
 * 为什么 structured 不是第三路打分通道：
 *   结构过滤是「硬约束」，不是「相关性信号」。它回答的是「这条满不满足约束」，
 *   不是「这条有多相关」。把它的命中顺序当成相关性排名塞进 RRF 是错的 ——
 *   实测结构通道的 MRR 只有 0.453（命中顺序=插入顺序），给几乎所有候选加了
 *   一个近似常数偏置，反而拉低了融合质量。
 *
 * 为什么过滤在**召回之前**而不是之后：
 *   工业界的 hybrid search（Vespa / Elasticsearch / Lucene）都是
 *   **filter-then-rank**：先用结构化约束把候选集缩小，再在这个候选集内做相关性排序。
 *
 *   反过来做（rank-then-filter）会丢掉「只有结构通道能找到」的候选 ——
 *   实测 hybrid（rank-then-filter）Recall@10 只有 0.608，
 *   而纯结构有 0.920：融合把结构通道独有的好结果冲掉了。
 *   过滤不改变打分，只决定「在哪些候选里排序」。
 */
export type RetrievalChannel = "sparse" | "dense" | "structured" | "hybrid";

export interface ChannelHit {
  id: string;
  /** 该通道内的排名（1 起） */
  rank: number;
  /** 该通道内的原始分数 */
  score: number;
}

export interface ActivityRow {
  id: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
  city: string;
  district: string | null;
  /** 行政区划代码（GB/T 2260）—— 结构过滤用 */
  cityCode: string | null;
  /** 行政区划代码（GB/T 2260）—— 结构过滤用 */
  districtCode: string | null;
  feeCents: number | null;
  capacity: number;
  enrolledCount: number;
  scheduledAt: Date;
  status: string;
  isOfficial: boolean;
  hostCreditScore: number;
}

export interface RetrievalResult {
  /** 各通道的原始命中与排名 */
  channels: Record<string, ChannelHit[]>;
  /** 融合（RRF）后的排序 */
  fused: Array<{ id: string; rrfScore: number }>;
  /** 命中的活动（按 fused 顺序） */
  activities: ActivityRow[];
  /** 因结构过滤被排除的候选（仅用于日志与调试） */
  filteredOut: ActivityRow[];

  // ---- 以下三项**只在 `options.explain === true` 时出现**（0010a 调试台用）。
  // 缺省不出现 —— C 端与评测脚本拿到的返回形状逐字节不变。

  /** 全部被排除的活动及原因（基础可见性 + 意图约束，两类都算） */
  excluded?: Array<{ activity: ActivityRow; reasons: string[] }>;
  /** 通过结构过滤但没被任何通道命中、靠兜底层保留的活动 */
  fallback?: ActivityRow[];
  /** 本次实际使用的 RRF 常数 k */
  rrfK?: number;
  /** 结构过滤后的候选数量（= 语料总数 − `excluded` 数） */
  candidateCount?: number;
}

const TOP_K_PER_CHANNEL = 50;

/**
 * RRF 融合常数 k。
 *
 * 原先它是 `rrfFuse` 的默认参数（`k = 60`），取值不变 —— 提成模块级常量是为了
 * 让调试台能**如实展示实际配置**，而不是在界面上写死一个数字。
 */
export const RRF_K = 60;

/**
 * 每个类别在 tags 里可能出现的关键词。
 *
 * 只收录种子数据里真实出现过的、以及运营里高概率用的词。
 * 目的是让「静安剧本杀（BOARDGAME，tags 含『桌游』）」这类活动
 * 也能满足「想玩桌游」的类别约束。
 */
const CATEGORY_TAG_KEYWORDS: Record<string, string[]> = {
  SPORTS: ["羽毛球", "篮球", "飞盘", "骑行", "跑步", "夜跑", "拼球", "运动"],
  FOOD: ["探店", "火锅", "烧烤", "咖啡", "吃饭", "聚餐", "小酒馆"],
  OUTDOOR: ["徒步", "露营", "citywalk", "拍照", "散步", "老建筑", "骑行"],
  CULTURE: ["看展", "艺术", "展览", "美术馆"],
  BOARDGAME: ["剧本杀", "桌游", "轻策"],
  STUDY: ["自习", "考研", "学习"],
};

@Injectable()
export class RetrievalService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 结构过滤 → 召回 → RRF 融合。
   *
   * @param query    用户原始输入（sparse 通道用）
   * @param intent   结构化意图（决定候选集约束）
   */
  async retrieve(
    query: string,
    intent: Intent,
    options: {
      channels?: RetrievalChannel[];
      queryVector?: number[] | null;
      topK?: number;
      /**
       * 是否用结构约束缩小候选集。默认 true。
       *
       * 生产链路永远为 true —— 结构约束是产品承诺（「50元以内」必须真的过滤）。
       * 评测器的「纯稀疏」「纯稠密」对照组设为 false，
       * 它们要测的是「不受结构约束时，这路召回本身有多强」。
       */
      applyFilter?: boolean;
      /**
       * 只返回结构过滤的结果，不做融合排序 —— 评测器的「纯结构」对照组。
       *
       * 排序按开始时间升序，与产品降级路径（「按时间与距离排序」）一致。
       * 早期版本按插入顺序排，MRR 只有 0.453 —— 那不是「结构通道弱」，
       * 而是「结构通道根本没有排序信号，命中顺序纯属偶然」。
       */
      structuredOnly?: boolean;
      /**
       * 额外返回可解释信息（`excluded` / `fallback` / `rrfK`）—— 0010a 调试台用。
       *
       * 默认关闭：生产链路与评测脚本不传，**返回形状与开关存在之前完全一致**。
       */
      explain?: boolean;
    } = {},
  ): Promise<RetrievalResult> {
    const channels = options.channels ?? ["sparse"];
    const topK = options.topK ?? TOP_K_PER_CHANNEL;
    const applyFilter = options.applyFilter ?? true;
    const explain = options.explain ?? false;

    const corpus = await this.loadCorpus();

    // ---- 第一步：结构过滤，缩小候选集
    const visible = corpus.filter((a) => this.isVisible(a));
    const constrained = applyFilter
      ? visible.filter((a) => this.satisfiesIntent(a, intent))
      : visible;
    const constrainedIds = new Set(constrained.map((a) => a.id));

    /**
     * 可解释信息（只在 `explain` 时计算，旁路不动主干判定）。
     * `applyIntent` 与 `applyFilter` 同义：评测的「纯稀疏 / 纯稠密」对照组
     * 不施加意图约束，被排除的只可能是基础可见性不满足的那些。
     */
    const explainExcluded = explain
      ? corpus
          .map((activity) => ({
            activity,
            reasons: this.exclusionReasons(activity, intent, {
              applyIntent: applyFilter,
            }),
          }))
          .filter((item) => item.reasons.length > 0)
      : undefined;

    // ---- 纯结构对照组：只走过滤，按通道内部排序
    if (options.structuredOnly) {
      const matched = this.sortStructured(constrained).slice(0, topK);
      return {
        channels: {
          structured: matched.map((a, i) => ({
            id: a.id,
            rank: i + 1,
            score: 1,
          })),
        },
        fused: matched.map((a) => ({ id: a.id, rrfScore: 1 })),
        activities: matched,
        filteredOut: visible.filter((a) => !constrainedIds.has(a.id)),
        ...(explain
          ? {
              excluded: explainExcluded,
              fallback: [],
              rrfK: RRF_K,
              candidateCount: constrained.length,
            }
          : {}),
      };
    }

    // ---- 第二步：在候选集内做各路召回
    const hits: Record<string, ChannelHit[]> = {};

    if (channels.includes("sparse")) {
      hits.sparse = this.sparseChannel(constrained, query, topK);
    }
    if (channels.includes("dense")) {
      hits.dense = await this.denseChannel(
        options.queryVector ?? null,
        constrainedIds,
        topK,
      );
    }

    // ---- 第三步：RRF 融合
    //
    // **无解闸门（design.md 4.7 的最小版本）**：
    // 结构过滤**没有区分度**时（意图为空、或只有城市这类不过滤任何东西的维度），
    // dense 命中**不能**算合法结果 ——
    // 语义相似度对「无解」不敏感：「想找人教我游泳」和所有运动类活动都语义相近，
    // 但库里没有能教游泳的活动。放任它，无解 query 就变成满屏结果。
    //
    // 有区分度时（识别出类别/区域/预算/时段）dense 是纯增益：
    // 它能捞到 BM25 匹配不上但语义对的活动（「能一起流汗」→ 运动）。
    //
    // 注意：**纯 dense 对照组不受这个闸门约束**（`applyFilter: false`）——
    // 对照组要测的是「这一路本身有多强」，不是产品策略下的表现。
    const denseCountsAsHit =
      !applyFilter || this.isFilterDiscriminating(intent);

    const scoringChannels = [
      hits.sparse,
      denseCountsAsHit ? hits.dense : undefined,
    ].filter((h): h is ChannelHit[] => Boolean(h));
    const byId = new Map(constrained.map((a) => [a.id, a]));
    const fused = this.rrfFuse(scoringChannels, topK, byId);

    // ---- 第四步：兜底层（Vespa 式 filter-then-rank）
    //
    // 通过结构过滤、但没有任何召回通道给它分数的活动，仍然是**合法候选**：
    // 用户说「想找羽毛球局」，库里所有羽毛球局都相关，只是 BM25 没匹配到「羽毛球」这三个字。
    // 把它们直接丢掉会误伤召回。
    //
    // 但兜底层**只在结构过滤确实有区分度时启用**：
    //   · 有区分度（识别出类别/区域/预算）→ 过滤结果可信，兜底层保留
    //   · 无区分度（意图为空）→ 过滤是恒等变换，兜底层 = 全库，会把无解 query 也变成满屏结果
    //
    // 无区分度时要求「至少被一路召回命中」，这正是无解判定需要的严格性。
    //
    // **例外：宽泛 query**（「想找人玩」这种什么都没说的）。
    // 规格「描述过于宽泛」要求它**仍返回若干候选活动**，
    // 而它恰恰属于「过滤无区分度」—— 不开例外的话它会返回空列表，
    // 用户看到的是「暂时没有满足条件的活动」，但他根本没说要什么。
    //
    // 这里用 `isVagueQuery` 而不是「有没有命中类别」来区分：
    // 「想找人教我游泳」也解析不出类别，但它是**具体**请求（库里没有游泳），
    // 必须返回空列表 + 引导 —— 评测集的无解用例 q10/q22 就靠这条守住。
    const keepFallback =
      applyFilter &&
      (this.isFilterDiscriminating(intent) || isVagueQuery(query));

    const scored = new Set(fused.map((f) => f.id));
    const activities = fused
      .map((f) => byId.get(f.id))
      .filter((a): a is ActivityRow => Boolean(a));

    const fallbackRows: ActivityRow[] = [];
    if (keepFallback) {
      // 兜底层：未命中任何通道但通过了结构过滤的活动，按结构通道的排序追加在后面
      const fallback = this.sortStructured(
        constrained.filter((a) => !scored.has(a.id)),
      );
      fallbackRows.push(...fallback);
      activities.push(...fallback);
    }

    return {
      channels: hits,
      fused,
      activities,
      filteredOut: visible.filter((a) => !constrainedIds.has(a.id)),
      ...(explain
        ? {
            excluded: explainExcluded,
            fallback: fallbackRows,
            rrfK: RRF_K,
            candidateCount: constrained.length,
          }
        : {}),
    };
  }

  // -------------------------------------------------------------- 排除原因（旁路）

  /**
   * 一条活动被排除的**原因列表**（空数组 = 未被排除）。
   *
   * ⚠️ **这是 `isVisible()` / `satisfiesIntent()` 的旁路，不是它们的重构**
   * （用户 2026-12-09 裁决）：主干判定保持布尔返回、一行未改，
   * 这里把同一套判定**再实现一遍**成「返回原因」的形式，只给调试台用。
   *
   * 代价是同一套判定存在两份、可能漂移 —— 由一致性单测守住：
   * `exclusionReasons(...).length === 0` 必须恒等于
   * `isVisible(a) && satisfiesIntent(a, intent)`（见 `test/retrieval.service.spec.ts`）。
   *
   * @param applyIntent 是否施加意图约束。评测的「纯稀疏 / 纯稠密」对照组
   *                    不施加（与 `retrieve` 的 `applyFilter: false` 同义）。
   */
  exclusionReasons(
    activity: ActivityRow,
    intent: Intent,
    options: { applyIntent?: boolean } = {},
  ): string[] {
    const applyIntent = options.applyIntent ?? true;
    const reasons: string[] = [];

    // ---- 基础可见性（与 `isVisible` 一一对应）
    if (activity.status !== "OPEN") {
      reasons.push(
        activity.status === "FULL"
          ? "已满员"
          : `不可报名（状态 ${activity.status}）`,
      );
    }
    if (activity.scheduledAt < new Date()) {
      reasons.push("时间已过");
    }

    if (!applyIntent) return reasons;

    // ---- 意图约束（与 `satisfiesIntent` 一一对应）
    if (intent.categories.length > 0) {
      const satisfied = intent.categories.filter((c) =>
        this.matchesCategory(activity, c),
      );
      const ok =
        intent.categoryMode === "any"
          ? satisfied.length > 0
          : satisfied.length === intent.categories.length;
      if (!ok) {
        const mode = intent.categoryMode === "any" ? "任一" : "全部";
        reasons.push(
          `类别不符（需要${mode}满足：${intent.categories.join("、")}）`,
        );
      }
    }

    const cityCode = intent.cityCode ?? DEFAULT_CITY_CODE;
    if (activity.cityCode !== cityCode) {
      reasons.push(`城市不符（需要 ${cityCode}）`);
    }
    if (intent.districtCode && activity.districtCode !== intent.districtCode) {
      reasons.push(
        `区域不符（需要 ${intent.district ?? intent.districtCode}）`,
      );
    }
    if (
      intent.budgetCents !== undefined &&
      (activity.feeCents ?? 0) > intent.budgetCents
    ) {
      reasons.push(
        `超出预算（人均 ${(activity.feeCents ?? 0) / 100} 元 > ${intent.budgetCents / 100} 元）`,
      );
    }
    if (
      intent.earliestHour !== undefined &&
      activity.scheduledAt.getHours() < intent.earliestHour
    ) {
      reasons.push(`开始时间早于 ${intent.earliestHour} 点`);
    }
    if (
      intent.latestHour !== undefined &&
      activity.scheduledAt.getHours() > intent.latestHour
    ) {
      reasons.push(`开始时间晚于 ${intent.latestHour} 点`);
    }
    if (intent.dateFrom) {
      if (activity.scheduledAt < new Date(`${intent.dateFrom}T00:00:00`)) {
        reasons.push(`早于 ${intent.dateFrom}`);
      }
    }
    if (intent.dateTo) {
      if (activity.scheduledAt > new Date(`${intent.dateTo}T23:59:59`)) {
        reasons.push(`晚于 ${intent.dateTo}`);
      }
    }

    return reasons;
  }

  /**
   * 结构过滤是否有区分度。
   *
   * 识别出类别、区域或预算中任意一项，过滤就排除了相当一部分活动，
   * 结果可信；否则过滤只筛掉了「已结束/已满员/过去的」，几乎等于恒等变换。
   */
  private isFilterDiscriminating(intent: Intent): boolean {
    return (
      intent.categories.length > 0 ||
      Boolean(intent.districtCode) ||
      intent.budgetCents !== undefined ||
      intent.earliestHour !== undefined ||
      intent.latestHour !== undefined
    );
    // 注意：**不把 cityCode 算进来**。
    // 城市是必选维度，但它在本期只有一座 —— 几乎不过滤任何东西。
    // 把它算进来会让「过滤有区分度」永远成立，
    // 于是无解 query 也走兜底层 → 满屏结果。
    // 扩到多城时，再把 cityCode 加回这个判断。
  }

  // -------------------------------------------------------------- 结构过滤

  /** 基础可见性：状态可报名 + 时间在未来。这两个是恒定条件，不是「意图」。 */
  /**
   * 基础可见性：状态可报名 + 时间在未来。这两个是恒定条件，不是「意图」。
   *
   * **满员（FULL）的活动不进推荐**：约不上的局推出来没有意义 ——
   * 用户点进去看到「已满员」，体验上等于「系统没找到」。
   * 满员活动仍会出现在**广场列表**里（那是另一个产品决定，见
   * `activity.repository.findMany`），只是不进「AI 找局」的推荐结果。
   */
  private isVisible(activity: ActivityRow): boolean {
    if (activity.status !== "OPEN") return false;
    return activity.scheduledAt >= new Date();
  }

  /**
   * 活动是否满足结构化意图。
   *
   * 语义是 AND：所有识别到的约束都要满足。
   * 意图为空（用户只说「想找人玩」）时不做任何取舍 —— 这是正确的：
   * 「没有约束」不等于「排除一切」。
   */
  private satisfiesIntent(activity: ActivityRow, intent: Intent): boolean {
    // 类别约束。语义由 categoryMode 决定：
    //   all —— 每个类别都要满足（AND）
    //   any —— 任一类别满足即可（OR）
    //
    // 「满足某个类别」的判定：活动的 category 字段命中，**或** tags 里出现该类别的关键词。
    // 后者很重要：「静安剧本杀」的 category 是 BOARDGAME，但 tags 有「桌游」，
    // 对一个「想找人一起吃饭**并且**能玩桌游」的查询，它满足 BOARDGAME 那一半。
    if (intent.categories.length > 0) {
      const satisfied = intent.categories.filter((c) =>
        this.matchesCategory(activity, c),
      );
      const ok =
        intent.categoryMode === "any"
          ? satisfied.length > 0
          : satisfied.length === intent.categories.length;
      if (!ok) return false;
    }

    // 行政区划：城市**必选**，区域可选。
    //
    // 比的是**编码**而不是中文名 —— 自由文本会因写法不同而漏配
    // （「浦东」vs「浦东新区」），编码不会。
    //
    // 意图里没带城市时兜底到默认城市，而不是「不过滤」——
    // 否则「城市为空」会变成一个绕过全部同城约束的洞。
    const cityCode = intent.cityCode ?? DEFAULT_CITY_CODE;
    if (activity.cityCode !== cityCode) {
      return false;
    }
    if (intent.districtCode && activity.districtCode !== intent.districtCode) {
      return false;
    }
    if (
      intent.budgetCents !== undefined &&
      (activity.feeCents ?? 0) > intent.budgetCents
    ) {
      return false;
    }
    // 时段约束：按**一天中的小时**比较，与具体日期无关。
    // 「周末白天」= 活动在 18 点前开始，而不是「今天 18 点前」。
    if (intent.earliestHour !== undefined) {
      if (activity.scheduledAt.getHours() < intent.earliestHour) return false;
    }
    if (intent.latestHour !== undefined) {
      if (activity.scheduledAt.getHours() > intent.latestHour) return false;
    }
    // 绝对日期区间：只有用户明确说了具体日期才会有
    if (intent.dateFrom) {
      if (activity.scheduledAt < new Date(`${intent.dateFrom}T00:00:00`)) {
        return false;
      }
    }
    if (intent.dateTo) {
      if (activity.scheduledAt > new Date(`${intent.dateTo}T23:59:59`)) {
        return false;
      }
    }
    return true;
  }

  // -------------------------------------------------------------- 类别判定

  /**
   * 活动的 category 字段或 tags 是否命中目标类别。
   *
   * tags 是自由文本，实际运营里会出现「静安剧本杀（category=BOARDGAME，
   * tags 含『桌游』）」这种跨类目的活动，只看 category 字段会漏判。
   */
  private matchesCategory(activity: ActivityRow, category: string): boolean {
    if (activity.category === category) return true;
    return (
      CATEGORY_TAG_KEYWORDS[category]?.some((kw) =>
        activity.tags.some((tag) => tag.includes(kw)),
      ) ?? false
    );
  }

  // -------------------------------------------------------------- 稀疏通道

  /** BM25 稀疏检索：标题（权重×2）+ 描述 + 标签 */
  private sparseChannel(
    corpus: ActivityRow[],
    query: string,
    topK: number,
  ): ChannelHit[] {
    const index = new BM25Index();
    index.build(
      corpus.map((a) => ({
        id: a.id,
        // 标题出现两次 -> 相当于给标题更高权重（BM25 的常见做法）
        text: `${a.title} ${a.title} ${a.description} ${a.tags.join(" ")} ${a.category} ${a.district ?? ""}`,
      })),
    );

    return index.search(query, topK).map((hit, i) => ({
      id: hit.id,
      rank: i + 1,
      score: hit.score,
    }));
  }

  // -------------------------------------------------------------- 稠密通道

  /**
   * pgvector 余弦相似度检索。
   *
   * @param allowedIds 结构过滤后的候选集；为空表示不加这个约束
   *                   （只在评测的「纯稠密」对照组下才会为空）
   */
  private async denseChannel(
    queryVector: number[] | null,
    allowedIds: Set<string>,
    topK: number,
  ): Promise<ChannelHit[]> {
    if (!queryVector || queryVector.length === 0) return [];

    const vector = `[${queryVector.join(",")}]`;
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; distance: number }>
    >(
      Prisma.sql`
        SELECT id, (embedding <=> ${vector}::vector) AS distance
        FROM activities
        WHERE embedding IS NOT NULL
        ORDER BY embedding <=> ${vector}::vector
        LIMIT ${topK * 4}
      `,
    );

    // 结构过滤在应用层做：候选集已在内存中，避免把动态条件拼进 raw SQL。
    // 多取一些再过滤，防止过滤后不足 topK。
    //
    // **代价（已知且可接受）**：SQL 里没有候选集条件，所以先取的是**全局**
    // 按相似度排序的前 topK×4 条，再在应用层过滤。
    // 候选集很大、且整体排在全局靠后时会被漏掉 —— 活动量上万后要把过滤
    // 下推到 SQL（`AND id IN (...)` 或临时表），否则这里会变成召回瓶颈。
    const filtered = rows
      .filter((r) => allowedIds.has(r.id))
      // 再按距离排一次。SQL 里已经 ORDER BY 了，但**「排名按相似度」是这个通道的
      // 语义保证**，不该只依赖数据库返回的顺序 —— 之前就是漏了 ORDER BY，
      // 评测里 dense 的 MRR 只有 0.247（召回强、排序弱），症状正是「顺序是偶然的」。
      // 这里再排一次成本极低（n ≤ topK×4），换来的是通道语义自洽、可单测。
      .sort((a, z) => Number(a.distance) - Number(z.distance))
      .slice(0, topK);

    return filtered.map((r, i) => ({
      id: r.id,
      rank: i + 1,
      // 余弦距离越小越相似，转成「越大越好」的分数
      score: 1 - Number(r.distance),
    }));
  }

  // -------------------------------------------------------------- RRF 融合

  /**
   * Reciprocal Rank Fusion：score = Σ 1/(k + rank_i)
   * 只看排名不看分数 —— 各通道分数量纲不可比（余弦距离 vs BM25 分数），
   * 加权求和需要为每路定权重且权重随数据量漂移；RRF 无参数、天然鲁棒。
   *
   * **同分时的重排**（任务 4.5）：RRF 分数是分数和，很多候选会同分
   * （例如只被稀疏通道命中、且排名相同的情况）。同分时用**热度**与
   * **信用分**决定先后 —— 这两个是重排信号，不产生候选集（见 design.md D1）。
   */
  private rrfFuse(
    channelHits: ChannelHit[][],
    topK: number,
    byId: Map<string, ActivityRow>,
    k = RRF_K,
  ): Array<{ id: string; rrfScore: number }> {
    const scores = new Map<string, number>();

    for (const hits of channelHits) {
      for (const hit of hits) {
        scores.set(hit.id, (scores.get(hit.id) ?? 0) + 1 / (k + hit.rank));
      }
    }

    return [...scores.entries()]
      .map(([id, rrfScore]) => ({ id, rrfScore }))
      .sort((a, z) => {
        if (z.rrfScore !== a.rrfScore) return z.rrfScore - a.rrfScore;
        // 同分：报名人数 desc → 局长信用分 desc（任务 4.5）
        //
        // 同分在 RRF 下很常见：只被一路命中、且在该路排名相同的两个活动
        // 分数完全相等（例如「稀疏第 3」与「稠密第 3」都是 1/63）。
        // 不处理的话，先后就取决于数组插入顺序 —— 也就是「偶然」。
        const ra = byId.get(a.id);
        const rz = byId.get(z.id);
        const heat = (rz?.enrolledCount ?? 0) - (ra?.enrolledCount ?? 0);
        if (heat !== 0) return heat;
        return (rz?.hostCreditScore ?? 0) - (ra?.hostCreditScore ?? 0);
      })
      .slice(0, topK);
  }

  // -------------------------------------------------------------- 结构通道内部排序

  /**
   * 结构通道的内部排序（任务 4.7）。
   *
   * **为什么结构通道需要内部排序**：结构过滤只回答「满不满足约束」，
   * 不回答「有多相关」。早期版本直接按数据库返回顺序（= 插入顺序）排，
   * 评测里结构通道 MRR 只有 0.453 —— 那不是「结构通道弱」，
   * 而是「结构通道根本没有排序信号，命中顺序纯属偶然」。
   *
   * 排序信号用**热度**（报名人数）与**信用分**：候选集已经由硬约束定好了，
   * 剩下的选择就是「哪个更值得推荐」—— 报名人多、团长信用分高的更值得。
   * 时间升序作为最后的 tie-break，保证结果稳定可复现。
   */
  private sortStructured(activities: ActivityRow[]): ActivityRow[] {
    return [...activities].sort((a, z) => {
      const heat = (z.enrolledCount ?? 0) - (a.enrolledCount ?? 0);
      if (heat !== 0) return heat;
      const credit = (z.hostCreditScore ?? 0) - (a.hostCreditScore ?? 0);
      if (credit !== 0) return credit;
      return a.scheduledAt.getTime() - z.scheduledAt.getTime();
    });
  }

  // -------------------------------------------------------------- 语料

  private async loadCorpus(): Promise<ActivityRow[]> {
    const rows = await this.prisma.activity.findMany({
      include: { host: { select: { id: true, creditScore: true } } },
    });

    // ⚠️ **排序读的是「有效信用分」**：人工纠偏在有效期内时是调整值，
    // 否则是自动算分（`users.credit_score`）。
    // 不读有效值的话，PRD 的闭环就断在最后一米 —— 运营纠偏了，排序却不知道。
    const overrides = await this.validCreditOverrides();

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      category: r.category,
      tags: r.tags,
      city: r.city,
      district: r.district,
      cityCode: r.cityCode,
      districtCode: r.districtCode,
      feeCents: r.feeCents,
      capacity: r.capacity,
      enrolledCount: r.enrolledCount,
      scheduledAt: r.scheduledAt,
      status: r.status,
      isOfficial: r.isOfficial,
      hostCreditScore: overrides.get(r.host.id) ?? r.host.creditScore,
    }));
  }

  /**
   * 当前有效的人工纠偏 —— `用户 id → 调整后的信用分`。
   *
   * **过期靠读取时判定**（`expires_at > now`），不需要定时任务去撤销。
   * 同一个人有多条有效调整时，**后创建的覆盖先创建的**。
   */
  private async validCreditOverrides(): Promise<Map<string, number>> {
    const adjustments = await this.prisma.creditAdjustment.findMany({
      where: { revokedAt: null, expiresAt: { gt: new Date() } },
      select: { userId: true, score: true, expiresAt: true, revokedAt: true },
      orderBy: { createdAt: "desc" },
    });
    const map = new Map<string, number>();
    for (const adjustment of adjustments) {
      // 过期与撤销**在代码里再判一次**（数据库已经过滤过一遍）——
      // 规则要写在看得见的地方，不能只活在一条 SQL 的 where 里。
      if (adjustment.revokedAt) continue;
      if (adjustment.expiresAt.getTime() <= Date.now()) continue;
      map.set(adjustment.userId, adjustment.score);
    }
    return map;
  }
}
