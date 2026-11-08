import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ActivityRepository } from "./activity.repository";

/**
 * 向量维度 —— 必须与 DB 列 `activities.embedding` 的 `vector(1024)` 一致。
 *
 * 维度不一致会让 pgvector 的余弦距离计算彻底失效（dense 通道被带歪），
 * 因此这里把维度当作硬校验：维度不符一律视为失败，绝不写库。
 *
 * 可用环境变量 `EMBEDDING_DIM` 覆盖，但改它必须同步改 Prisma schema 的列类型
 * （`Unsupported("vector(1024)")`）并重新生成迁移。
 */
export const EMBEDDING_DIM = 1024;

/** 单次 AI 调用超时（毫秒）—— 与 discovery 链路的 5s 预算保持一致。 */
const EMBEDDING_TIMEOUT_MS = 5000;

/** AI 服务（apps/ai-service）`POST /api/v1/embedding` 的响应结构。 */
interface EmbeddingResponse {
  vectors?: unknown;
  dim?: number;
  model?: string;
}

/** 参与 embedding 的活动字段。 */
export interface EmbeddingSource {
  title: string;
  description: string | null | undefined;
  tags: string[] | null | undefined;
  category: string;
  district: string | null | undefined;
}

/**
 * 拼接用于 embedding 的活动文本：标题 + 描述 + 标签 + 类别 + 区域。
 *
 * 与 sparse（BM25）通道用同一套字段口径，但标题**只出现一次**：
 * BM25 重复标题是为了给字面匹配加权（`title title description ...`），
 * 语义模型里重复只会稀释信号、浪费 token。
 *
 * 导出为纯函数，方便单测与补偿脚本复用（口径必须一致）。
 */
export function buildEmbeddingText(activity: EmbeddingSource): string {
  const parts = [
    activity.title?.trim() ?? "",
    activity.description?.trim() ?? "",
    (activity.tags ?? [])
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0)
      .join(" "),
    activity.category?.trim() ?? "",
    activity.district?.trim() ?? "",
  ];
  return parts.filter((part) => part.length > 0).join(" ");
}

/**
 * 活动向量化。
 *
 * 定位：这是**增强**能力，不是主流程。
 * 规格要求「embedding 失败绝不能影响活动发布」，因此本服务的所有对外方法
 * 都只记日志、不抛异常 —— 调用方拿到的信号是「有没有向量」，而不是异常。
 */
@Injectable()
export class EmbeddingService {
  private readonly logger = new Logger(EmbeddingService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly repository: ActivityRepository,
  ) {}

  /** 向量维度。优先读环境变量 `EMBEDDING_DIM`，兜底为与 DB 列一致的 1024。 */
  get dim(): number {
    const raw = this.config.get<string>("EMBEDDING_DIM", String(EMBEDDING_DIM));
    const parsed = Number.parseInt(raw ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : EMBEDDING_DIM;
  }

  /**
   * 把文本转成向量。
   *
   * AI 服务不可用、超时、响应不合法或维度不符时返回 `null`（不抛）。
   * 返回 `null` 的语义是「这次拿不到向量」，调用方据此跳过写库。
   */
  async embed(texts: string[]): Promise<number[][] | null> {
    if (texts.length === 0) return [];

    const baseUrl = this.config.get<string>(
      "app.aiServiceUrl",
      "http://localhost:8000",
    );
    const apiKey = this.config.get<string>("app.aiServiceApiKey", "");

    try {
      const res = await fetch(`${baseUrl}/api/v1/embedding`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { "X-API-Key": apiKey } : {}),
        },
        body: JSON.stringify({ texts }),
        signal: AbortSignal.timeout(EMBEDDING_TIMEOUT_MS),
      });

      if (!res.ok) {
        this.logger.error(`embedding.ai-service-status status=${res.status}`);
        return null;
      }

      const payload = (await res.json()) as EmbeddingResponse;
      const vectors = payload?.vectors;

      if (!Array.isArray(vectors) || vectors.length !== texts.length) {
        this.logger.error(
          `embedding.count-mismatch expected=${texts.length} got=${
            Array.isArray(vectors) ? vectors.length : "none"
          }`,
        );
        return null;
      }

      const dim = this.dim;
      if (typeof payload.dim === "number" && payload.dim !== dim) {
        this.logger.error(
          `embedding.dim-mismatch expected=${dim} got=${payload.dim}`,
        );
        return null;
      }

      const parsed: number[][] = [];
      for (const vector of vectors) {
        if (
          !Array.isArray(vector) ||
          vector.length !== dim ||
          !vector.every(
            (value) => typeof value === "number" && Number.isFinite(value),
          )
        ) {
          this.logger.error(`embedding.invalid-vector expected-dim=${dim}`);
          return null;
        }
        parsed.push(vector as number[]);
      }

      return parsed;
    } catch (error) {
      this.logger.warn(
        `embedding.failed error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  /**
   * 给单个活动写向量。
   *
   * 任何失败（活动不存在、AI 不可用、写库报错）都只记日志、不抛 ——
   * 活动发布是主流程，向量化只是增强，不能连累它。
   */
  async syncActivity(activityId: string): Promise<void> {
    try {
      const row = await this.repository.findById(activityId);
      if (!row) {
        this.logger.warn(`embedding.activity-not-found id=${activityId}`);
        return;
      }

      const vectors = await this.embed([buildEmbeddingText(row)]);
      if (!vectors || vectors.length === 0) {
        this.logger.warn(`embedding.no-vector id=${activityId}`);
        return;
      }

      await this.repository.updateEmbedding(activityId, vectors[0]);
      this.logger.log(`embedding.synced id=${activityId}`);
    } catch (error) {
      this.logger.error(
        `embedding.sync-failed id=${activityId} error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
