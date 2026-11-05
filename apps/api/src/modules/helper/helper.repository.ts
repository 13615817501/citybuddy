import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { HelperSearchQueryDto } from './dto/helper-query.dto';

export interface HelperListItem {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  status: string;
  skills: string[];
  rating: number;
  ratingCount: number;
  distanceM: number | null;
}

/**
 * 数据访问层：所有 Prisma 查询集中在这里，Service 不直接碰 Prisma。
 */
@Injectable()
export class HelperRepository {
  constructor(private readonly prisma: PrismaService) {}

  async search(query: HelperSearchQueryDto): Promise<HelperListItem[]> {
    const skills = query.skills
      ? query.skills.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

    const rows = await this.prisma.helperProfile.findMany({
      where: {
        ...(query.status ? { user: { status: query.status.toUpperCase() } } : {}),
        ...(skills.length > 0 ? { skills: { hasSome: skills } } : {}),
        ...(query.latitude != null && query.longitude != null
          ? {
              latitude: { not: null },
              longitude: { not: null },
            }
          : {}),
      },
      include: { user: { select: { nickname: true, avatarUrl: true, status: true } } },
      take: query.pageSize ?? 20,
      skip: ((query.page ?? 1) - 1) * (query.pageSize ?? 20),
      orderBy: { rating: 'desc' },
    });

    return rows.map((row) => ({
      id: row.id,
      nickname: row.user.nickname,
      avatarUrl: row.user.avatarUrl,
      status: row.user.status.toLowerCase(),
      skills: row.skills,
      rating: Number(row.rating),
      ratingCount: row.ratingCount,
      distanceM:
        query.latitude != null && query.longitude != null && row.latitude != null
          ? haversineMeters(
              query.latitude,
              query.longitude,
              Number(row.latitude),
              Number(row.longitude ?? 0),
            )
          : null,
    }));
  }
}

/** 两点球面距离（米）。放在仓储层是因为它只服务于查询结果组装。 */
export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const EARTH_RADIUS_M = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a)));
}
