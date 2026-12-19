import {
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { ActivityStatus } from "@prisma/client";
import type {
  Activity,
  AdminTrendPoint,
  AiDebugEvalSnapshot,
  AiDebugMatchLog,
  AiDebugRunResponse,
} from "@citybuddy/shared";
import { PrismaService } from "../../prisma/prisma.service";
import { DiscoveryService } from "../discovery/discovery.service";
import { AiServiceClient } from "../../common/ai/ai-service.client";
import { EmergencyContactService } from "../emergency-contact/emergency-contact.service";
import { CreditService } from "../activity-feedback/credit.service";
import { SensitiveWordLibraryService } from "../moderation/sensitive-word-library.service";
import { toDbCategory } from "../moderation/sensitive-words";
import { SecretCryptoService } from "../../common/crypto/secret-crypto.service";
import { maskPhone } from "../../common/crypto/phone-crypto";
import { ActivityService } from "../activity/activity.service";
import type {
  CopywritingRequestDto,
  CopywritingResponseDto,
  CoverUploadUrlRequestDto,
  CreateActivityDto,
} from "../activity/dto/activity.dto";
import {
  OfficialPublishStatusDto,
  type AdminCreateActivityDto,
  type OfficialActivityStatsDto,
  type OfficialHostDto,
} from "./dto/official-activity.dto";
import { readLatestEvalSnapshot, resolveEvalResultsDir } from "./eval-snapshot";

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emergencyContacts: EmergencyContactService,
    private readonly credit: CreditService,
    private readonly wordLibrary: SensitiveWordLibraryService,
    private readonly crypto: SecretCryptoService,
    /**
     * 官方活动发布**复用** C 端那条发布链路（0007c design.md D2）——
     * 校验 / 合规检测 / 封面归属 / 加密 / embedding 全部共用。
     * 刻意不在这里另写一份：复制一遍就是第二个事实源，
     * 以后改合规规则漏改一处就是「官方局绕过风控」。
     */
    private readonly activities: ActivityService,
    /**
     * 调试台试跑**复用** C 端的匹配链路（0010a design D1）——
     * `debugRun()` 走同一个私有 `match()`，只是不写日志、不占限流、不带用户上下文。
     * 刻意不在这里另写一份检索逻辑：复制一遍，调试台看到的就会和用户看到的漂移。
     */
    private readonly discovery: DiscoveryService,
    /**
     * AI 服务客户端 —— 只用来做**健康探测**（调试台的「AI 服务未连接」警告条）。
     */
    private readonly ai: AiServiceClient,
  ) {}

  // ---------------------------------------------------------- 看板

  /**
   * 运营看板 —— 当日指标（设计稿 B02 的 KPI 卡）+ 近 30 天趋势 + 品类分布（0011）。
   *
   * ⚠️ **AI 成功率与降级率不重复计数**：`matchLog.engine` 只有 `AI` / `FALLBACK`
   * 两个取值，而 `logMatch()` 里 `engine: degraded ? "FALLBACK" : "AI"` 与
   * `degraded` **恒等** → `engine = "AI"` 的记录一定 `degraded = false`，
   * `degraded = true` 的记录一定 `engine = "FALLBACK"`。
   * 两组**不重叠**，`total = aiSuccess + aiDegraded` 是对的。**别动它。**
   *
   * ⚠️ **设计稿里的「敏感拦截 N 次」没有落库**（被拦的活动压根不建行，
   * 也就没有可数的记录）→ **不返回该字段**，界面上那一项不显示。
   * 不编数字是硬规矩；真要这个数得先加一张拦截计数表。
   *
   * @param now 注入的时刻 —— 趋势的 30 天窗口要能对固定时刻断言
   *            （与 `startOfToday()` 的可注入理由同源）。
   */
  async dashboard(now: Date = new Date()) {
    const since = startOfToday(now);
    const yesterday = startOfYesterday(now);
    const weekStart = startOfWeek(now);
    const [
      dau,
      dauYesterday,
      publishedThisWeek,
      publishedToday,
      formedActivities,
      officialSeedCount,
      aiSuccess,
      aiDegraded,
      latencyAgg,
      creditAdjustments,
      pendingReports,
      trend,
      categoryDistribution,
    ] = await Promise.all([
      // ⚠️ **匿名匹配不算一个人** —— `groupBy(by: ["userId"])` 会把
      // `userId = null`（未登录用户）算成**一个**人。
      // 过滤掉 null 之后，groupBy 的行数就是「今日有匹配行为的**用户**数」。
      this.prisma.matchLog
        .groupBy({
          by: ["userId"],
          where: { userId: { not: null }, createdAt: { gte: since } },
        })
        .then((rows) => rows.length),
      // 昨日同期（环比用）—— 窗口是「昨天一整天」，不是「昨天的同一时刻」
      this.prisma.matchLog
        .groupBy({
          by: ["userId"],
          where: {
            userId: { not: null },
            createdAt: { gte: yesterday, lt: since },
          },
        })
        .then((rows) => rows.length),
      // 本周发布量（设计稿 B02 的 KPI 卡口径）—— **同时就是成局率的分母**，
      // 不再单发一条 where 一模一样的 count（省一次 DB 往返）
      this.prisma.activity.count({ where: { createdAt: { gte: weekStart } } }),
      // 今日发布量（规格里的指标）
      this.prisma.activity.count({ where: { createdAt: { gte: since } } }),
      // 成局率：报名人数 ≥3 的活动（设计稿「成局率 (≥3人)」）
      this.prisma.activity.count({
        where: { createdAt: { gte: weekStart }, enrolledCount: { gte: 3 } },
      }),
      // 官方种子局数（设计稿 KPI 卡右下）
      this.prisma.activity.count({
        where: { createdAt: { gte: weekStart }, isOfficial: true },
      }),
      this.prisma.matchLog.count({
        where: { engine: "AI", createdAt: { gte: since } },
      }),
      this.prisma.matchLog.count({
        where: { degraded: true, createdAt: { gte: since } },
      }),
      // 平均延迟 —— matchLog.latencyMs 的均值（设计稿「平均延迟 820ms」）
      this.prisma.matchLog.aggregate({
        where: { createdAt: { gte: since } },
        _avg: { latencyMs: true },
      }),
      // 信用纠偏单数（设计稿「信用纠偏 7单」）
      this.prisma.creditAdjustment.count({
        where: { createdAt: { gte: since }, revokedAt: null },
      }),
      this.prisma.report.count({ where: { status: "PENDING" } }),
      // 近 30 天趋势（0011）—— **恒 30 项**，无数据的日期由后端补 0
      this.buildTrend(now),
      // 品类分布（0011）—— **全量活动**按品类分组，各项之和 = 活动总数
      this.prisma.activity
        .groupBy({
          by: ["category"],
          _count: { _all: true },
        })
        .then((rows) =>
          rows.map((row) => ({
            category: row.category,
            count: row._count._all,
          })),
        ),
    ]);

    const total = aiSuccess + aiDegraded;
    return {
      dau,
      dauYesterday,
      publishedThisWeek,
      // 成局率 = 本周成局活动 / 本周发布活动（分母为 0 时给 0，不给 NaN）
      formedRate:
        publishedThisWeek === 0
          ? 0
          : Math.round((formedActivities / publishedThisWeek) * 1000) / 10,
      officialSeedCount,
      avgLatencyMs: Math.round(latencyAgg._avg.latencyMs ?? 0),
      creditAdjustments,
      publishedToday,
      aiMatchSuccessRate:
        total === 0 ? 0 : Math.round((aiSuccess / total) * 100),
      aiDegradeRate: total === 0 ? 0 : Math.round((aiDegraded / total) * 100),
      pendingReports,
      trend,
      categoryDistribution,
    };
  }

  /**
   * 近 30 天按日趋势（0011）—— **恒 30 项**，缺的日子补 0。
   *
   * ⚠️ **日界是东八区**（与看板既有「今日」同一套日界，`startOfToday()`）——
   * CI 在 UTC、本地在 UTC+8，同一份代码在两个环境里「30 天」必须是同一个意思。
   *
   * ⚠️ **补零在后端**：契约保证恒 30 项，前端只管渲染。
   * 两端各补一遍迟早不一致（前端按本地时区补，后端按 UTC 补 → 差一天）。
   *
   * ⚠️ **匿名匹配不算一个人** —— 与 DAU 同一口径（`userId = null` 排除）。
   *
   * ⚠️ **内存归并**（design.md D5）：MVP 量级下 matchLog 只有千行级，
   * 一次 `findMany` 拉 30 天窗口再按日归并最简单也最好测；
   * 行数上万后要退化成 30 次 `groupBy` 或 SQL `date_trunc`（见 D5 备选）。
   */
  private async buildTrend(now: Date): Promise<AdminTrendPoint[]> {
    const today = startOfToday(now);
    const windowStart = new Date(today.getTime() - (TREND_DAYS - 1) * DAY_MS);
    const [matchLogs, activities] = await Promise.all([
      this.prisma.matchLog.findMany({
        where: { createdAt: { gte: windowStart } },
        select: { createdAt: true, userId: true },
      }),
      this.prisma.activity.findMany({
        where: { createdAt: { gte: windowStart } },
        select: { createdAt: true },
      }),
    ]);

    // 每天一个「当天匹配过的用户集合」（去重）
    const usersByDay = new Map<string, Set<string>>();
    for (const row of matchLogs) {
      if (!row.userId) continue;
      const key = dayKey(row.createdAt);
      const bucket = usersByDay.get(key);
      if (bucket) bucket.add(row.userId);
      else usersByDay.set(key, new Set([row.userId]));
    }
    // 每天一个「当天发布的活动数」
    const publishedByDay = new Map<string, number>();
    for (const row of activities) {
      const key = dayKey(row.createdAt);
      publishedByDay.set(key, (publishedByDay.get(key) ?? 0) + 1);
    }

    return Array.from({ length: TREND_DAYS }, (_, i) => {
      const date = new Date(windowStart.getTime() + i * DAY_MS);
      const key = dayKey(date);
      return {
        date: key,
        matchUsers: usersByDay.get(key)?.size ?? 0,
        publishedActivities: publishedByDay.get(key) ?? 0,
      };
    });
  }

  // ---------------------------------------------------------- 活动审核与风控

  /**
   * 活动审核列表。
   *
   * @param status     活动状态筛选（大小写都收）；不合法的值直接 422
   * @param isOfficial 只看官方局 / 只看非官方局；不传 = 全部（0007c）
   */
  /**
   * 活动列表 —— **强制分页**（`frontend-ui-conventions.md`「列表分页与摘要预览规范」）。
   *
   * ⚠️ **此前是 `take: 100` 一次性拉** —— 那不是分页：总数算不出来、
   * 超过 100 条就静默截断（运营以为看到了全部）。
   *
   * ⚠️ **返回结构从裸数组变成 `{ list, total }`** —— 破坏性变更。
   * 原因：没有 `total` 就渲染不出分页器（「共 N 条」是分页器的必备信息）。
   */
  async listActivities(
    status?: string,
    isOfficial?: boolean,
    page = 1,
    pageSize = 20,
  ): Promise<{ list: unknown[]; total: number }> {
    const dbStatus = toDbActivityStatus(status);
    const where = {
      ...(dbStatus ? { status: dbStatus } : {}),
      ...(isOfficial === undefined ? {} : { isOfficial }),
    };
    const [list, total] = await Promise.all([
      this.prisma.activity.findMany({
        where,
        include: {
          host: {
            select: {
              id: true,
              nickname: true,
              creditScore: true,
              avatarUrl: true,
              isOfficialHost: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.activity.count({ where }),
    ]);
    return { list, total };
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

  /**
   * **恢复上架**（0010a）—— 把被强制下架的活动放回「报名中」。
   *
   * ⚠️ **只允许从 OFFLINE 恢复** —— 其它状态（草稿 / 已结束 / 已取消）
   * 不是「被下架」，不该被这个端点改动（那是别的业务语义）。
   * 非 OFFLINE 就 422 `VALIDATION_ERROR`，避免运营误操作把已结束的活动复活。
   *
   * ⚠️ 恢复时**清掉下架原因** —— 原因属于「已下架」这件事，
   * 恢复后它就不该还挂在那儿。
   *
   * ⚠️ **不复核合规** —— 这是「误下架的纠错」，不是「重新发布」：
   * 重新发布要走 C 端发局那条完整链路（合规检测、封面归属…）。
   * 若内容本身违规，运营应走下架而不是恢复。
   */
  async restoreActivity(id: string) {
    const activity = await this.prisma.activity.findUnique({ where: { id } });
    if (!activity) {
      throw new NotFoundException({
        code: "ACTIVITY_NOT_FOUND",
        message: "活动不存在",
      });
    }
    if (activity.status !== "OFFLINE") {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: "只有「已强制下架」的活动可以恢复上架",
      });
    }
    return this.prisma.activity.update({
      where: { id },
      data: { status: "OPEN", offlineReason: null },
    });
  }

  // ---------------------------------------------------------- 官方活动发布（0007c）

  /**
   * 官方发布身份列表 —— B 端发布页那个身份选择器的数据源。
   *
   * ⚠️ **排除已封禁的身份**：封禁是运营自己的操作，封了就不该还能用它发包
   * （规格：「被封禁的官方身份 SHALL NOT 出现在可选列表中」）。
   *
   * ⚠️ **可能返回空数组** —— 那是「没有可用官方身份」的真实状态，不是错误。
   * 前端据此进入空态并禁用发布，而不是补几张假身份卡凑数。
   */
  async listOfficialHosts(): Promise<OfficialHostDto[]> {
    const rows = await this.prisma.user.findMany({
      where: { isOfficialHost: true, status: { not: "BANNED" } },
      select: {
        id: true,
        nickname: true,
        avatarUrl: true,
        creditScore: true,
        // 「已发 N 局」—— 该身份**曾上线**的官方局计数（草稿不算发过）。
        // B04 身份卡的副标题用它在身份之间做区分；信用分退到角标。
        _count: {
          select: {
            hostedActivities: {
              where: { isOfficial: true, status: { not: "DRAFT" } },
            },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    return rows.map((row) => ({
      id: row.id,
      nickname: row.nickname,
      avatarUrl: row.avatarUrl ?? null,
      creditScore: row.creditScore,
      publishedOfficialCount: row._count.hostedActivities,
    }));
  }

  /**
   * 发布官方活动。
   *
   * ⚠️ **`isOfficial` 由这里强制写入，不接受调用方指定** ——
   * 这个端点的权限模型是按「官方」设计的，开一个「运营可以发非官方局」的口子没有意义。
   *
   * ⚠️ **发布身份必须是登记过的官方身份**（`users.is_official_host`）。
   * 这一条是本轮的核心约束：改之前，官方徽章纯凭一个布尔值发放，
   * 而那条种子局的 host 是普通用户「阿强」—— 库里他和任何人没有区别。
   *
   * ⚠️ **合规检测不豁免**：官方局一样展示给 C 端用户，运营账号被盗或误粘贴
   * 引流文案的后果比用户发局更严重（平台自己在发违规内容，还带官方徽章）。
   * 复用 `ActivityService.create()` 就天然继承了全套检测。
   *
   * @param operatorId 当前登录的运营账号 —— 封面图归属校验的主体（design.md D3）
   */
  async createOfficialActivity(
    operatorId: string,
    dto: AdminCreateActivityDto,
  ): Promise<Activity> {
    const host = await this.prisma.user.findUnique({
      where: { id: dto.hostId },
      select: { id: true, isOfficialHost: true, status: true },
    });
    if (!host || !host.isOfficialHost || host.status === "BANNED") {
      throw new UnprocessableEntityException({
        code: "HOST_NOT_OFFICIAL",
        message: "发布身份不是平台登记的官方身份",
      });
    }

    // `hostId` / `status` 是 B 端专属字段，不属于 C 端的发局请求体 ——
    // 剥掉再交给共用的 create()，避免它被当成活动字段落库。
    const { hostId, status, ...createDto } = dto;

    return this.activities.create(hostId, createDto as CreateActivityDto, {
      coverOwnerId: operatorId,
      isOfficial: true,
      status: status ?? OfficialPublishStatusDto.OPEN,
    });
  }

  /**
   * 草稿上线。
   *
   * ⚠️ **要重新校验开始时间** —— 草稿可能存了好几天，存的时候合法、上线时已经过期。
   * 沿用发局的 `ACTIVITY_ALREADY_STARTED` 口径，前端不必为它写第二套话术。
   *
   * ⚠️ 上线后状态是 `OPEN` 而不是 `FULL`：草稿的 `enrolledCount` 恒为 0
   * （没人能报名一个 C 端查不到的活动），所以不可能已满员。
   */
  async publishOfficialActivity(id: string) {
    const activity = await this.prisma.activity.findUnique({ where: { id } });
    if (!activity) {
      throw new NotFoundException({
        code: "ACTIVITY_NOT_FOUND",
        message: "活动不存在",
      });
    }
    if (activity.status !== "DRAFT") {
      throw new UnprocessableEntityException({
        code: "ACTIVITY_NOT_DRAFT",
        message: "该活动不是草稿，不能再次发布上线",
      });
    }
    if (activity.scheduledAt.getTime() <= Date.now()) {
      throw new UnprocessableEntityException({
        code: "ACTIVITY_ALREADY_STARTED",
        message: "活动开始时间必须晚于当前时间",
      });
    }
    return this.prisma.activity.update({
      where: { id },
      data: { status: "OPEN" },
    });
  }

  /**
   * 官方活动的封面图上传地址。
   *
   * ⚠️ **归属登记到运营账号，不是官方身份**（design.md D3）——
   * `cover_uploads` 记的语义是「谁签发的这个 key」。上传的人是运营，
   * 活动的主人是官方身份，两者不是同一行。护栏强度不变：
   * A 运营签发的 key 由 B 运营发布 → 422。
   */
  async officialCoverUploadUrl(
    operatorId: string,
    dto: CoverUploadUrlRequestDto,
  ) {
    return this.activities.createCoverUploadUrl(operatorId, dto);
  }

  /**
   * 官方活动的 AI 帮写 —— **转调**同一个 service。
   *
   * ⚠️ 返回形状原样透传（含 `engine` 与 `degraded`）：帮写失败时返回的是
   * **运营自己填的内容**，前端据 `degraded` 提示「生成失败」，
   * 而不是把回显当成生成结果展示。
   */
  async officialCopywriting(
    dto: CopywritingRequestDto,
  ): Promise<CopywritingResponseDto> {
    return this.activities.copywriting(dto);
  }

  /**
   * 官方种子池统计 —— **只有两项**。
   *
   * ⚠️ 设计稿右栏另外三项（平均满员耗时 / 带动真实新用户 / 成局转化健康度）
   * **库里算不出来**：没有满员时刻（`enrolled_count` 只有当前值、没有变更历史）、
   * 没有注册来源归因链路、没有目标值配置 → 不返回，界面也不显示。
   * 不编数字是硬规矩。
   *
   * ⚠️ **日界复用 `startOfToday()`**（东八区），不重写一份 ——
   * 0007 4.2 在这上面栽过：`Date.UTC(y,m,d)` 是 UTC 零点，
   * 还得再减 8 小时偏移才是东八区零点的真实 UTC 时刻。
   */
  async officialActivityStats(): Promise<OfficialActivityStatsDto> {
    const now = new Date();
    const since = startOfToday(now);
    // 「进行中」的统一 where —— 四个数里有两个要复用它（ongoing / full）
    const ongoingWhere = {
      isOfficial: true,
      status: { in: ["OPEN", "FULL"] as ActivityStatus[] },
      endsAt: { gt: now },
    };
    const [ongoingOfficial, todayNewOfficial, draftOfficial, fullOfficial] =
      await Promise.all([
        // 「进行中」= 可报名且尚未结束 —— 与 C 端广场列表同一口径
        // （`activity.repository.ts` 的 `status IN (OPEN, FULL) AND ends_at > now`）
        this.prisma.activity.count({ where: ongoingWhere }),
        this.prisma.activity.count({
          where: { isOfficial: true, createdAt: { gte: since } },
        }),
        this.prisma.activity.count({
          where: { isOfficial: true, status: "DRAFT" },
        }),
        this.prisma.activity.count({
          where: { ...ongoingWhere, status: "FULL" as ActivityStatus },
        }),
      ]);
    return { ongoingOfficial, todayNewOfficial, draftOfficial, fullOfficial };
  }

  // ---------------------------------------------------------- 用户管理

  /**
   * 用户统计（0011）—— 用户页顶部那两张卡的数据源。
   *
   * ⚠️ **`averageCreditScore` 是 `users.credit_score` 列的均值**
   * —— 那是**自动算分**的值。人工纠偏（`credit_adjustments`）是
   * 「绝对值 + 有效期」的逐条覆盖，不参与聚合：它落在另一张表里，
   * 要算进均值就得把每个用户的有效分拉出来逐条算（MVP 量级下没必要）。
   * → 这里的口径是「**系统自动算出的信用分**均值」，不是「运营看到的有效分均值」。
   *
   * ⚠️ **空库返回 `null` 而不是 0** —— `null` 表示「还没有用户、算不出平均分」，
   * `0` 表示「平均分真的是 0」。前端据此显示无数据占位（契约里 null ≠ 0）。
   */
  async userStats(): Promise<{
    totalUsers: number;
    averageCreditScore: number | null;
  }> {
    const [totalUsers, credit] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.aggregate({ _avg: { creditScore: true } }),
    ]);
    return {
      totalUsers,
      averageCreditScore: credit._avg.creditScore ?? null,
    };
  }

  /**
   * 用户列表 —— **分页** + **手机号是掩码**（`138****8000`）。
   *
   * ⚠️ **不能返回密文**：运营看到的是一串 base64 乱码，认不出人。
   * ⚠️ **也不返回明文**：掩码够用来认人（前三位 + 后四位），不必给全。
   *
   * ⚠️ **返回的是 `{ list, total }`，不是裸数组** —— 列表页必须分页
   * （全量拉 500 条再前端切，既慢又拿不到「总数」）。
   */
  async listUsers(keyword?: string, page = 1, pageSize = 20) {
    const trimmed = keyword?.trim();
    const where = trimmed ? this.userSearchFilter(trimmed) : {};
    // ⚠️ 参数兜底 —— 查询串是用户可控的，脏值不能让接口 500。
    const safePage = Math.max(1, Math.floor(page) || 1);
    const safePageSize = Math.min(100, Math.max(1, Math.floor(pageSize) || 20));

    const [total, users] = await Promise.all([
      // ⚠️ **total 用同一份 where** —— 过滤后的总数，不是全表条数
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          nickname: true,
          phone: true,
          creditScore: true,
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        skip: (safePage - 1) * safePageSize,
        take: safePageSize,
      }),
    ]);
    // 展示**有效信用分** —— 人工纠偏有效期内是调整值
    // （与活动详情、个人中心、检索排序同一口径）
    const credits = await this.credit.effectiveScores(
      users.map((user) => user.id),
    );
    return {
      list: users.map((user) => ({
        ...user,
        // ⚠️ **掩码后返回** —— 别把密文透出去
        phone: this.maskedPhone(user.phone),
        creditScore: credits.get(user.id) ?? user.creditScore,
      })),
      total,
    };
  }

  /**
   * 用户搜索条件。
   *
   * ⚠️ **手机号只能精确匹配，不能 `contains`** ——
   * `users.phone` 存的是**密文**，每次加密的密文都不同（随机 IV），
   * `contains` 永远匹配不上任何明文。能对上的是**摘要**。
   *
   * → 关键词是**完整手机号**时按摘要精确匹配；否则只搜昵称。
   */
  private userSearchFilter(keyword: string) {
    const byNickname = { nickname: { contains: keyword } };
    if (!/^1[3-9]\d{9}$/.test(keyword)) {
      return { OR: [byNickname] };
    }
    return {
      OR: [byNickname, { phoneHash: this.crypto.hashPhone(keyword) }],
    };
  }

  /**
   * 手机号掩码 —— 解不开时（密钥轮换）退化成 `-`，**不让整个列表挂掉**。
   *
   * ⚠️ **形态只有两种**（用户 2026-12-18 指出过「有的 `****`、有的 `-` 的无规则混用」）：
   * - 有手机号 → `138****8000`（掩码）
   * - 没有手机号（微信登录）/ 解不开（密钥轮换）→ `-`
   *
   * 掩码器对异常输入会退化成 `****` / `—`，那两种形态跟「无手机号 = `-`」
   * 混在一起，运营会以为「有的号打了码、有的没打」—— 这里统一收口成 `-`，
   * 解密失败另有服务端告警日志兜底（那是运维事件，不是用户事件）。
   */
  private maskedPhone(cipher: string | null): string {
    if (!cipher) return "-";
    try {
      const masked = maskPhone(this.crypto.decryptPhone(cipher));
      return /^\d{3}\*{4}\d{4}$/.test(masked) ? masked : "-";
    } catch {
      // 解不开是**运维事件**（要轮换密钥），不是用户事件 →
      // 降级成「-」，不让接口 500
      this.logger.warn("admin.phone-mask-failed");
      return "-";
    }
  }

  /**
   * 用户详情 —— **基础信息 + 信用纠偏记录**（运营台「事后追溯」用）。
   *
   * ⚠️ **只读**：这个端点不改任何东西（纠偏走 `POST users/:id/credit-score`）。
   *
   * ⚠️ **手机号仍然是掩码** —— 完整手机号要单独权限 + 审计，本期不给。
   *
   * ⚠️ **详情按需取**：列表接口**不**返回纠偏历史（列表要分页，
   * 不能拖着几十条记录跑）；打开抽屉时再按用户取。
   *
   * ⚠️ **过期与撤销的记录不删** —— 运营要能回答「这个分为什么是这样、
   * 谁改的、什么时候失效的」，靠的就是这些行。
   */
  async userDetail(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        nickname: true,
        phone: true,
        status: true,
        createdAt: true,
      },
    });
    if (!user) {
      throw new NotFoundException({
        code: "USER_NOT_FOUND",
        message: "用户不存在",
      });
    }

    const [adjustments, manualRecords, effective, auto] = await Promise.all([
      this.prisma.creditAdjustment.findMany({
        where: { userId: id },
        include: { operator: { select: { id: true, nickname: true } } },
        orderBy: { createdAt: "desc" },
      }),
      /**
       * 人工变动记录 —— 拿「调整前分数」。
       *
       * ⚠️ **靠 `createdAt` 对齐**：纠偏时调整与变动记录在**同一个事务**里写入，
       * PostgreSQL 的 `now()` 在事务内是同一个值 → 两行的 `created_at` 完全相同。
       * （对不上的记录就当「没有调整前分数」，返回 `null`，不猜。）
       */
      this.prisma.creditRecord.findMany({
        where: { userId: id, source: "MANUAL" },
        select: { scoreBefore: true, createdAt: true },
      }),
      this.credit.effectiveScore(id),
      this.credit.computeAutoScore(id),
    ]);

    const beforeByTimestamp = new Map(
      manualRecords.map((row) => [row.createdAt.getTime(), row.scoreBefore]),
    );
    const now = Date.now();

    return {
      id: user.id,
      nickname: user.nickname,
      // ⚠️ **掩码后返回**（与列表同一个口径）
      phone: this.maskedPhone(user.phone),
      status: user.status,
      createdAt: user.createdAt.toISOString(),
      creditScore: effective,
      autoCreditScore: auto,
      adjustments: adjustments.map((adjustment) => {
        const revoked = adjustment.revokedAt !== null;
        const expired = adjustment.expiresAt.getTime() <= now;
        return {
          id: adjustment.id,
          createdAt: adjustment.createdAt.toISOString(),
          score: adjustment.score,
          scoreBefore:
            beforeByTimestamp.get(adjustment.createdAt.getTime()) ?? null,
          // 人工纠偏是**绝对值** —— 调整后的分就是它本身
          scoreAfter: adjustment.score,
          reason: adjustment.reason,
          expiresAt: adjustment.expiresAt.toISOString(),
          revokedAt: adjustment.revokedAt
            ? adjustment.revokedAt.toISOString()
            : null,
          effective: !revoked && !expired,
          status: revoked ? "REVOKED" : expired ? "EXPIRED" : "ACTIVE",
          operator: {
            id: adjustment.operator.id,
            nickname: adjustment.operator.nickname,
          },
        };
      }),
    };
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
      // ⚠️ **只回这几个字段** —— 整个 user 行里还有 `passwordHash` / `phoneHash`，
      // 那两个不该出现在任何响应里。
      select: { id: true, nickname: true, status: true, bannedUntil: true },
    });
  }

  /**
   * 解封 —— `BANNED` → `ACTIVE`。
   *
   * ⚠️ **必须把 `bannedUntil` 清空**：留着它的话，
   * 令牌校验（`jwt.strategy.ts`）会继续按「封禁中」处理这个账号。
   *
   * ⚠️ **解封后鉴权、登录、报名、发局自动恢复** ——
   * 那几条链路都靠「每次请求重读用户状态」判定（`jwt.strategy.ts`），
   * 状态一改就恢复，不需要额外的「解除封禁」动作。
   */
  async unbanUser(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new NotFoundException({
        code: "USER_NOT_FOUND",
        message: "用户不存在",
      });
    }
    return this.prisma.user.update({
      where: { id },
      data: { status: "ACTIVE", bannedUntil: null },
      select: { id: true, nickname: true, status: true, bannedUntil: true },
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

  /**
   * 新增（或重新启用）敏感词。
   *
   * ⚠️ upsert 的 `update` 分支带 `enabled: true` —— **重新新增即恢复启用**，
   * 语义正好（停用了的词再提交一次就回来）。
   *
   * ⚠️ **写完必须清缓存** —— 否则「停用立刻生效」的规格要等 TTL 才成立。
   */
  async addSensitiveWord(word: string, category: string) {
    // ⚠️ 运营传入的是**小写**分类（与 shared 契约一致），库里存**大写**枚举 ——
    // 走 `toDbCategory` 显式转换，别用 `as never` 糊过去。
    const dbCategory = toDbCategory(category);
    if (!dbCategory) {
      throw new UnprocessableEntityException({
        code: "VALIDATION_ERROR",
        message: `敏感词分类不合法：${category}`,
      });
    }
    const result = await this.prisma.sensitiveWord.upsert({
      where: { word },
      update: { category: dbCategory as never, enabled: true },
      create: { word, category: dbCategory as never },
    });
    this.wordLibrary.invalidate();
    return result;
  }

  /**
   * 停用 / 启用敏感词（**软禁用**）。
   *
   * ⚠️ **软禁用而不是物理删除** —— 运营手滑删错一个词就没了；
   * 停用可逆（再提交一次「新增」就恢复）。
   *
   * ⚠️ `enabled` 字段**本来就在表里** —— 不需要迁移。
   */
  async setSensitiveWordEnabled(id: string, enabled: boolean) {
    const existing = await this.prisma.sensitiveWord.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException({
        code: "SENSITIVE_WORD_NOT_FOUND",
        message: "敏感词不存在",
      });
    }
    const result = await this.prisma.sensitiveWord.update({
      where: { id },
      data: { enabled },
    });
    this.wordLibrary.invalidate();
    return result;
  }

  // ---------------------------------------------------------- AI 调试台

  async aiDebug(query: string) {
    return this.prisma.matchLog.findMany({
      where: { query: { contains: query } },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
  }

  /**
   * 匹配记录的**分页查询**（0010a 历史抽屉用）。
   *
   * ⚠️ **分页在数据库里做**（`skip`/`take`），不是把全量拉回来在内存里切 ——
   * 匹配记录会一直增长，全量拉会随时间变慢。
   *
   * ⚠️ **同一个 query 只留最新的一条**（用户 2026-12-10 指令：
   * 「过滤掉完全重复的 Query」）。e2e 与 smoke 会把**同一句 query**反复打，
   * 库里于是堆着几十条一模一样的记录 —— 运营翻历史时满屏重复，没法看。
   *
   * 做法：**按 query 分组，每组取最新一条**（`distinct: ["query"]` + 按
   * `createdAt` 排序）。Prisma 的 `distinct` 是**数据库层**去重（不是内存），
   * 所以分页依然发生在数据库。
   *
   * ⚠️ **不删库里的记录** —— 那是审计记录，删了就丢了「这个 query 被问了几次」。
   * 只在查询时折叠。
   */
  async aiDebugHistory(
    query: string,
    page: number,
    pageSize: number,
  ): Promise<{ items: AiDebugMatchLog[]; total: number }> {
    const where = query ? { query: { contains: query } } : undefined;
    const [items, total] = await Promise.all([
      this.prisma.matchLog.findMany({
        where,
        // ⚠️ `distinct` + `orderBy` 组合下，Prisma 在**数据库层**去重，
        // 保留的是按 `createdAt desc` 排序后的每组第一条（即最新那条）。
        distinct: ["query"],
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      // ⚠️ `count` **不支持 `distinct`** —— 总数得自己数。
      // 用 `groupBy` 按 query 分组，组数就是去重后的总条数。
      this.prisma.matchLog
        .groupBy({
          by: ["query"],
          where,
          _count: { _all: true },
        })
        .then((groups) => groups.length),
    ]);
    return {
      items: items.map((row) => ({
        id: row.id,
        query: row.query,
        degraded: row.degraded,
        latencyMs: row.latencyMs,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
    };
  }

  /**
   * AI 微服务**是否连通**（0010a 顶部警告条用）。
   *
   * ⚠️ **只做健康探测，不发业务请求** —— 打 `/health` 而不是
   * `/discovery/intent`：探测不该产生模型调用、不该花钱。
   *
   * 连不上就返回 `false`，前端据此显示「当前为纯结构化检索」——
   * **这是真实状态**，不是猜的。
   */
  async aiDebugAiStatus(): Promise<{ available: boolean }> {
    return { available: await this.ai.isAvailable() };
  }

  /**
   * 调试台**试跑**（0010a）—— 输入一句自然语言，跑与用户匹配同一条链路。
   *
   * 不写 `match_logs`、不消耗 C 端限流额度、不带运营账号的用户上下文。
   */
  async aiDebugRun(query: string, limit = 10): Promise<AiDebugRunResponse> {
    return this.discovery.debugRun(query, limit);
  }

  /**
   * 调试台的检索评测快照 —— 读 `evals/results/` 里最新的一份。
   *
   * 读不到返回 `null`（前端整块不显示），**不抛错** —— 部署镜像里没有 `evals/`
   * 是正常情况，不该让整个调试台不可用。
   */
  aiDebugEval(): AiDebugEvalSnapshot | null {
    const dir = resolveEvalResultsDir();
    if (!dir) return null;
    return readLatestEvalSnapshot(dir);
  }
}

/**
 * 活动状态：契约里的小写值 / B 端传来的大写值 → Prisma 枚举。
 *
 * ⚠️ **替掉原来的 `status.toUpperCase() as never`** —— `as never` 会让任何字符串
 * 都通过编译，非法值静默变成一个匹配不到任何行的查询（看起来像「没有数据」，
 * 实际上是筛选条件写错了）。0007 3.4 在敏感词分类上修过同一个问题，这是漏网的那处。
 */
const ACTIVITY_STATUS_MAP: Record<string, ActivityStatus> = {
  draft: "DRAFT",
  open: "OPEN",
  full: "FULL",
  ongoing: "ONGOING",
  completed: "COMPLETED",
  cancelled: "CANCELLED",
  offline: "OFFLINE",
};

/** 空值 = 不筛选；非法值 = 422 并把可选值列出来（不静默返回空列表）。 */
export function toDbActivityStatus(value?: string): ActivityStatus | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const mapped = ACTIVITY_STATUS_MAP[trimmed.toLowerCase()];
  if (!mapped) {
    throw new UnprocessableEntityException({
      code: "VALIDATION_ERROR",
      message: `活动状态不合法：${trimmed}（可选：${Object.keys(
        ACTIVITY_STATUS_MAP,
      ).join("、")}）`,
    });
  }
  return mapped;
}

/**
 * 趋势图的窗口长度（0011）—— 近 30 天，**含当日**。
 *
 * ⚠️ 与契约里 `trend` 的长度（`z.array(...).length(30)`）是同一个数 ——
 * 契约钉死了 30，这里照着做；改一处就要改两处（单测会挡住）。
 */
export const TREND_DAYS = 30;

/** 一天的毫秒数（东八区无夏令时，全年恒定 24 小时）。 */
export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 某个时刻落在**东八区的哪个日历日**（`YYYY-MM-DD`）。
 *
 * ⚠️ **不用 `toISOString().slice(0, 10)`** —— 那是 **UTC** 日期，
 * 东八区 08:00 之前会算成「前一天」。趋势图的横轴刻度必须与看板的
 * 「今日」同一天界（`startOfToday()` 用的就是 +8 偏移）。
 */
export function dayKey(date: Date): string {
  const offsetMs = 8 * 60 * 60 * 1000;
  const shifted = new Date(date.getTime() + offsetMs);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * 今日的起点（**东八区**日界）。
 * ⚠️ **为什么不用服务器本地时区**：`new Date(y, m, d)` 取的是**服务器本地时区**的日界 ——
 * CI（UTC）与本地（UTC+8）差 8 小时 → 同一个「今日」在两个环境里不是一个意思，
 * 看板的数字会随部署环境漂。
 *
 * ⚠️ **为什么固定 +8**：中国不实行夏令时，Asia/Shanghai 全年都是 UTC+8 ——
 * 不用引时区库，也不用担心历史规则。
 *
 * ⚠️ **`now` 可注入** —— 日界是「跨环境口径一致」的关键规则，
 * 必须能对固定时刻断言（`admin-dashboard.spec.ts`）。
 */
export function startOfToday(now: Date = new Date()): Date {
  const offsetMs = 8 * 60 * 60 * 1000;
  // 先把当前时刻挪到东八区 —— 此时 `shifted` 的 **UTC 字段**就是东八区的年月日时分秒
  const shifted = new Date(now.getTime() + offsetMs);
  // 取东八区那天的「00:00」，再把偏移量减回去 —— 得到的才是**真实 UTC 时刻**
  // （东八区 11-24 00:00 == UTC 11-23 16:00）
  return new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    ) - offsetMs,
  );
}

/** 昨日的起点（东八区）—— 「环比昨日」用。 */
export function startOfYesterday(now: Date = new Date()): Date {
  return new Date(startOfToday(now).getTime() - 24 * 60 * 60 * 1000);
}

/**
 * 本周起点（东八区，**周一 00:00**）——「本周活动发布量」用。
 *
 * ⚠️ 周一为界（ISO 惯例）。`getUTCDay()` 里周日=0 → 换算成「距周一的天数」。
 */
export function startOfWeek(now: Date = new Date()): Date {
  const offsetMs = 8 * 60 * 60 * 1000;
  const shifted = new Date(now.getTime() + offsetMs);
  const dayOfWeek = shifted.getUTCDay(); // 0=周日
  const daysSinceMonday = (dayOfWeek + 6) % 7;
  const midnight = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
  );
  return new Date(midnight - daysSinceMonday * 24 * 60 * 60 * 1000 - offsetMs);
}
