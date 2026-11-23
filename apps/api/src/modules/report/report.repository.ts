import { Injectable } from "@nestjs/common";
import type { ReportTargetType, ReportStatus } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";

/**
 * 举报的存储。
 *
 * ⚠️ **`targetId` 与两列外键的关系**（design.md D2）：
 * `target_id` 是**不带外键**的多态指针（被举报对象可能是活动**也可能是用户**），
 * 真正的外键在 `target_activity_id` 与 `target_user_id` 两列上 ——
 * 各带各的级联删除。
 *
 * ⚠️ **那两条外键不是「多余的约束」**：在它们还在的时候，
 * 举报**用户**会必然违反「`target_id` 指向 activities」那个伪外键。
 */
@Injectable()
export class ReportRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** 被举报的活动是否存在。 */
  async activityExists(id: string): Promise<boolean> {
    const row = await this.prisma.activity.findUnique({
      where: { id },
      select: { id: true },
    });
    return row !== null;
  }

  /** 被举报的用户是否存在。 */
  async userExists(id: string): Promise<boolean> {
    const row = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true },
    });
    return row !== null;
  }

  /**
   * 写入一条举报。
   *
   * ⚠️ **按 `targetType` 写对应的那一列**：
   * 举报活动 → `target_activity_id`；举报用户 → `target_user_id`。
   * 两列各自带外键，所以「举报一个不存在的对象」在**数据库层**也会被挡住
   * （虽然 service 层已经先查过一次 —— 那是为了给出更好的错误信息）。
   */
  async create(data: {
    reporterId: string;
    targetType: ReportTargetType;
    targetId: string;
    targetActivityId: string | null;
    targetUserId: string | null;
    reason: string;
  }): Promise<ReportRow> {
    return this.prisma.report.create({
      data: {
        reporterId: data.reporterId,
        targetType: data.targetType,
        targetId: data.targetId,
        targetActivityId: data.targetActivityId,
        targetUserId: data.targetUserId,
        reason: data.reason,
        status: "PENDING" as ReportStatus,
      },
    });
  }
}

/** 举报行（Prisma payload）。 */
export type ReportRow = {
  id: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  targetActivityId: string | null;
  targetUserId: string | null;
  reason: string;
  status: ReportStatus;
  resolution: string | null;
  createdAt: Date;
  updatedAt: Date;
};
