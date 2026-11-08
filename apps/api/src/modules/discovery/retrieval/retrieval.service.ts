import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { BM25Index } from "./bm25";
import type { Intent } from "./intent";

/**
 * 召回通道标识。
 *   structured —— 结构化过滤（SQL 精确匹配）    召回通道
 *   sparse     —— 稀疏检索（BM25 字面匹配）     召回通道
 *   dense      —— 稠密检索（向量语义相似度）     召回通道
 *   hybrid     —— 以上通道 RRF 融合 + 重排加权    融合结果
 */
export type RetrievalChannel = "structured" | "sparse" | "dense" | "hybrid";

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
  /** 融合（RRF）后的最终排序 */
  fused: Array<{ id: string; rrfScore: number }>;
  /** 命中的活动（按 fused 顺序） */
  activities: ActivityRow[];
}

const TOP_K_PER_CHANNEL = 50;

@Injectable()
export class RetrievalService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 多通道召回 + RRF 融合。
   *
   * @param query    用户原始输入（sparse 通道用）
   * @param intent   结构化意图（structured 通道用）
   */
  async retrieve(
    query: string,
    intent: Intent,
    options: {
      channels?: RetrievalChannel[];
      queryVector?: number[] | null;
      topK?: number;
    } = {},
  ): Promise<RetrievalResult> {
    const channels = options.channels ?? ["structured", "sparse"];
    const topK = options.topK ?? TOP_K_PER_CHANNEL;

    const corpus = await this.loadCorpus();
    const byId = new Map(corpus.map((a) => [a.id, a]));

    const hits: Record<string, ChannelHit[]> = {};

    if (channels.includes("structured")) {
      hits.structured = this.structuredChannel(corpus, intent, topK);
    }
    if (channels.includes("sparse")) {
      hits.sparse = this.sparseChannel(corpus, query, topK);
    }
    if (channels.includes("dense")) {
      hits.dense = await this.denseChannel(options.queryVector ?? null, topK);
    }

    const fused = this.rrfFuse(Object.values(hits), topK);

    const activities = fused
      .map((f) => byId.get(f.id))
      .filter((a): a is ActivityRow => Boolean(a));

    return { channels: hits, fused, activities };
  }

  // -------------------------------------------------------------- 结构通道

  /**
   * 结构化过滤：把意图变成 SQL 条件。
   * 语义是 AND —— 条件之间必须同时成立。
   */
  private structuredChannel(
    corpus: ActivityRow[],
    intent: Intent,
    topK: number,
  ): ChannelHit[] {
    const now = new Date();

    const matched = corpus.filter((a) => {
      // 只保留可报名的状态与未来的时间
      if (!["OPEN", "FULL"].includes(a.status)) return false;
      if (a.scheduledAt < now) return false;
      if (intent.category && a.category !== intent.category) return false;
      if (intent.district && a.district !== intent.district) return false;
      if (
        intent.budgetCents !== undefined &&
        (a.feeCents ?? 0) > intent.budgetCents
      ) {
        return false;
      }
      if (intent.earliestAt && a.scheduledAt < new Date(intent.earliestAt))
        return false;
      if (intent.latestAt && a.scheduledAt > new Date(intent.latestAt))
        return false;
      return true;
    });

    return matched
      .slice(0, topK)
      .map((a, i) => ({ id: a.id, rank: i + 1, score: 1 }));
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

  /** pgvector 余弦相似度检索。未提供向量或库中尚无向量时返回空。 */
  private async denseChannel(
    queryVector: number[] | null,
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
        LIMIT ${topK}
      `,
    );

    return rows.map((r, i) => ({
      id: r.id,
      rank: i + 1,
      // 余弦距离越小越相似，转成「越大越好」的分数
      score: 1 - Number(r.distance),
    }));
  }

  // -------------------------------------------------------------- RRF 融合

  /**
   * Reciprocal Rank Fusion：score = Σ 1/(k + rank_i)
   * 只看排名不看分数 —— 各通道分数量纲不可比（余弦距离 vs BM25 分数 vs 过滤命中），
   * 加权求和需要为每路定权重且权重随数据量漂移；RRF 无参数、天然鲁棒。
   */
  private rrfFuse(
    channelHits: ChannelHit[][],
    topK: number,
    k = 60,
  ): Array<{ id: string; rrfScore: number }> {
    const scores = new Map<string, number>();

    for (const hits of channelHits) {
      for (const hit of hits) {
        scores.set(hit.id, (scores.get(hit.id) ?? 0) + 1 / (k + hit.rank));
      }
    }

    return [...scores.entries()]
      .map(([id, rrfScore]) => ({ id, rrfScore }))
      .sort((a, z) => z.rrfScore - a.rrfScore)
      .slice(0, topK);
  }

  // -------------------------------------------------------------- 语料

  private async loadCorpus(): Promise<ActivityRow[]> {
    const rows = await this.prisma.activity.findMany({
      include: { host: { select: { creditScore: true } } },
    });

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      category: r.category,
      tags: r.tags,
      city: r.city,
      district: r.district,
      feeCents: r.feeCents,
      capacity: r.capacity,
      enrolledCount: r.enrolledCount,
      scheduledAt: r.scheduledAt,
      status: r.status,
      isOfficial: r.isOfficial,
      hostCreditScore: r.host.creditScore,
    }));
  }
}
