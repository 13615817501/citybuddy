import { Injectable } from "@nestjs/common";
import type { ActivityCategory, FeeMode, Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { ActivityQueryDto, CreateActivityDto } from "./dto/activity.dto";

@Injectable()
export class ActivityRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findMany(
    query: ActivityQueryDto,
  ): Promise<{ rows: ActivityRow[]; total: number }> {
    const where: Prisma.ActivityWhereInput = {
      status: { in: ["OPEN", "FULL"] },
      ...(query.category
        ? { category: query.category.toUpperCase() as ActivityCategory }
        : {}),
      ...(query.city ? { city: query.city } : {}),
      ...(query.date
        ? {
            scheduledAt: {
              gte: new Date(`${query.date}T00:00:00.000Z`),
              lt: new Date(`${query.date}T23:59:59.999Z`),
            },
          }
        : {}),
      ...(query.keyword
        ? {
            OR: [
              { title: { contains: query.keyword, mode: "insensitive" } },
              { description: { contains: query.keyword, mode: "insensitive" } },
              { tags: { has: query.keyword } },
            ],
          }
        : {}),
    };

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.activity.findMany({
        where,
        include: { host: { select: { nickname: true, creditScore: true } } },
        orderBy: [{ scheduledAt: "asc" }, { createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.activity.count({ where }),
    ]);

    return { rows, total };
  }

  /** 兜底排序：按时间与距离，供 AI 降级路径使用。 */
  async findForFallback(
    query: ActivityQueryDto,
    take = 20,
  ): Promise<ActivityRow[]> {
    return this.prisma.activity.findMany({
      where: {
        status: { in: ["OPEN", "FULL"] },
        ...(query.city ? { city: query.city } : {}),
        ...(query.keyword
          ? {
              OR: [
                { title: { contains: query.keyword, mode: "insensitive" } },
                { tags: { has: query.keyword } },
              ],
            }
          : {}),
      },
      include: { host: { select: { nickname: true, creditScore: true } } },
      orderBy: [{ scheduledAt: "asc" }, { createdAt: "desc" }],
      take,
    });
  }

  async findById(id: string): Promise<ActivityRow | null> {
    return this.prisma.activity.findUnique({
      where: { id },
      include: { host: { select: { nickname: true, creditScore: true } } },
    });
  }

  async create(hostId: string, dto: CreateActivityDto): Promise<ActivityRow> {
    return this.prisma.activity.create({
      data: {
        hostId,
        title: dto.title,
        coverUrl: dto.coverUrl ?? null,
        description: dto.description ?? "",
        category: dto.category.toUpperCase() as ActivityCategory,
        tags: dto.tags ?? [],
        city: dto.city,
        district: dto.district ?? null,
        address: dto.address ?? null,
        latitude: dto.latitude,
        longitude: dto.longitude,
        scheduledAt: new Date(dto.scheduledAt),
        durationMinutes: dto.durationMinutes ?? 120,
        capacity: dto.capacity,
        feeMode: (dto.feeMode?.toUpperCase() ?? "FREE") as FeeMode,
        feeCents: dto.feeCents ?? null,
      },
      include: { host: { select: { nickname: true, creditScore: true } } },
    });
  }

  async cancel(id: string, reason?: string): Promise<ActivityRow> {
    return this.prisma.activity.update({
      where: { id },
      data: { status: "CANCELLED", cancelReason: reason ?? null },
      include: { host: { select: { nickname: true, creditScore: true } } },
    });
  }

  async incrementEnrolledCount(id: string, delta: number): Promise<void> {
    await this.prisma.activity.update({
      where: { id },
      data: { enrolledCount: { increment: delta } },
    });
  }
}

/** 带局长信息的活动行。 */
export type ActivityRow = Prisma.ActivityGetPayload<{
  include: { host: { select: { nickname: true; creditScore: true } } };
}>;
