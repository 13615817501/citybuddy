import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

/**
 * 调 AI 微服务失败（网络错误、超时、非 2xx）。
 *
 * **单独一类**是为了让调用方能把它和「模型返回了坏数据」区分开：
 * 前者是「AI 不可用」（走降级），后者是「契约对不上」（该报错）。
 */
export class AiServiceError extends Error {
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(message);
    this.name = "AiServiceError";
  }
}

/** 一次调用的时间预算。 */
export interface AiCallOptions {
  /** 本次调用的超时（毫秒） */
  timeoutMs?: number;
  /**
   * 整个请求的截止时间戳（`Date.now()` 的毫秒数）。
   *
   * 找局链路一次请求要调三次 AI，共享一份预算 ——
   * 预算耗尽后就不再发起新调用（`discovery.service.ts` 沿用它）。
   */
  deadline?: number;
}

/**
 * AI 微服务默认地址（配置缺失时的兜底，与 `app.config.ts` 一致）。
 *
 * ⚠️ **端口是 8765** —— `pnpm dev:ai` 起的 uvicorn 就是这个端口。
 * 写成 8000 的后果是「连不上 → 静默降级」：意图走规则版、稠密通道缺席、
 * 理由回退文案，接口照样 200，界面看上去只是「没那么准」。
 */
const DEFAULT_AI_SERVICE_URL = "http://localhost:8765";

/**
 * 健康探测的超时（毫秒）。
 *
 * ⚠️ **要短** —— 这是给界面用的探测，用户不该为了一个「AI 服务在不在」等好几秒。
 * 1500ms 足够覆盖本地与同机容器；连不上就立刻返回「未连接」。
 */
const HEALTH_PROBE_TIMEOUT_MS = 1500;

/**
 * AI 微服务的 HTTP 客户端。
 *
 * **为什么要单独抽一个客户端**：HTTP 调用 + 超时 + 错误转译这三件事
 * 抄三遍必然漂移（找局一份、判定一份、帮写一份）——
 * 而漂移的代价是「某一处忘了处理超时」，症状是请求挂到天荒地老。
 *
 * **返回 `unknown` 而不是泛型 `T`**：响应的形状由调用方通过各自的契约解析，
 * 在这里做类型断言等于把「两端契约对不上」这件事藏起来，
 * 而这类不匹配的失败方式恰恰是**静默失效**。
 */
@Injectable()
export class AiServiceClient {
  private readonly logger = new Logger(AiServiceClient.name);

  constructor(private readonly config: ConfigService) {}

  async post(
    path: string,
    body: unknown,
    options: AiCallOptions = {},
  ): Promise<unknown> {
    const remaining = this.remainingMs(options);
    if (remaining <= 0) {
      // 预算已用尽 —— 不能再发起调用（再调就是让用户多等一个超时）
      throw new AiServiceError("ai-service 预算已用尽", path);
    }

    const baseUrl = this.baseUrl();
    const apiKey = this.config.get<string>("app.aiServiceApiKey", "");

    try {
      const res = await fetch(`${baseUrl}/api/v1${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { "X-API-Key": apiKey } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(remaining),
      });
      if (!res.ok) {
        throw new AiServiceError(
          `ai-service ${path} responded ${res.status}`,
          path,
        );
      }
      return (await res.json()) as unknown;
    } catch (error: unknown) {
      if (error instanceof AiServiceError) throw error;
      this.logger.warn(
        `ai-service ${path} 调用失败 error=${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw new AiServiceError(`ai-service ${path} 不可用`, path);
    }
  }

  /** 实际可用的时间预算：请求级截止时间与单次超时取更短的那个。 */
  private remainingMs(options: AiCallOptions): number {
    const timeout = options.timeoutMs ?? 8000;
    if (options.deadline === undefined) return timeout;
    return Math.min(timeout, options.deadline - Date.now());
  }

  /**
   * AI 微服务**是否连通** —— 打 `/health`，**不发业务请求**。
   *
   * ⚠️ **为什么单独一个方法**：B 端调试台要显示「AI 服务未连接，当前为纯结构化检索」
   * （0010a）。那必须是**真实探测**的结果，不能靠「最近一次请求有没有降级」去猜 ——
   * 猜的话，AI 服务刚起、还没被调用过时就会误报「没连接」。
   *
   * ⚠️ **只打 `/health`**：探测不该产生模型调用、不该花钱、不该占限流。
   */
  async isAvailable(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl()}/health`, {
        method: "GET",
        signal: AbortSignal.timeout(HEALTH_PROBE_TIMEOUT_MS),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** AI 微服务的基础地址（诊断信息用）。 */
  serviceUrl(): string {
    return this.baseUrl();
  }

  private baseUrl(): string {
    return (
      this.config.get<string>("app.aiServiceUrl", "") || DEFAULT_AI_SERVICE_URL
    );
  }
}
