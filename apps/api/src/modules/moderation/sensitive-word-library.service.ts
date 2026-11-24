import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type { ExtraBlockedWord } from "./sensitive-words";
import { fromDbCategory } from "./sensitive-words";

/**
 * 运营维护的敏感词库（`sensitive_words` 表）。
 *
 * ## 这个词库以前是「死控件」
 *
 * 表一直存在、`POST /admin/sensitive-words` 也一直能写进去，
 * 但合规规则层只认**代码里写死的静态词表** —— 从不查这张表。
 * → 运营加的词对发局**零影响**，`trust-safety` 的 T2 没兑现。
 *
 * ## 为什么缓存放进程内，不放 Redis
 *
 * ⚠️ **`ioredis` 虽在 `package.json`，但整个服务从未接过 Redis** ——
 * `discovery/rate-limit.service.ts` 明确选了内存计数，理由写得很清楚：
 * 「不引新依赖（`ioredis` 虽已在依赖里，但整个服务还没接过 Redis）」。
 *
 * 本轮**不为了一个词库把 Redis 接进后端**（那是独立的一件事），
 * 而是**沿用同一个取舍**：进程内缓存 + 主动失效。
 *
 * - **代价**：多实例部署时各实例各算各的 —— 运营在 A 实例停用一个词，
 *   B 实例最长 TTL 秒后才生效。与限流服务同样的代价，同样可接受
 *   （当前是单实例部署）。
 * - **重估条件**：API 扩到多实例，或词库要跨实例实时一致。
 *
 * ## 为什么必须有「主动失效」
 *
 * 规格要求「停用后 SHALL 不再触发拦截」—— 停用是**立刻**要生效的。
 * 所以写路径（新增 / 停用 / 恢复）**主动清缓存**，不等 TTL。
 * TTL 只是「主动失效通知丢了」的兜底，**不是**生效延迟的上限。
 */
@Injectable()
export class SensitiveWordLibraryService {
  private readonly logger = new Logger(SensitiveWordLibraryService.name);

  /** 启用中的词表缓存；`null` = 未缓存（下次读时查库）。 */
  private cached: ExtraBlockedWord[] | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** 缓存有效期（秒）—— 兜底用，不是生效延迟。 */
  private static readonly TTL_SECONDS = 60;

  /** 上次回填缓存的时刻（毫秒）。 */
  private cachedAt = 0;

  /**
   * 取启用中的敏感词。
   *
   * **读失败时抛异常** —— 由调用方（`ModerationService`）决定怎么降级。
   * 这里**不吞**：吞了就变成「词库读不到 = 放行一切」。
   */
  async getEnabledWords(): Promise<ExtraBlockedWord[]> {
    if (this.cached && this.isFresh()) return this.cached;

    const rows = await this.prisma.sensitiveWord.findMany({
      where: { enabled: true },
      select: { word: true, category: true },
    });

    const words: ExtraBlockedWord[] = [];
    for (const row of rows) {
      // ⚠️ **库的枚举是大写（`PORN` / `GAMBLE`），规则层的分类是小写（`porn` / `gamble`）**
      // —— 两套取值长得一样但大小写不同。转换走 `fromDbCategory`，
      // 别用 `as never` 糊过去（那会把不兼容藏起来）。
      const category = fromDbCategory(row.category);
      if (!category) {
        this.logger.warn(
          `sensitive-word-library.unknown-category word=${row.word} category=${row.category}`,
        );
        continue;
      }
      words.push({ word: row.word, category });
    }

    this.cached = words;
    this.cachedAt = Date.now();
    return words;
  }

  /**
   * 清缓存 —— **写路径必须调它**。
   *
   * 不清的话：运营停用一个词，要等 TTL 过期才真正不拦 ——
   * 那违反「停用后 SHALL 不再触发拦截」。
   */
  invalidate(): void {
    this.cached = null;
    this.cachedAt = 0;
    this.logger.debug("sensitive-word-library.invalidated");
  }

  private isFresh(): boolean {
    const age = Date.now() - this.cachedAt;
    return age < SensitiveWordLibraryService.TTL_SECONDS * 1000;
  }
}
