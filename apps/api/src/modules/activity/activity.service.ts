import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Activity } from "@citybuddy/shared";
import { ActivityRepository, type ActivityRow } from "./activity.repository";
import type {
  ActivityQueryDto,
  CancelActivityDto,
  CreateActivityDto,
} from "./dto/activity.dto";

/** 把 Prisma 行映射成跨端契约类型（snake_case → camelCase 只发生在这里）。 */
export function toActivity(row: ActivityRow): Activity {
  return {
    id: row.id,
    hostId: row.hostId,
    hostNickname: row.host.nickname,
    hostCreditScore: row.host.creditScore,
    isOfficial: row.isOfficial,
    title: row.title,
    coverUrl: row.coverUrl,
    description: row.description,
    category: row.category.toLowerCase() as Activity["category"],
    tags: row.tags,
    city: row.city,
    district: row.district,
    address: row.address,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    scheduledAt: row.scheduledAt.toISOString(),
    durationMinutes: row.durationMinutes,
    capacity: row.capacity,
    enrolledCount: row.enrolledCount,
    feeMode: row.feeMode.toLowerCase() as Activity["feeMode"],
    feeCents: row.feeCents,
    status: row.status.toLowerCase() as Activity["status"],
    aiSummary: row.aiSummary,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class ActivityService {
  constructor(private readonly repository: ActivityRepository) {}

  async list(
    query: ActivityQueryDto,
  ): Promise<{
    items: Activity[];
    page: number;
    pageSize: number;
    total: number;
  }> {
    const { rows, total } = await this.repository.findMany(query);
    return {
      items: rows.map(toActivity),
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 20,
      total,
    };
  }

  async detail(id: string): Promise<Activity> {
    const row = await this.repository.findById(id);
    if (!row) {
      throw new NotFoundException({
        code: "ACTIVITY_NOT_FOUND",
        message: "活动不存在或已下架",
      });
    }
    return toActivity(row);
  }

  async create(hostId: string, dto: CreateActivityDto): Promise<Activity> {
    if (new Date(dto.scheduledAt).getTime() <= Date.now()) {
      throw new BadRequestException({
        code: "ACTIVITY_ALREADY_STARTED",
        message: "活动开始时间必须晚于当前时间",
      });
    }
    if (dto.feeMode === "fixed" && (dto.feeCents ?? 0) <= 0) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "固定费用模式必须填写费用金额",
      });
    }

    const row = await this.repository.create(hostId, dto);
    return toActivity(row);
  }

  async cancel(
    id: string,
    hostId: string,
    _dto: CancelActivityDto,
  ): Promise<Activity> {
    const row = await this.repository.findById(id);
    if (!row) {
      throw new NotFoundException({
        code: "ACTIVITY_NOT_FOUND",
        message: "活动不存在",
      });
    }
    if (row.hostId !== hostId) {
      throw new ForbiddenException({
        code: "ROLE_REQUIRED",
        message: "只有发起人可以取消该活动",
      });
    }
    if (row.status === "CANCELLED" || row.status === "OFFLINE") {
      throw new BadRequestException({
        code: "ACTIVITY_CANCELLED",
        message: "活动已取消或已下架",
      });
    }

    const cancelled = await this.repository.cancel(id);
    return toActivity(cancelled);
  }
}
