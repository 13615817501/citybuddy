import { Injectable } from "@nestjs/common";
import { Prisma, type ActivityCategory, type FeeMode } from "@prisma/client";
import {
  cityCodeOf,
  districtCodeOf,
  districtNameOf,
} from "../../common/geo/districts";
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
    // 行政区划编码在这里补（Repository 边界）——
    // 名字到编码的转换只在这里发生，各端不必各自实现一套。
    // 区域名统一归一成字典里的短名（「浦东新区」→「浦东」），
    // 免得同一批区因为写法不同被分成两组。
    const districtName = districtNameOf(dto.district);
    const districtCode = districtCodeOf(dto.district);

    return this.prisma.activity.create({
      data: {
        hostId,
        title: dto.title,
        coverUrl: dto.coverUrl ?? null,
        description: dto.description ?? "",
        category: dto.category.toUpperCase() as ActivityCategory,
        tags: dto.tags ?? [],
        city: dto.city,
        district: districtName,
        cityCode: cityCodeOf(dto.city) ?? cityCodeOf(districtName),
        districtCode,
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

  /**
   * 写入语义向量。
   *
   * `activities.embedding` 在 Prisma schema 里是 `Unsupported("vector(1024)")`，
   * Prisma Client 无法用 create/update 写入 Unsupported 字段，只能走 raw SQL。
   *
   * 向量以 pgvector 的字面量格式（`[0.1,0.2]`）作为**参数**传入，
   * 再用 `::vector` 转型 —— 不做字符串拼接，避免注入与转义问题。
   * `id` 同样要显式转型：Prisma 把 JS 字符串按 text 传参，
   * 直接比较会报 `operator does not exist: uuid = text`。
   * `updated_at` 同步刷新：列名是 `updated_at`（Prisma 侧 `updatedAt` @map）。
   */
  async updateEmbedding(id: string, vector: number[]): Promise<void> {
    const literal = toVectorLiteral(vector);
    await this.prisma.$executeRaw(
      Prisma.sql`
        UPDATE activities
        SET embedding = ${literal}::vector, updated_at = NOW()
        WHERE id = ${id}::uuid
      `,
    );
  }
}

/** 向量 → pgvector 字面量：`[0.1,0.2]`。 */
export function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

/** 带局长信息的活动行。 */
export type ActivityRow = Prisma.ActivityGetPayload<{
  include: { host: { select: { nickname: true; creditScore: true } } };
}>;
