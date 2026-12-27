import { Injectable } from "@nestjs/common";
import {
  Prisma,
  type ActivityCategory,
  type ActivityStatus,
  type FeeMode,
} from "@prisma/client";
import {
  cityCodeOf,
  districtCodeOf,
  districtCodeOfInCity,
  districtNameOf,
  districtNameOfInCity,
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
      // 已结束的活动不进广场列表。
      // 结束时刻是**落库的列**（ends_at = scheduled_at + duration_minutes），
      // 因为 Prisma 的 where 表达不了「列 + 列」；状态本身仍然不落库（读取时算）。
      endsAt: { gt: new Date() },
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
        include: {
          host: {
            select: { nickname: true, avatarUrl: true, creditScore: true },
          },
        },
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
      include: {
        host: {
          select: { nickname: true, avatarUrl: true, creditScore: true },
        },
      },
      orderBy: [{ scheduledAt: "asc" }, { createdAt: "desc" }],
      take,
    });
  }

  async findById(id: string): Promise<ActivityRow | null> {
    return this.prisma.activity.findUnique({
      where: { id },
      include: {
        host: {
          select: { nickname: true, avatarUrl: true, creditScore: true },
        },
      },
    });
  }

  /**
   * 我发起的活动 —— 按创建时间倒序。
   * 包含已结束的活动（「我发起的」展示全部历史）。
   *
   * ⚠️ **含已取消的活动**（2026-12-26 改，0019）——
   * 之前这里带 `status: { not: "CANCELLED" }` ⇒ **已取消的局从列表里凭空消失**：
   * 用户取消后那一瞬间前端是「就地更新状态、还看得见」，
   * 但**刷新一次**（或重进个人中心）这一行就**不见了** ⇒
   * 像是被系统删了，而实际上它是**被自己取消的**。
   * ⇒ 现在**保留**它，让列表显示「已取消」+ 给一个「重新发起」的出路
   * （C 端列表的动作位见 `pages/profile/index.vue`）。
   *
   * ⚠️ **只影响这一个列表** —— 本查询**只有一个调用方**（`hosted-by-me` 端点）；
   * 「成局次数」(`hostedCount`) 自己带 `status != 'CANCELLED'`，**口径不变**
   * （已取消的局本来就不算「成局」）。
   */
  async findHostedByMe(
    hostId: string,
  ): Promise<{ rows: ActivityRow[]; total: number }> {
    const where: Prisma.ActivityWhereInput = {
      hostId,
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.activity.findMany({
        where,
        include: {
          host: {
            select: { nickname: true, avatarUrl: true, creditScore: true },
          },
        },
        orderBy: [{ createdAt: "desc" }],
      }),
      this.prisma.activity.count({ where }),
    ]);
    return { rows, total };
  }

  /**
   * 记一条封面图上传 —— 用来日后校验「这个 key 是不是本次用户自己上传的」。
   *
   * ⚠️ **为什么需要这张表**：封面图的 key 是服务端生成的
   * （`activities/{yyyy}/{mm}/{uuid}.{ext}`），**格式里带不出归属** ——
   * uuid 是随机的，看不出是谁传的。要判断归属，必须另存一份映射。
   *
   * ⚠️ **为什么不把用户 id 编进 key**：那会改 key 的格式 →
   * 已有活动的 `cover_key` 全废、对象存储里的旧对象成了孤儿；
   * 而且 key 会出现在公开的 `coverUrl` 里 → 把用户 id 暴露在公开 URL 上。
   */
  async recordCoverUpload(coverKey: string, userId: string): Promise<void> {
    await this.prisma.coverUpload.create({ data: { coverKey, userId } });
  }

  /**
   * 这个封面图 key 是不是该用户上传的。
   *
   * ⚠️ **查无此 key 也返回 false** —— 也就是说，
   * **只有本次登录用户自己签发过的 key 才算数**。
   * 这样「把别人已上传的 key 挂到自己的活动上」这条路是堵死的。
   */
  async isCoverKeyOwnedBy(coverKey: string, userId: string): Promise<boolean> {
    const row = await this.prisma.coverUpload.findUnique({
      where: { coverKey },
      select: { userId: true },
    });
    return row?.userId === userId;
  }

  /**
   * 取某个活动的团长联系方式（**密文**），并同时判断请求者是不是该活动的报名者。
   *
   * ⚠️ **可见性判定在这一层做**，不是「上层拿到密文再判断」——
   * 密文一旦被取出来就出了这道门，判定必须与读取**在同一次查询里**。
   *
   * ⚠️ **已取消的报名不算**（`status != CANCELLED`）：
   * 取消报名的人可能已经不去、也可能跟团长有过节 —— 两种情况都不该继续看到联系方式。
   *
   * @returns 活动不存在 → `null`；存在但未报名 → `{ enrolled: false }`；
   *          已报名 → `{ enrolled: true, hostContactPhone }`（未填时为 `null`）
   */
  async findHostContactFor(
    activityId: string,
    userId: string,
  ): Promise<{
    enrolled: boolean;
    hostContactPhone: string | null;
  } | null> {
    const activity = await this.prisma.activity.findUnique({
      where: { id: activityId },
      select: { hostContactPhone: true },
    });
    if (!activity) return null;

    const enrollment = await this.prisma.enrollment.findFirst({
      where: { activityId, userId, status: { not: "CANCELLED" } },
      select: { id: true },
    });

    return {
      enrolled: enrollment !== null,
      hostContactPhone: activity.hostContactPhone,
    };
  }

  /**
   * 写入一个新活动。
   *
   * `cover` 里的 `key` 是**事实源**（对象存储的对象 key），
   * `url` 是由它派生出的公开地址（镜像列，换部署地址时读路径会现算，不依赖它）。
   */
  async create(
    hostId: string,
    dto: CreateActivityDto,
    cover: { key: string | null; url: string | null },
    /**
     * 团长联系方式 —— **密文**。
     *
     * ⚠️ 仓库层只见密文（与紧急联系人同一约定）：
     * 加密在 service 里做，仓库不碰明文、也不持有密钥。
     */
    encryptedHostContactPhone: string | null = null,
    /**
     * 官方标记与初始状态（0007c）—— **只有 B 端发布官方活动时会传**。
     *
     * 默认值就是 C 端发局的现有行为（非官方、直接 OPEN），
     * 所以 `ActivityService.create()` 的 C 端调用点一行都不用改。
     *
     * ⚠️ **草稿也是完整活动行**：`enrolledCount` 走 schema 默认 0、`endsAt` 照样
     * 按 `scheduledAt + durationMinutes` 算。不留 null —— 否则「草稿上线」时
     * 要补一堆字段，漏一个就是线上事故。
     */
    flags: { isOfficial?: boolean; status?: ActivityStatus } = {},
  ): Promise<ActivityRow> {
    // 行政区划编码在这里补（Repository 边界）——
    // 名字到编码的转换只在这里发生，各端不必各自实现一套。
    // 区域名统一归一成字典里的短名（「浦东新区」→「浦东」），
    // 免得同一批区因为写法不同被分成两组。
    //
    // ⚠️ **区名在「所选城市内」解析**（0012）：
    // 上海有「浦东滨江」「徐汇滨江」（地名），杭州有**行政区「滨江」（330108）**。
    // 若全局解析，「城市=上海 + 区域=滨江」会被记成**杭州滨江**，
    // 于是这条活动永远不会被上海用户看到（结构过滤要求城市与区域同时匹配）。
    // 城市解析不出来时（填了平台不支持的城市名）退回全局解析 ——
    // 那时已经没有「该城市的区」可言，保留区名总比丢掉强。
    const cityCode = cityCodeOf(dto.city);
    const districtName = cityCode
      ? districtNameOfInCity(dto.district, cityCode)
      : districtNameOf(dto.district);
    const districtCode = cityCode
      ? districtCodeOfInCity(dto.district, cityCode)
      : districtCodeOf(dto.district);

    const scheduledAt = new Date(dto.scheduledAt);
    const durationMinutes = dto.durationMinutes ?? 120;

    return this.prisma.activity.create({
      data: {
        hostId,
        title: dto.title,
        coverKey: cover.key,
        coverUrl: cover.url,
        description: dto.description ?? "",
        category: dto.category.toUpperCase() as ActivityCategory,
        tags: dto.tags ?? [],
        city: dto.city,
        district: districtName,
        cityCode: cityCode ?? cityCodeOf(districtName),
        districtCode,
        address: dto.address ?? null,
        // 场地设施说明 / 装备清单（可省略）—— 团长写的
        venueNotes: dto.venueNotes ?? null,
        equipmentNotes: dto.equipmentNotes ?? null,
        meetingFeature: dto.meetingFeature ?? null,
        // 团长联系方式 —— **密文**（service 加密后传进来，仓库不碰明文）
        hostContactPhone: encryptedHostContactPhone,
        latitude: dto.latitude ?? null,
        longitude: dto.longitude ?? null,
        scheduledAt,
        durationMinutes,
        // 结束时刻：开始时间 + 时长。**时刻落库、状态不落库** ——
        // 状态（进行中 / 已结束）仍然是在读取时拿它跟当前时间比出来的。
        endsAt: new Date(scheduledAt.getTime() + durationMinutes * 60_000),
        capacity: dto.capacity,
        feeMode: (dto.feeMode?.toUpperCase() ?? "FREE") as FeeMode,
        feeCents: dto.feeCents ?? null,
        // 官方标记与初始状态（0007c）—— 默认值就是 C 端发局的现有行为
        isOfficial: flags.isOfficial ?? false,
        status: flags.status ?? "OPEN",
      },
      include: {
        host: {
          select: { nickname: true, avatarUrl: true, creditScore: true },
        },
      },
    });
  }

  async cancel(id: string, reason?: string): Promise<ActivityRow> {
    return this.prisma.activity.update({
      where: { id },
      data: { status: "CANCELLED", cancelReason: reason ?? null },
      include: {
        host: {
          select: { nickname: true, avatarUrl: true, creditScore: true },
        },
      },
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

/** 带团长信息的活动行。 */
export type ActivityRow = Prisma.ActivityGetPayload<{
  include: {
    host: { select: { nickname: true; avatarUrl: true; creditScore: true } };
  };
}>;
