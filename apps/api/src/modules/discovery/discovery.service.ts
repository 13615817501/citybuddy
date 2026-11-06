import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Activity } from "@citybuddy/shared";
import {
  ActivityRepository,
  type ActivityRow,
} from "../activity/activity.repository";
import { toActivity } from "../activity/activity.service";
import { PrismaService } from "../../prisma/prisma.service";
import type { DiscoverDto } from "./dto/discovery.dto";

interface AiMatchCandidate {
  activityId: string;
  score: number;
  reason: string;
  recalls?: Record<string, number>;
}

interface AiDiscoveryResponse {
  activities: AiMatchCandidate[];
  summary?: string;
  degraded?: boolean;
  promptVersion?: string;
}

export interface DiscoveryResult {
  items: Array<Activity & { matchScore?: number; matchReason?: string }>;
  summary: string;
  /** true 表示走了降级路径（AI 超时或不可用） */
  degraded: boolean;
}

/**
 * AI 找局。
 *
 * PRD 要求：AI 接口 3 秒内响应；超时（>5s）或不可用时必须降级为
 * 普通条件筛选（按时间与距离排序），保证主流程可用。
 */
@Injectable()
export class DiscoveryService {
  private readonly logger = new Logger(DiscoveryService.name);

  constructor(
    private readonly activityRepository: ActivityRepository,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async discover(
    userId: string | undefined,
    dto: DiscoverDto,
  ): Promise<DiscoveryResult> {
    const startedAt = Date.now();

    // 1. 先取候选（AI 与降级路径都用同一批候选，保证口径一致）
    const rows = await this.activityRepository.findForFallback(
      {
        keyword: dto.query,
        city: dto.city,
        latitude: dto.latitude,
        longitude: dto.longitude,
      } as never,
      Math.max(dto.limit ?? 10, 20) * 3,
    );
    const candidates = rows.map((row) => this.toAiCandidate(row));

    if (candidates.length === 0) {
      await this.logMatch(
        userId,
        dto.query,
        null,
        false,
        Date.now() - startedAt,
      );
      return {
        items: [],
        summary: "暂时没有满足条件的活动，要不要自己发起一个？",
        degraded: false,
      };
    }

    // 2. 调 AI（超时或失败 → 降级）
    try {
      const result = await this.callAi(dto, candidates);
      const byId = new Map(rows.map((row) => [row.id, row]));

      const items = result.activities
        .map((candidate) => {
          const row = byId.get(candidate.activityId);
          if (!row) return null; // 模型臆造的活动直接丢弃
          return {
            ...toActivity(row),
            matchScore: candidate.score,
            matchReason: candidate.reason,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      await this.logMatch(
        userId,
        dto.query,
        result,
        false,
        Date.now() - startedAt,
      );

      return {
        items: items.slice(0, dto.limit ?? 10),
        summary: result.summary ?? "为你找到以下匹配的活动",
        degraded: false,
      };
    } catch (error) {
      // 降级：AI 不可用时用条件筛选兜底，不向用户抛错
      this.logger.warn(
        `discovery.degraded query="${dto.query}" error=${error instanceof Error ? error.message : String(error)}`,
      );

      await this.logMatch(
        userId,
        dto.query,
        null,
        true,
        Date.now() - startedAt,
      );

      return {
        items: rows.slice(0, dto.limit ?? 10).map((row) => toActivity(row)),
        summary: "为你推荐附近热门活动",
        degraded: true,
      };
    }
  }

  /** Prisma 行 → AI 微服务的候选结构（字段名对齐 apps/ai-service 的 schema）。 */
  private toAiCandidate(row: ActivityRow) {
    return {
      activity_id: row.id,
      title: row.title,
      description: row.description,
      category: row.category.toLowerCase(),
      tags: row.tags,
      city: row.city,
      district: row.district,
      scheduled_at: row.scheduledAt.toISOString(),
      duration_minutes: row.durationMinutes,
      capacity: row.capacity,
      enrolled_count: row.enrolledCount,
      fee_cents: row.feeCents,
      is_official: row.isOfficial,
      host_credit_score: row.host.creditScore,
      distance_m: null,
    };
  }

  /** 调用 AI 微服务；5 秒未响应即视为不可用。 */
  private async callAi(
    dto: DiscoverDto,
    candidates: unknown[],
  ): Promise<AiDiscoveryResponse> {
    const baseUrl = this.config.get<string>(
      "app.aiServiceUrl",
      "http://localhost:8000",
    );
    const apiKey = this.config.get<string>("app.aiServiceApiKey", "");

    const res = await fetch(`${baseUrl}/api/v1/discovery`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { "X-API-Key": apiKey } : {}),
      },
      body: JSON.stringify({
        query: dto.query,
        latitude: dto.latitude ?? null,
        longitude: dto.longitude ?? null,
        city: dto.city ?? null,
        limit: dto.limit ?? 10,
        candidates,
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      throw new Error(`ai-service responded ${res.status}`);
    }

    return (await res.json()) as AiDiscoveryResponse;
  }

  /** 记录匹配日志，供 B 端 AI 调试台查看三路召回打分。 */
  private async logMatch(
    userId: string | undefined,
    query: string,
    result: AiDiscoveryResponse | null,
    degraded: boolean,
    latencyMs: number,
  ): Promise<void> {
    try {
      await this.prisma.matchLog.create({
        data: {
          userId: userId ?? null,
          query,
          intent: { summary: result?.summary ?? null },
          recalls: {
            scores: (result?.activities ?? []).map((a) => ({
              activityId: a.activityId,
              score: a.score,
              ...(a.recalls ?? {}),
            })),
          },
          engine: degraded ? "FALLBACK" : "AI",
          degraded,
          latencyMs,
        },
      });
    } catch (error) {
      // 埋点失败不能影响主流程
      this.logger.debug(
        `match log failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
