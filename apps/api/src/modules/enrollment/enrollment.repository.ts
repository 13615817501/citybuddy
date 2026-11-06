import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";

@Injectable()
export class EnrollmentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByActivityAndUser(
    activityId: string,
    userId: string,
  ): Promise<EnrollmentRow | null> {
    return this.prisma.enrollment.findUnique({
      where: { activityId_userId: { activityId, userId } },
      include: { user: { select: { nickname: true } } },
    });
  }

  async create(
    activityId: string,
    userId: string,
    data: {
      emergencyContactName: string;
      emergencyContactPhone: string;
      agreementAcceptedAt: Date;
      secretCode: string;
      secretCodeKind: "OUTFIT" | "ITEM" | "ACTION";
    },
  ): Promise<EnrollmentRow> {
    return this.prisma.enrollment.create({
      data: { activityId, userId, ...data },
      include: { user: { select: { nickname: true } } },
    });
  }

  /** 报名 + 占用名额 + 活动转 full —— 必须在同一事务内。 */
  async enrollWithQuota(
    activityId: string,
    userId: string,
    data: {
      emergencyContactName: string;
      emergencyContactPhone: string;
      agreementAcceptedAt: Date;
      secretCode: string;
      secretCodeKind: "OUTFIT" | "ITEM" | "ACTION";
    },
  ): Promise<{ enrollment: EnrollmentRow; enrolledCount: number }> {
    return this.prisma.$transaction(async (tx) => {
      const activity = await tx.activity.findUnique({
        where: { id: activityId },
        select: { capacity: true, enrolledCount: true, status: true },
      });
      if (!activity) {
        throw new Error("ACTIVITY_NOT_FOUND");
      }
      if (activity.enrolledCount >= activity.capacity) {
        throw new Error("ACTIVITY_FULL");
      }

      const enrollment = await tx.enrollment.create({
        data: { activityId, userId, ...data },
        include: { user: { select: { nickname: true } } },
      });

      const enrolledCount = activity.enrolledCount + 1;
      await tx.activity.update({
        where: { id: activityId },
        data: {
          enrolledCount,
          status: enrolledCount >= activity.capacity ? "FULL" : activity.status,
        },
      });

      return { enrollment, enrolledCount };
    });
  }

  async findById(id: string): Promise<EnrollmentRow | null> {
    return this.prisma.enrollment.findUnique({
      where: { id },
      include: { user: { select: { nickname: true } } },
    });
  }

  async listByUser(userId: string): Promise<EnrollmentRow[]> {
    return this.prisma.enrollment.findMany({
      where: { userId },
      include: { user: { select: { nickname: true } } },
      orderBy: { createdAt: "desc" },
    });
  }
}

export type EnrollmentRow = Prisma.EnrollmentGetPayload<{
  include: { user: { select: { nickname: true } } };
}>;
