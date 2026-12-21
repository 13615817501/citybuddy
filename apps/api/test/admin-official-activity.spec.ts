import { AdminService, startOfToday } from "../src/modules/admin/admin.service";
import { AdminController } from "../src/modules/admin/admin.controller";
import { ROLES_KEY } from "../src/common/decorators/roles.decorator";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { AiServiceClient } from "../src/common/ai/ai-service.client";
import type { EmergencyContactService } from "../src/modules/emergency-contact/emergency-contact.service";
import type { CreditService } from "../src/modules/activity-feedback/credit.service";
import type { SensitiveWordLibraryService } from "../src/modules/moderation/sensitive-word-library.service";
import type { SecretCryptoService } from "../src/common/crypto/secret-crypto.service";
import type { ActivityService } from "../src/modules/activity/activity.service";
import type { DiscoveryService } from "../src/modules/discovery/discovery.service";
import { OfficialPublishStatusDto } from "../src/modules/admin/dto/official-activity.dto";
import type { AdminCreateActivityDto } from "../src/modules/admin/dto/official-activity.dto";

/**
 * 官方活动发布（0007c）。
 *
 * 覆盖四件事：
 * 1. **发布身份必须是登记过的官方身份** —— 这是本轮的核心约束。改之前官方徽章
 *    纯凭 `isOfficial` 一个布尔值发放，而那条种子局的 host 是普通用户「阿强」。
 * 2. **发布链路是委托，不是另写一份** —— 合规检测因此不可能被绕过（design.md D2）。
 * 3. **草稿与上线的两段式**，含「存的时候合法、上线时已过期」这条容易漏的边界。
 * 4. **统计只有两项** —— 契约里没有的字段，服务层也不许返回（不编数字）。
 *
 * ⚠️ 官方内容命中敏感词的**端到端**断言在 e2e `b04-official-publish.spec.ts`
 * （要真的词库 + 真的规则层）；这里断言的是「委托给了同一条链路」，
 * 以及 `activity.service.spec.ts` 里那组「官方发布同样跑合规检测」。
 */

const OPERATOR_ID = "22222222-2222-4222-8222-222222222222";
const OFFICIAL_HOST_ID = "33333333-3333-4333-8333-333333333333";
const NORMAL_USER_ID = "44444444-4444-4444-8444-444444444444";
const ACTIVITY_ID = "55555555-5555-4555-8555-555555555555";

/** 取异常里的业务错误码与 HTTP 状态码。 */
function errorShape(error: unknown): { status: number; code: string } {
  const response = (
    error as { getResponse?: () => { code?: string } }
  ).getResponse?.();
  const status = (error as { getStatus?: () => number }).getStatus?.() ?? 0;
  return { status, code: response?.code ?? "" };
}

function makeDto(
  overrides: Partial<AdminCreateActivityDto> = {},
): AdminCreateActivityDto {
  return {
    hostId: OFFICIAL_HOST_ID,
    title: "【官方种子局】周六滨江日落羽毛球",
    category: "sports",
    city: "上海",
    // ⚠️ **活动区域与团长联系方式是发局必填**（0013）——
    // 官方发局与 C 端发局共用同一份 DTO（继承链），这里必须给，
    // 否则下面那些用例测的是「缺字段」而不是「字段语义」。
    district: "浦东",
    hostContactPhone: "13800138000",
    scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
    capacity: 6,
    ...overrides,
  } as unknown as AdminCreateActivityDto;
}

function makeContext(
  options: {
    hostRow?: unknown;
    activityRow?: unknown;
    officialHostRows?: unknown[];
    counts?: number[];
  } = {},
) {
  const userFindUnique = jest.fn().mockResolvedValue(options.hostRow ?? null);
  const userFindMany = jest
    .fn()
    .mockResolvedValue(options.officialHostRows ?? []);
  const activityFindUnique = jest
    .fn()
    .mockResolvedValue(options.activityRow ?? null);
  const activityUpdate = jest.fn();
  const activityFindMany = jest.fn().mockResolvedValue([]);
  const counts = options.counts ?? [0, 0, 0, 0];
  let countCall = 0;
  const activityCount = jest
    .fn()
    .mockImplementation(() => Promise.resolve(counts[countCall++] ?? 0));

  const prisma = {
    user: { findUnique: userFindUnique, findMany: userFindMany },
    activity: {
      findUnique: activityFindUnique,
      findMany: activityFindMany,
      update: activityUpdate,
      count: activityCount,
    },
  } as unknown as PrismaService;

  const activityServiceCreate = jest.fn();
  const activities = {
    create: activityServiceCreate,
    createCoverUploadUrl: jest.fn(),
    copywriting: jest.fn(),
  } as unknown as ActivityService;

  const service = new AdminService(
    prisma,
    {} as unknown as EmergencyContactService,
    {} as unknown as CreditService,
    {} as unknown as SensitiveWordLibraryService,
    {} as unknown as SecretCryptoService,
    activities,
    // 调试台试跑复用的匹配链路（0010a）—— 官方发布用例不碰它
    {} as unknown as DiscoveryService,
    // AI 服务客户端（只用于健康探测，0010a）—— 官方发布用例不碰它
    {} as unknown as AiServiceClient,
  );

  return {
    service,
    activities,
    activityServiceCreate,
    userFindUnique,
    userFindMany,
    activityFindUnique,
    activityUpdate,
    activityFindMany,
    activityCount,
  };
}

/** 一个登记过的、未封禁的官方身份 */
const OFFICIAL_HOST_ROW = {
  id: OFFICIAL_HOST_ID,
  isOfficialHost: true,
  status: "ACTIVE",
};

describe("AdminService —— 官方活动发布（0007c）", () => {
  describe("发布身份校验", () => {
    it("官方身份发布成功，且委托给共用的发布链路", async () => {
      const ctx = makeContext({ hostRow: OFFICIAL_HOST_ROW });
      ctx.activityServiceCreate.mockResolvedValue({ id: ACTIVITY_ID });

      await ctx.service.createOfficialActivity(OPERATOR_ID, makeDto());

      expect(ctx.activityServiceCreate).toHaveBeenCalledWith(
        OFFICIAL_HOST_ID,
        expect.objectContaining({ title: "【官方种子局】周六滨江日落羽毛球" }),
        {
          // 封面归属校验的主体是**运营账号**，不是官方身份（design.md D3）
          coverOwnerId: OPERATOR_ID,
          isOfficial: true,
          status: OfficialPublishStatusDto.OPEN,
        },
      );
    });

    it("hostId / status 不会当成活动字段传下去", async () => {
      const ctx = makeContext({ hostRow: OFFICIAL_HOST_ROW });
      ctx.activityServiceCreate.mockResolvedValue({ id: ACTIVITY_ID });

      await ctx.service.createOfficialActivity(
        OPERATOR_ID,
        makeDto({ status: OfficialPublishStatusDto.DRAFT }),
      );

      const passedDto = ctx.activityServiceCreate.mock.calls[0][1] as object;
      expect(passedDto).not.toHaveProperty("hostId");
      expect(passedDto).not.toHaveProperty("status");
    });

    it("存草稿时把 draft 透传给发布链路", async () => {
      const ctx = makeContext({ hostRow: OFFICIAL_HOST_ROW });
      ctx.activityServiceCreate.mockResolvedValue({ id: ACTIVITY_ID });

      await ctx.service.createOfficialActivity(
        OPERATOR_ID,
        makeDto({ status: OfficialPublishStatusDto.DRAFT }),
      );

      expect(ctx.activityServiceCreate).toHaveBeenCalledWith(
        OFFICIAL_HOST_ID,
        expect.anything(),
        expect.objectContaining({ status: "draft", isOfficial: true }),
      );
    });

    it("发布身份是普通用户时拒绝，且活动不落库", async () => {
      const ctx = makeContext({
        hostRow: {
          id: NORMAL_USER_ID,
          isOfficialHost: false,
          status: "ACTIVE",
        },
      });

      const error = await ctx.service
        .createOfficialActivity(
          OPERATOR_ID,
          makeDto({
            hostId: NORMAL_USER_ID,
          } as Partial<AdminCreateActivityDto>),
        )
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "HOST_NOT_OFFICIAL",
      });
      expect(ctx.activityServiceCreate).not.toHaveBeenCalled();
    });

    it("发布身份查无此人时拒绝（不是 404，是「身份不合法」）", async () => {
      const ctx = makeContext({ hostRow: null });

      const error = await ctx.service
        .createOfficialActivity(OPERATOR_ID, makeDto())
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "HOST_NOT_OFFICIAL",
      });
      expect(ctx.activityServiceCreate).not.toHaveBeenCalled();
    });

    it("发布身份已被封禁时拒绝", async () => {
      const ctx = makeContext({
        hostRow: { ...OFFICIAL_HOST_ROW, status: "BANNED" },
      });

      const error = await ctx.service
        .createOfficialActivity(OPERATOR_ID, makeDto())
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "HOST_NOT_OFFICIAL",
      });
      expect(ctx.activityServiceCreate).not.toHaveBeenCalled();
    });

    it("服务层**不直接写活动表** —— 发布只能走共用链路（合规检测不可能被绕过）", async () => {
      const ctx = makeContext({ hostRow: OFFICIAL_HOST_ROW });
      ctx.activityServiceCreate.mockResolvedValue({ id: ACTIVITY_ID });

      await ctx.service.createOfficialActivity(OPERATOR_ID, makeDto());

      expect(ctx.activityServiceCreate).toHaveBeenCalledTimes(1);
      // prisma.activity 上只有查询类方法被 mock 了 create 之外的东西 ——
      // 断言 update / findMany 都没被调用，说明没有绕过 service 的旁路写入
      expect(ctx.activityUpdate).not.toHaveBeenCalled();
      expect(ctx.activityFindMany).not.toHaveBeenCalled();
    });
  });

  describe("官方身份列表", () => {
    it("只返回登记过且未封禁的身份，头像缺失时回落成 null", async () => {
      const ctx = makeContext({
        officialHostRows: [
          {
            id: OFFICIAL_HOST_ID,
            nickname: "官方周末运动分会",
            avatarUrl: null,
            creditScore: 96,
            _count: { hostedActivities: 4 },
          },
        ],
      });

      const result = await ctx.service.listOfficialHosts();

      expect(ctx.userFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { isOfficialHost: true, status: { not: "BANNED" } },
          // 副标题的「已发 N 局」是一条带过滤的 _count，不是一次额外查询
          select: expect.objectContaining({
            _count: expect.objectContaining({
              select: {
                hostedActivities: {
                  where: { isOfficial: true, status: { not: "DRAFT" } },
                },
              },
            }),
          }),
        }),
      );
      expect(result).toEqual([
        {
          id: OFFICIAL_HOST_ID,
          nickname: "官方周末运动分会",
          avatarUrl: null,
          creditScore: 96,
          publishedOfficialCount: 4,
        },
      ]);
    });

    it("没有登记任何官方身份时返回空数组（不是错误）", async () => {
      const ctx = makeContext({ officialHostRows: [] });
      await expect(ctx.service.listOfficialHosts()).resolves.toEqual([]);
    });
  });

  describe("草稿上线", () => {
    const futureDate = new Date(Date.now() + 86_400_000);

    it("草稿上线成功，状态变 OPEN", async () => {
      const ctx = makeContext({
        activityRow: {
          id: ACTIVITY_ID,
          status: "DRAFT",
          scheduledAt: futureDate,
        },
      });
      ctx.activityUpdate.mockResolvedValue({ id: ACTIVITY_ID, status: "OPEN" });

      await ctx.service.publishOfficialActivity(ACTIVITY_ID);

      expect(ctx.activityUpdate).toHaveBeenCalledWith({
        where: { id: ACTIVITY_ID },
        data: { status: "OPEN" },
      });
    });

    it("活动不存在时 404", async () => {
      const ctx = makeContext({ activityRow: null });

      const error = await ctx.service
        .publishOfficialActivity(ACTIVITY_ID)
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 404,
        code: "ACTIVITY_NOT_FOUND",
      });
    });

    it("不是草稿时 422 ACTIVITY_NOT_DRAFT，状态不变", async () => {
      const ctx = makeContext({
        activityRow: {
          id: ACTIVITY_ID,
          status: "OPEN",
          scheduledAt: futureDate,
        },
      });

      const error = await ctx.service
        .publishOfficialActivity(ACTIVITY_ID)
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "ACTIVITY_NOT_DRAFT",
      });
      expect(ctx.activityUpdate).not.toHaveBeenCalled();
    });

    /**
     * ⚠️ 容易漏的边界：草稿可能存了好几天，**存的时候合法、上线时已经过期**。
     * 所以上线要重新校验开始时间，不能只看状态。
     */
    it("草稿的开始时间已过时 422 ACTIVITY_ALREADY_STARTED，仍是草稿", async () => {
      const ctx = makeContext({
        activityRow: {
          id: ACTIVITY_ID,
          status: "DRAFT",
          scheduledAt: new Date(Date.now() - 1000),
        },
      });

      const error = await ctx.service
        .publishOfficialActivity(ACTIVITY_ID)
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "ACTIVITY_ALREADY_STARTED",
      });
      expect(ctx.activityUpdate).not.toHaveBeenCalled();
    });
  });

  describe("官方种子池统计", () => {
    it("只返回算得出来的四项，且各自的口径正确", async () => {
      const ctx = makeContext({ counts: [12, 3, 2, 4] });

      const stats = await ctx.service.officialActivityStats();

      expect(stats).toEqual({
        ongoingOfficial: 12,
        todayNewOfficial: 3,
        draftOfficial: 2,
        fullOfficial: 4,
      });
      expect(Object.keys(stats).sort()).toEqual([
        "draftOfficial",
        "fullOfficial",
        "ongoingOfficial",
        "todayNewOfficial",
      ]);

      // 「进行中」= 与 C 端广场列表同一口径：可报名 + 尚未结束
      expect(ctx.activityCount).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: expect.objectContaining({
            isOfficial: true,
            status: { in: ["OPEN", "FULL"] },
            endsAt: expect.anything(),
          }),
        }),
      );
      // 「今日新增」= 官方 + 创建时间在今日零点之后
      expect(ctx.activityCount).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: {
            isOfficial: true,
            createdAt: { gte: expect.any(Date) },
          },
        }),
      );
      // 「草稿待上线」= 官方 + DRAFT（B04 大盘第三格）
      expect(ctx.activityCount).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({
          where: { isOfficial: true, status: "DRAFT" },
        }),
      );
      // 「已满员且仍在进行中」= 进行中的口径再叠 status=FULL（B04 环形图的分子）
      expect(ctx.activityCount).toHaveBeenNthCalledWith(
        4,
        expect.objectContaining({
          where: expect.objectContaining({
            isOfficial: true,
            status: "FULL",
            endsAt: expect.anything(),
          }),
        }),
      );
    });

    /**
     * ⚠️ **日界必须是东八区**，而且必须复用 `startOfToday()`（0007 4.2 栽过：
     * `Date.UTC(y,m,d)` 是 UTC 零点，还得再减 8 小时偏移才是东八区零点）。
     *
     * 取一个「UTC 是 12-07 傍晚、东八区已经是 12-08 凌晨」的时刻：
     * 东八区日界应当是 12-07 16:00 UTC（= 东八区 12-08 00:00）。
     */
    it("今日新增的日界是东八区零点，不是 UTC 零点也不是服务器本地零点", async () => {
      // ⚠️ 用 fake timers 而不是 `jest.spyOn(global, "Date")` ——
      // 后者会让 `new Date(x)` 也返回固定值，`startOfToday()` 内部的
      // 日期运算全废，测出来的东西没有意义。
      jest.useFakeTimers().setSystemTime(new Date("2026-12-07T18:00:00Z"));
      try {
        // 东八区此刻已经是 12-08 02:00 → 日界是东八区 12-08 00:00 = UTC 12-07 16:00
        expect(startOfToday().toISOString()).toBe("2026-12-07T16:00:00.000Z");

        const ctx = makeContext({ counts: [0, 0] });
        await ctx.service.officialActivityStats();

        expect(ctx.activityCount).toHaveBeenNthCalledWith(
          2,
          expect.objectContaining({
            where: {
              isOfficial: true,
              createdAt: { gte: new Date("2026-12-07T16:00:00.000Z") },
            },
          }),
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it("当日无数据时是 0，不是 null", async () => {
      const ctx = makeContext({ counts: [0, 0, 0, 0] });
      await expect(ctx.service.officialActivityStats()).resolves.toEqual({
        ongoingOfficial: 0,
        todayNewOfficial: 0,
        draftOfficial: 0,
        fullOfficial: 0,
      });
    });
  });

  describe("活动审核列表的筛选与分页", () => {
    it("isOfficial 传进来才进 where，不传就是全部", async () => {
      const ctx = makeContext();

      await ctx.service.listActivities(undefined, true);
      expect(ctx.activityFindMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: { isOfficial: true } }),
      );

      await ctx.service.listActivities(undefined, undefined);
      expect(ctx.activityFindMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: {} }),
      );
    });

    it("状态大小写都收（B 端传大写，契约是小写）", async () => {
      const ctx = makeContext();

      await ctx.service.listActivities("OPEN");
      expect(ctx.activityFindMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: { status: "OPEN" } }),
      );

      await ctx.service.listActivities("draft");
      expect(ctx.activityFindMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: { status: "DRAFT" } }),
      );
    });

    /**
     * ⚠️ **强制分页**（规范：`frontend-ui-conventions.md`「列表分页与摘要预览规范」）。
     * 此前是 `take: 100` 一次性拉 —— 超过 100 条静默截断，且算不出总数。
     */
    it("分页在数据库里做（skip / take），并同时返回 total", async () => {
      const ctx = makeContext();

      const result = await ctx.service.listActivities(
        undefined,
        undefined,
        3,
        20,
      );

      expect(ctx.activityFindMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ skip: 40, take: 20 }),
      );
      expect(result).toHaveProperty("list");
      expect(result).toHaveProperty("total");
    });

    it("第 1 页的 skip 是 0（别把 skip 算成 1×pageSize）", async () => {
      const ctx = makeContext();

      await ctx.service.listActivities(undefined, undefined, 1, 20);
      expect(ctx.activityFindMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ skip: 0, take: 20 }),
      );
    });

    it("非法状态值 422 并把可选值列出来（不再用 `as never` 静默返回空列表）", async () => {
      const ctx = makeContext();

      const error = await ctx.service
        .listActivities("NOT_A_STATUS")
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
      expect(ctx.activityFindMany).not.toHaveBeenCalled();
    });
  });

  describe("封面图与 AI 帮写都是转调", () => {
    it("封面图上传地址的归属登记到运营账号", async () => {
      const ctx = makeContext();
      const dto = {
        fileName: "poster.jpg",
        contentType: "image/jpeg",
        size: 1024,
      } as never;

      await ctx.service.officialCoverUploadUrl(OPERATOR_ID, dto);

      expect(ctx.activities.createCoverUploadUrl).toHaveBeenCalledWith(
        OPERATOR_ID,
        dto,
      );
    });

    it("AI 帮写原样转调（返回形状含 engine / degraded，不另造一套）", async () => {
      const ctx = makeContext();
      const dto = { title: "周末羽毛球", description: "" } as never;
      const response = {
        title: "周末羽毛球",
        description: "来打球",
        tags: [],
        engine: "fallback",
        degraded: true,
      };
      (ctx.activities.copywriting as jest.Mock).mockResolvedValue(response);

      await expect(ctx.service.officialCopywriting(dto)).resolves.toBe(
        response,
      );
      expect(ctx.activities.copywriting).toHaveBeenCalledWith(dto);
    });
  });
});

describe("AdminController —— 官方活动端点的权限与形状", () => {
  it("整类限定 operator/admin，新端点自动继承（member/host 调用会 403）", () => {
    // ⚠️ 403 的**行为**由 RolesGuard 承担，0007 的 admin-auth.spec.ts 已经测过；
    // 这里断言的是「新端点没有绕过类级装饰器」—— 装饰器在，行为就在。
    expect(Reflect.getMetadata(ROLES_KEY, AdminController)).toEqual([
      "operator",
      "admin",
    ]);
  });

  it("isOfficial 查询串只认 true/false，其余 422（不静默当成 false）", () => {
    const service = { listActivities: jest.fn() } as unknown as AdminService;
    const controller = new AdminController(service);

    controller.listActivities(undefined, "true", 1, 20);
    expect(service.listActivities).toHaveBeenLastCalledWith(
      undefined,
      true,
      1,
      20,
    );

    controller.listActivities(undefined, "false", 1, 20);
    expect(service.listActivities).toHaveBeenLastCalledWith(
      undefined,
      false,
      1,
      20,
    );

    controller.listActivities(undefined, undefined, 1, 20);
    expect(service.listActivities).toHaveBeenLastCalledWith(
      undefined,
      undefined,
      1,
      20,
    );

    const error = (() => {
      try {
        controller.listActivities(undefined, "1", 1, 20);
        return null;
      } catch (e) {
        return e;
      }
    })();
    expect(errorShape(error)).toEqual({
      status: 422,
      code: "VALIDATION_ERROR",
    });
  });
});

describe("AdminService —— 恢复上架（0010a）", () => {
  it("被强制下架的活动 → 恢复成「报名中」并清掉下架原因", async () => {
    const ctx = makeContext({
      activityRow: { id: "act-1", status: "OFFLINE", offlineReason: "违规" },
    });

    await ctx.service.restoreActivity("act-1");

    expect(ctx.activityUpdate).toHaveBeenCalledWith({
      where: { id: "act-1" },
      data: { status: "OPEN", offlineReason: null },
    });
  });

  it("非 OFFLINE 状态 → 422，且**不改**任何数据（别把已结束的活动复活）", async () => {
    const ctx = makeContext({
      activityRow: { id: "act-1", status: "COMPLETED" },
    });

    const error = await ctx.service
      .restoreActivity("act-1")
      .catch((e: unknown) => e);

    expect(errorShape(error)).toEqual({
      status: 422,
      code: "VALIDATION_ERROR",
    });
    expect(ctx.activityUpdate).not.toHaveBeenCalled();
  });

  it("活动不存在 → 404 ACTIVITY_NOT_FOUND", async () => {
    const ctx = makeContext({ activityRow: null });

    const error = await ctx.service
      .restoreActivity("nope")
      .catch((e: unknown) => e);

    expect(errorShape(error)).toEqual({
      status: 404,
      code: "ACTIVITY_NOT_FOUND",
    });
  });
});
