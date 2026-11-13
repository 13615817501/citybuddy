import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

/**
 * 限流判定结果。
 *
 * `limited` 为 true 时，调用方**不得调用 AI**，只能走结构化条件筛选。
 */
export interface RateLimitDecision {
  /** 是否超限（超限 → 走条件筛选 + degraded=true） */
  limited: boolean;
  /** 是否因白名单而豁免（运营号 / 非生产环境） */
  exempt: boolean;
  /** 窗口内允许的上限 */
  limit: number;
  /** 窗口内已用次数（超限时为上限 + 1 之前的计数） */
  used: number;
  /** 剩余可调用次数 */
  remaining: number;
  /** 判定理由 —— 写进日志，便于排查「为什么没限流」 */
  reason:
    | "under-limit"
    | "over-limit"
    | "whitelisted-role"
    | "non-production"
    | "no-user";
}

/** 白名单角色 —— 运营与管理员调试期不受限流约束 */
const WHITELIST_ROLES = ["operator", "admin"];

/**
 * 匹配接口限流 —— 单用户单位时间内的调用次数上限。
 *
 * ## 为什么状态放内存，不上 Redis
 *
 * 限流保护的是**成本**（每次匹配都是一次 LLM + embedding 调用），不是安全边界。
 * 内存计数器的取舍很清楚：
 *
 * - **优点**：不引新依赖（`ioredis` 虽已在依赖里，但整个服务还没接过 Redis），
 *   计数零 I/O，超限判定不会给主链路加延迟；
 * - **代价**：状态是**进程内**的 —— 多实例部署时每个实例各算各的，实际上限是
 *   `上限 × 实例数`。
 *
 * 当前是单实例部署，这个代价可接受。**触发重新评估的条件**：API 扩到多实例，
 * 或限流值要按「全平台成本」而非「单用户体验」来定 —— 那时把计数器换成 Redis
 * （`INCR` + `EXPIRE`，或 ZSET 滑动窗口），接口形状不变，只换实现。
 *
 * ## 白名单
 *
 * - **运营号**（`operator` / `admin`）：B 端调试台要能反复试同一个 query，
 *   否则调试本身会被限流打断；
 * - **非生产环境**（`NODE_ENV !== production`）：开发与本地演示不受限，
 *   否则每换一个种子活动就要等窗口滚动。
 *
 * 两类豁免都会**记日志** —— 「为什么这次没被限流」必须能查。
 */
@Injectable()
export class DiscoveryRateLimiter {
  private readonly logger = new Logger(DiscoveryRateLimiter.name);

  /**
   * 滑动窗口：userId → 窗口内的请求时间戳（毫秒）。
   *
   * 用滑动窗口而不是固定窗口：固定窗口的边界效应会让用户在一分钟的第 0 秒
   * 和第 59 秒各打满一次（实际 2 倍上限）。滑动窗口按「最近 N 毫秒内的次数」
   * 计数，行为与用户直觉一致。
   */
  private readonly buckets = new Map<string, number[]>();

  constructor(private readonly config: ConfigService) {}

  /**
   * 判断本次请求是否超限。
   *
   * **超限时只记录、不计数** —— 否则一次突发会持续占着窗口，
   * 用户即使停止请求也要等很久才能恢复。
   */
  check(userId: string | undefined, roles: string[] = []): RateLimitDecision {
    const limit = this.limit();
    const windowMs = this.windowMs();

    const exemptRole = roles.some((r) => WHITELIST_ROLES.includes(r));
    if (exemptRole) {
      this.logger.debug(
        `discovery.rate-limit-exempt reason=role user=${userId}`,
      );
      return {
        limited: false,
        exempt: true,
        limit,
        used: 0,
        remaining: limit,
        reason: "whitelisted-role",
      };
    }

    if (this.isNonProduction()) {
      return {
        limited: false,
        exempt: true,
        limit,
        used: 0,
        remaining: limit,
        reason: "non-production",
      };
    }

    // 没有用户标识就无从计数 —— 全局鉴权下不该出现，出现就放行并告警。
    if (!userId) {
      this.logger.warn("discovery.rate-limit-skip reason=no-user");
      return {
        limited: false,
        exempt: true,
        limit,
        used: 0,
        remaining: limit,
        reason: "no-user",
      };
    }

    const now = Date.now();
    const hits = this.prune(userId, now - windowMs);
    this.sweepIfNeeded(now, windowMs);

    if (hits.length >= limit) {
      this.logger.warn(
        `discovery.rate-limited user=${userId} used=${hits.length} limit=${limit}`,
      );
      return {
        limited: true,
        exempt: false,
        limit,
        used: hits.length,
        remaining: 0,
        reason: "over-limit",
      };
    }

    hits.push(now);
    this.buckets.set(userId, hits);
    return {
      limited: false,
      exempt: false,
      limit,
      used: hits.length,
      remaining: limit - hits.length,
      reason: "under-limit",
    };
  }

  /** 丢掉窗口外的旧记录，返回窗口内的记录（原地修改同一个数组）。 */
  private prune(userId: string, since: number): number[] {
    const hits = this.buckets.get(userId) ?? [];
    const kept = hits.filter((t) => t > since);
    if (kept.length === 0) {
      this.buckets.delete(userId);
      return [];
    }
    this.buckets.set(userId, kept);
    return kept;
  }

  /**
   * 清理长期不活跃的桶。
   *
   * 只在桶数量超过阈值时清一次 —— 没有它，内存会随着「来过多少个用户」
   * 单调增长（每个空桶都占一份 Map 条目）。
   */
  private sweepIfNeeded(now: number, windowMs: number): void {
    if (this.buckets.size < 1000) return;
    const since = now - windowMs;
    for (const [userId, hits] of this.buckets) {
      if (!hits.some((t) => t > since)) this.buckets.delete(userId);
    }
  }

  private limit(): number {
    return this.config.get<number>("app.discoveryRateLimitMax") ?? 10;
  }

  private windowMs(): number {
    return this.config.get<number>("app.discoveryRateLimitWindowMs") ?? 60_000;
  }

  private isNonProduction(): boolean {
    const nodeEnv = this.config.get<string>("app.nodeEnv") ?? "development";
    return nodeEnv !== "production";
  }
}
