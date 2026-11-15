import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { EmergencyContactService } from "../emergency-contact/emergency-contact.service";

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emergencyContacts: EmergencyContactService,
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
    return this.prisma.user.findMany({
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

  async adjustCreditScore(id: string, delta: number, reason: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new NotFoundException({
        code: "USER_NOT_FOUND",
        message: "用户不存在",
      });
    }
    const creditScore = Math.max(0, Math.min(100, user.creditScore + delta));

    const [updated] = await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: { creditScore } }),
      this.prisma.activity.updateMany({
        where: { hostId: id },
        data: { updatedAt: new Date() },
      }),
    ]);

    return { creditScore, reason, userId: updated.id };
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
