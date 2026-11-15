import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";

/**
 * 报名记录与账号级紧急联系人的存储。
 *
 * ⚠️ **本层只搬运密文** —— `emergencyContactName` / `emergencyContactPhone`
 * 传进来时**已经是密文**。加解密在 `EmergencyContactService` 里做（design.md D6），
 * 这样「哪里加密」在代码里只有一处答案，也不会出现「某个调用点忘了加密」。
 */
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

  /**
   * 报名 + 占用名额 + 活动转 full + 写入账号级紧急联系人 —— **必须在同一事务内**。
   *
   * **为什么账号级紧急联系人也在这里写**：主规格 E2 说的是
   * 「报名时以本次填写为准更新已保存的紧急联系人」，而且它必须与报名记录
   * **原子地**生效 —— 报名被拒时，账号上已保存的紧急联系人**不能**被改动
   * （design.md D2 / 规格的「报名被拒时不改动已保存的紧急联系人」）。
   * 两处写入分开做就会出现「报名失败但联系人被改了」这种脏状态。
   */
  async enrollWithQuota(
    activityId: string,
    userId: string,
    data: {
      /** 密文 */
      emergencyContactName: string;
      /** 密文 */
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

      // 账号级紧急联系人：以本次填写为准（一行覆盖）。
      // 存的是**同一份密文** —— 两个域解出来是同一个值，不必再加密一次。
      await tx.userEmergencyContact.upsert({
        where: { userId },
        update: {
          name: data.emergencyContactName,
          phone: data.emergencyContactPhone,
        },
        create: {
          userId,
          name: data.emergencyContactName,
          phone: data.emergencyContactPhone,
        },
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
