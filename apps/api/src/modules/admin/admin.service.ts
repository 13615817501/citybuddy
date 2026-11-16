import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { EmergencyContactService } from "../emergency-contact/emergency-contact.service";
import { CreditService } from "../activity-feedback/credit.service";

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emergencyContacts: EmergencyContactService,
    private readonly credit: CreditService,
  ) {}

  // ---------------------------------------------------------- 看板

  async dashboard() {
    const [dau, publishedToday, aiSuccess, aiDegraded, pendingReports] =
      await Promise.all([
        this.prisma.matchLog
          .groupBy({
            by: ["userId"],
            where: { createdAt: { gte: startOfToday() } },
          })
          .then((rows) => rows.length),
        this.prisma.activity.count({
          where: { createdAt: { gte: startOfToday() } },
        }),
        this.prisma.matchLog.count({
          where: { engine: "AI", createdAt: { gte: startOfToday() } },
        }),
        this.prisma.matchLog.count({
          where: { degraded: true, createdAt: { gte: startOfToday() } },
        }),
        this.prisma.report.count({ where: { status: "PENDING" } }),
      ]);

    const total = aiSuccess + aiDegraded;
    return {
      dau,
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

  async listUsers(keyword?: string) {
    const users = await this.prisma.user.findMany({
      where: keyword
        ? {
            OR: [
              { nickname: { contains: keyword } },
              { phone: { contains: keyword } },
            ],
          }
        : {},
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
      creditScore: credits.get(user.id) ?? user.creditScore,
    }));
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

  async addSensitiveWord(word: string, category: string) {
    return this.prisma.sensitiveWord.upsert({
      where: { word },
      update: { category: category.toUpperCase() as never, enabled: true },
      create: { word, category: category.toUpperCase() as never },
    });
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

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}
