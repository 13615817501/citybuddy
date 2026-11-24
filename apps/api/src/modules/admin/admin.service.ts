import {
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { EmergencyContactService } from "../emergency-contact/emergency-contact.service";
import { CreditService } from "../activity-feedback/credit.service";
import { SensitiveWordLibraryService } from "../moderation/sensitive-word-library.service";
import { toDbCategory } from "../moderation/sensitive-words";
import { SecretCryptoService } from "../../common/crypto/secret-crypto.service";
import { maskPhone } from "../../common/crypto/phone-crypto";

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emergencyContacts: EmergencyContactService,
    private readonly credit: CreditService,
    private readonly wordLibrary: SensitiveWordLibraryService,
    private readonly crypto: SecretCryptoService,
  ) {}

  // ---------------------------------------------------------- 看板

  /**
   * 运营看板 —— 当日指标（设计稿 B02 的 KPI 卡）。
   *
   * ⚠️ **AI 成功率与降级率不重复计数**：`matchLog.engine` 只有 `AI` / `FALLBACK`
   * 两个取值，而 `logMatch()` 里 `engine: degraded ? "FALLBACK" : "AI"` 与
   * `degraded` **恒等** → `engine = "AI"` 的记录一定 `degraded = false`，
   * `degraded = true` 的记录一定 `engine = "FALLBACK"`。
   * 两组**不重叠**，`total = aiSuccess + aiDegraded` 是对的。**别动它。**
   *
   * ⚠️ **设计稿里的「敏感拦截 N 次」没有落库**（被拦的活动压根不建行，
   * 也就没有可数的记录）→ **不返回该字段**，界面上那一项不显示。
   * 不编数字是硬规矩；真要这个数得先加一张拦截计数表。
   */
  async dashboard() {
    const since = startOfToday();
    const yesterday = startOfYesterday();
    const weekStart = startOfWeek();
    const [
      dau,
      dauYesterday,
      publishedThisWeek,
      publishedToday,
      formedActivities,
      officialSeedCount,
      aiSuccess,
      aiDegraded,
      latencyAgg,
      creditAdjustments,
      pendingReports,
    ] = await Promise.all([
      // ⚠️ **匿名匹配不算一个人** —— `groupBy(by: ["userId"])` 会把
      // `userId = null`（未登录用户）算成**一个**人。
      // 过滤掉 null 之后，groupBy 的行数就是「今日有匹配行为的**用户**数」。
      this.prisma.matchLog
        .groupBy({
          by: ["userId"],
          where: { userId: { not: null }, createdAt: { gte: since } },
        })
        .then((rows) => rows.length),
      // 昨日同期（环比用）—— 窗口是「昨天一整天」，不是「昨天的同一时刻」
      this.prisma.matchLog
        .groupBy({
          by: ["userId"],
          where: {
            userId: { not: null },
            createdAt: { gte: yesterday, lt: since },
          },
        })
        .then((rows) => rows.length),
      // 本周发布量（设计稿 B02 的 KPI 卡口径）—— **同时就是成局率的分母**，
      // 不再单发一条 where 一模一样的 count（省一次 DB 往返）
      this.prisma.activity.count({ where: { createdAt: { gte: weekStart } } }),
      // 今日发布量（规格里的指标）
      this.prisma.activity.count({ where: { createdAt: { gte: since } } }),
      // 成局率：报名人数 ≥3 的活动（设计稿「成局率 (≥3人)」）
      this.prisma.activity.count({
        where: { createdAt: { gte: weekStart }, enrolledCount: { gte: 3 } },
      }),
      // 官方种子局数（设计稿 KPI 卡右下）
      this.prisma.activity.count({
        where: { createdAt: { gte: weekStart }, isOfficial: true },
      }),
      this.prisma.matchLog.count({
        where: { engine: "AI", createdAt: { gte: since } },
      }),
      this.prisma.matchLog.count({
        where: { degraded: true, createdAt: { gte: since } },
      }),
      // 平均延迟 —— matchLog.latencyMs 的均值（设计稿「平均延迟 820ms」）
      this.prisma.matchLog.aggregate({
        where: { createdAt: { gte: since } },
        _avg: { latencyMs: true },
      }),
      // 信用纠偏单数（设计稿「信用纠偏 7单」）
      this.prisma.creditAdjustment.count({
        where: { createdAt: { gte: since }, revokedAt: null },
      }),
      this.prisma.report.count({ where: { status: "PENDING" } }),
    ]);

    const total = aiSuccess + aiDegraded;
    return {
      dau,
      dauYesterday,
      publishedThisWeek,
      // 成局率 = 本周成局活动 / 本周发布活动（分母为 0 时给 0，不给 NaN）
      formedRate:
        publishedThisWeek === 0
          ? 0
          : Math.round((formedActivities / publishedThisWeek) * 1000) / 10,
      officialSeedCount,
      avgLatencyMs: Math.round(latencyAgg._avg.latencyMs ?? 0),
      creditAdjustments,
      publishedToday,
      aiMatchSuccessRate:
        total === 0 ? 0 : Math.round((aiSuccess / total) * 100),
      aiDegradeRate: total === 0 ? 0 : Math.round((aiDegraded / total) * 100),
      pendingReports,
    };
  }

  // ---------------------------------------------------------- 活动审核与风控

  async listActivities(status?: string) {
    return this.prisma.activity.findMany({
      where: status ? { status: status.toUpperCase() as never } : {},
      include: {
        host: { select: { id: true, nickname: true, creditScore: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }

  async offlineActivity(id: string, reason?: string) {
    const activity = await this.prisma.activity.findUnique({ where: { id } });
    if (!activity) {
      throw new NotFoundException({
        code: "ACTIVITY_NOT_FOUND",
        message: "活动不存在",
      });
    }
    return this.prisma.activity.update({
      where: { id },
      data: { status: "OFFLINE", offlineReason: reason ?? "违规内容" },
    });
  }

  // ---------------------------------------------------------- 用户管理

  /**
   * 用户列表 —— **手机号是掩码**（`138****8000`）。
   *
   * ⚠️ **不能返回密文**：运营看到的是一串 base64 乱码，认不出人。
   * ⚠️ **也不返回明文**：掩码够用来认人（前三位 + 后四位），不必给全。
   */
  async listUsers(keyword?: string) {
    const trimmed = keyword?.trim();
    const users = await this.prisma.user.findMany({
      where: trimmed ? this.userSearchFilter(trimmed) : {},
      select: {
        id: true,
        nickname: true,
        phone: true,
        creditScore: true,
        status: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    // 展示**有效信用分** —— 人工纠偏有效期内是调整值
    // （与活动详情、个人中心、检索排序同一口径）
    const credits = await this.credit.effectiveScores(
      users.map((user) => user.id),
    );
    return users.map((user) => ({
      ...user,
      // ⚠️ **掩码后返回** —— 别把密文透出去
      phone: this.maskedPhone(user.phone),
      creditScore: credits.get(user.id) ?? user.creditScore,
    }));
  }

  /**
   * 用户搜索条件。
   *
   * ⚠️ **手机号只能精确匹配，不能 `contains`** ——
   * `users.phone` 存的是**密文**，每次加密的密文都不同（随机 IV），
   * `contains` 永远匹配不上任何明文。能对上的是**摘要**。
   *
   * → 关键词是**完整手机号**时按摘要精确匹配；否则只搜昵称。
   */
  private userSearchFilter(keyword: string) {
    const byNickname = { nickname: { contains: keyword } };
    if (!/^1[3-9]\d{9}$/.test(keyword)) {
      return { OR: [byNickname] };
    }
    return {
      OR: [byNickname, { phoneHash: this.crypto.hashPhone(keyword) }],
    };
  }

  /** 手机号掩码 —— 解不开时（密钥轮换）退化成 `****`，**不让整个列表挂掉**。 */
  private maskedPhone(cipher: string | null): string {
    if (!cipher) return "—";
    try {
      return maskPhone(this.crypto.decryptPhone(cipher));
    } catch {
      // 解不开是**运维事件**（要轮换密钥），不是用户事件 →
      // 降级成掩码，不让接口 500
      this.logger.warn("admin.phone-mask-failed");
      return "****";
    }
  }

  async banUser(id: string, until?: Date) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new NotFoundException({
        code: "USER_NOT_FOUND",
        message: "用户不存在",
      });
    }
    return this.prisma.user.update({
      where: { id },
      data: { status: "BANNED", bannedUntil: until ?? null },
    });
  }

  /**
   * 运营人工纠偏 —— **按绝对值调整，带有效期**（主规格 T1）。
   *
   * ⚠️ **语义变了**（0006c）：以前是「增量（delta）」且直接改
   * `users.credit_score`，现在是「调整值（绝对值）」且**不碰那一列** ——
   * 那一列是「自动算分」的位置，人工纠偏写进去就再也回不去了。
   * 人工调整落 `credit_adjustments`（带 `expiresAt`），
   * 过期后自动回归自动算分（读取时判定，不需要定时任务）。
   */
  async adjustCreditScore(
    id: string,
    score: number,
    reason: string,
    operatorId: string,
    expiresInDays?: number,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new NotFoundException({
        code: "USER_NOT_FOUND",
        message: "用户不存在",
      });
    }
    return this.credit.adjust(id, operatorId, score, reason, expiresInDays);
  }

  // ---------------------------------------------------------- 紧急联系人（平台可见）

  /**
   * 按用户查紧急联系人 —— **平台可见**（design.md D7）。
   *
   * 「仅本人与平台可查」里的「平台」这一半就落在这里：
   * 控制器整类标了 `@Roles("operator", "admin")`，普通用户进不来。
   *
   * **审计留痕本期不做** —— 风控台账归 `0007`（见 design.md 的 Non-Goals）。
   */
  async emergencyContact(userId: string) {
    return this.emergencyContacts.forPlatform(userId);
  }

  // ---------------------------------------------------------- 举报

  async listReports(status?: string) {
    return this.prisma.report.findMany({
      where: status ? { status: status.toUpperCase() as never } : {},
      include: { reporter: { select: { nickname: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }

  async resolveReport(id: string, resolution?: string) {
    return this.prisma.report.update({
      where: { id },
      data: { status: "RESOLVED", resolution: resolution ?? null },
    });
  }

  // ---------------------------------------------------------- 敏感词库

  async listSensitiveWords() {
    return this.prisma.sensitiveWord.findMany({
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * 新增（或重新启用）敏感词。
   *
   * ⚠️ upsert 的 `update` 分支带 `enabled: true` —— **重新新增即恢复启用**，
   * 语义正好（停用了的词再提交一次就回来）。
   *
   * ⚠️ **写完必须清缓存** —— 否则「停用立刻生效」的规格要等 TTL 才成立。
   */
  async addSensitiveWord(word: string, category: string) {
    // ⚠️ 运营传入的是**小写**分类（与 shared 契约一致），库里存**大写**枚举 ——
    // 走 `toDbCategory` 显式转换，别用 `as never` 糊过去。
    const dbCategory = toDbCategory(category);
    if (!dbCategory) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: `敏感词分类不合法：${category}`,
      });
    }
    const result = await this.prisma.sensitiveWord.upsert({
      where: { word },
      update: { category: dbCategory as never, enabled: true },
      create: { word, category: dbCategory as never },
    });
    this.wordLibrary.invalidate();
    return result;
  }

  /**
   * 停用 / 启用敏感词（**软禁用**）。
   *
   * ⚠️ **软禁用而不是物理删除** —— 运营手滑删错一个词就没了；
   * 停用可逆（再提交一次「新增」就恢复）。
   *
   * ⚠️ `enabled` 字段**本来就在表里** —— 不需要迁移。
   */
  async setSensitiveWordEnabled(id: string, enabled: boolean) {
    const existing = await this.prisma.sensitiveWord.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException({
        code: "SENSITIVE_WORD_NOT_FOUND",
        message: "敏感词不存在",
      });
    }
    const result = await this.prisma.sensitiveWord.update({
      where: { id },
      data: { enabled },
    });
    this.wordLibrary.invalidate();
    return result;
  }

  // ---------------------------------------------------------- AI 调试台

  async aiDebug(query: string) {
    return this.prisma.matchLog.findMany({
      where: { query: { contains: query } },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
  }
}

/**
 * 今日的起点（**东八区**日界）。
 *
 * ⚠️ **为什么不用服务器本地时区**：`new Date(y, m, d)` 取的是**服务器本地时区**的日界 ——
 * CI（UTC）与本地（UTC+8）差 8 小时 → 同一个「今日」在两个环境里不是一个意思，
 * 看板的数字会随部署环境漂。
 *
 * ⚠️ **为什么固定 +8**：中国不实行夏令时，Asia/Shanghai 全年都是 UTC+8 ——
 * 不用引时区库，也不用担心历史规则。
 *
 * ⚠️ **`now` 可注入** —— 日界是「跨环境口径一致」的关键规则，
 * 必须能对固定时刻断言（`admin-dashboard.spec.ts`）。
 */
export function startOfToday(now: Date = new Date()): Date {
  const offsetMs = 8 * 60 * 60 * 1000;
  // 先把当前时刻挪到东八区 —— 此时 `shifted` 的 **UTC 字段**就是东八区的年月日时分秒
  const shifted = new Date(now.getTime() + offsetMs);
  // 取东八区那天的「00:00」，再把偏移量减回去 —— 得到的才是**真实 UTC 时刻**
  // （东八区 11-24 00:00 == UTC 11-23 16:00）
  return new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    ) - offsetMs,
  );
}

/** 昨日的起点（东八区）—— 「环比昨日」用。 */
export function startOfYesterday(now: Date = new Date()): Date {
  return new Date(startOfToday(now).getTime() - 24 * 60 * 60 * 1000);
}

/**
 * 本周起点（东八区，**周一 00:00**）——「本周活动发布量」用。
 *
 * ⚠️ 周一为界（ISO 惯例）。`getUTCDay()` 里周日=0 → 换算成「距周一的天数」。
 */
export function startOfWeek(now: Date = new Date()): Date {
  const offsetMs = 8 * 60 * 60 * 1000;
  const shifted = new Date(now.getTime() + offsetMs);
  const dayOfWeek = shifted.getUTCDay(); // 0=周日
  const daysSinceMonday = (dayOfWeek + 6) % 7;
  const midnight = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
  );
  return new Date(midnight - daysSinceMonday * 24 * 60 * 60 * 1000 - offsetMs);
}
