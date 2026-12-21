import { Test } from "@nestjs/testing";
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  ActivityService,
  deriveActivityStatus,
  toActivity,
} from "../src/modules/activity/activity.service";
import { ActivityRepository } from "../src/modules/activity/activity.repository";
import { ActivityFeedbackRepository } from "../src/modules/activity-feedback/activity-feedback.repository";
import { CreditService } from "../src/modules/activity-feedback/credit.service";
import { StorageService } from "../src/modules/storage/storage.service";
import { ModerationService } from "../src/modules/moderation/moderation.service";
import { AiServiceClient } from "../src/common/ai/ai-service.client";
import { SecretCryptoService } from "../src/common/crypto/secret-crypto.service";
import { createValidationPipe } from "../src/common/pipes/validation.pipe";
import { CreateActivityDto } from "../src/modules/activity/dto/activity.dto";
import { CoverUploadUrlRequestDto } from "../src/modules/activity/dto/activity.dto";
import { AdminCreateActivityDto } from "../src/modules/admin/dto/official-activity.dto";
import { MIN_ACTIVITY_CAPACITY } from "../src/common/constants/activity-capacity";
// 门槛的**唯一事实源**在契约里（单测跑 ts-jest，可以直接 import 值；src 里不行）
import { MinActivityCapacity } from "@citybuddy/shared";

/** 取异常里的业务错误码与 HTTP 状态码。 */
function errorShape(error: unknown): { status: number; code: string } {
  const response = (
    error as { getResponse?: () => { code?: string } }
  ).getResponse?.();
  const status = (error as { getStatus?: () => number }).getStatus?.() ?? 0;
  return { status, code: response?.code ?? "" };
}

/**
 * 取错误响应 `details` 里的字段名 —— 校验失败时要能指明**是哪一项**。
 *
 * ⚠️ 与 `errorShape` 分开：前者判「什么错」，这个判「错在哪一项」。
 */
function errorField(error: unknown): string | undefined {
  const response = (
    error as { getResponse?: () => { details?: { field?: string }[] } }
  ).getResponse?.();
  return response?.details?.[0]?.field;
}

/** 造一个活动行（字段与 Prisma payload 对齐）。 */
function makeRow(overrides: Record<string, unknown> = {}) {
  const scheduledAt = new Date(Date.now() + 3600_000);
  return {
    id: "activity-1",
    hostId: "host-1",
    host: { nickname: "阿明", creditScore: 70 },
    isOfficial: false,
    title: "周末爬山",
    coverUrl: null,
    coverKey: null,
    description: "",
    category: "OUTDOOR",
    tags: [],
    city: "上海",
    district: "浦东",
    cityCode: "310000",
    districtCode: "310115",
    address: null,
    latitude: 31.23,
    longitude: 121.47,
    scheduledAt,
    durationMinutes: 120,
    endsAt: new Date(scheduledAt.getTime() + 120 * 60_000),
    capacity: 8,
    enrolledCount: 0,
    feeMode: "FREE",
    feeCents: null,
    status: "OPEN",
    aiSummary: null,
    createdAt: new Date(),
    ...overrides,
  };
}

const validDto = {
  title: "周末爬山",
  category: "outdoor" as never,
  city: "上海",
  // ⚠️ **活动区域与团长联系方式是发局必填**（0013）；
  // 区域必须是**上海辖区内的区**（后端在所选城市内反查区编码，解析不出即拒）。
  district: "浦东",
  hostContactPhone: "13800138000",
  latitude: 31.23,
  longitude: 121.47,
  scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
  capacity: 8,
};

describe("ActivityService", () => {
  let service: ActivityService;

  const repository = {
    search: jest.fn(),
    findById: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    cancel: jest.fn(),
    findHostContactFor: jest.fn(),
    recordCoverUpload: jest.fn(),
    isCoverKeyOwnedBy: jest.fn(),
  } as unknown as ActivityRepository;

  const storage = {
    publicBaseUrl: "http://localhost:9000/citybuddy",
    publicUrlOf: jest.fn(
      (key: string) => `http://localhost:9000/citybuddy/${key}`,
    ),
    createCoverUploadUrl: jest.fn(),
  } as unknown as StorageService;

  const moderation = {
    checkText: jest.fn(),
    checkCoverImage: jest.fn(),
  };
  const ai = { post: jest.fn() };

  // 评价汇总与有效信用分（0006c 起活动详情要展示团长的评价与信用分）
  const feedbackRepository = {
    statsOfMany: jest.fn(),
    statsOf: jest.fn(),
  } as unknown as ActivityFeedbackRepository;
  const creditService = {
    effectiveScores: jest.fn(),
    effectiveScore: jest.fn(),
  } as unknown as CreditService;

  // 团长联系方式的加解密（0008c-1）——
  // 默认「加密成功」，密文带一个可辨认的前缀，便于断言「仓库收到的是密文」。
  const crypto = {
    encryptHostContact: jest
      .fn()
      .mockImplementation((plain: string) => `enc:${plain}`),
    decryptHostContact: jest
      .fn()
      .mockImplementation((cipher: string) => cipher.replace(/^enc:/, "")),
  } as unknown as SecretCryptoService;

  beforeEach(async () => {
    jest.resetAllMocks();
    (storage.publicUrlOf as jest.Mock).mockImplementation(
      (key: string) => `http://localhost:9000/citybuddy/${key}`,
    );
    // 默认「合规」—— 绝大多数用例测的是别的东西
    (moderation.checkText as jest.Mock).mockResolvedValue({
      passed: true,
      hits: [],
      categories: [],
      degraded: false,
    });
    (moderation.checkCoverImage as jest.Mock).mockResolvedValue({
      passed: true,
      hits: [],
      categories: [],
      degraded: false,
    });
    // 默认「还没有评价」「信用分就是库里那一列」
    (feedbackRepository.statsOfMany as jest.Mock).mockResolvedValue(new Map());
    (feedbackRepository.statsOf as jest.Mock).mockResolvedValue({
      average: null,
      count: 0,
      attendedCount: 0,
      absentCount: 0,
    });
    (creditService.effectiveScores as jest.Mock).mockResolvedValue(new Map());
    (creditService.effectiveScore as jest.Mock).mockResolvedValue(70);
    // 团长联系方式的加解密 ——
    // ⚠️ `jest.resetAllMocks()` 会**清掉实现**（不只是调用记录），
    // 所以默认实现必须在这里重新设一遍，否则它会返回 undefined。
    (crypto.encryptHostContact as jest.Mock).mockImplementation(
      (plain: string) => `enc:${plain}`,
    );
    (crypto.decryptHostContact as jest.Mock).mockImplementation(
      (cipher: string) => cipher.replace(/^enc:/, ""),
    );
    // 封面图归属：默认「是自己上传的」——
    // 绝大多数用例测的是别的东西，归属校验有专门的用例覆盖。
    (repository.isCoverKeyOwnedBy as jest.Mock).mockResolvedValue(true);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ActivityService,
        { provide: ActivityRepository, useValue: repository },
        { provide: StorageService, useValue: storage },
        { provide: ModerationService, useValue: moderation },
        { provide: AiServiceClient, useValue: ai },
        { provide: ActivityFeedbackRepository, useValue: feedbackRepository },
        { provide: CreditService, useValue: creditService },
        { provide: SecretCryptoService, useValue: crypto },
      ],
    }).compile();

    service = moduleRef.get(ActivityService);
  });

  // ---------------------------------------------------------------- P1 发局必填校验

  describe("发局必填校验（3.1 错误码口径）", () => {
    // ---------------------------------------------------------------- 0013 区域与联系方式必填

    it("**未填活动区域**时应拒绝发布，且是 422 VALIDATION_ERROR 并指明活动区域", async () => {
      const { district, ...withoutDistrict } = validDto;
      void district;
      const error = await service
        .create("host-1", withoutDistrict as never)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(UnprocessableEntityException);
      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
      expect(errorField(error)).toBe("district");
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("**未填团长联系方式**时应拒绝发布，且是 422 VALIDATION_ERROR 并指明团长联系方式", async () => {
      const { hostContactPhone, ...withoutPhone } = validDto;
      void hostContactPhone;
      const error = await service
        .create("host-1", withoutPhone as never)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(UnprocessableEntityException);
      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
      expect(errorField(error)).toBe("hostContactPhone");
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("**区名不在所选城市内**时应拒绝发布，而不是静默落成「有区名没区编码」的活动", async () => {
      // ⚠️ 上海没有「滨江」这个行政区（杭州才有 330108）——
      // 0012 修过「跨城命中把本城活动全滤掉」，写侧不能把这个坑放回来。
      const error = await service
        .create("host-1", { ...validDto, district: "滨江" })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(UnprocessableEntityException);
      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
      expect(errorField(error)).toBe("district");
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("区域与联系方式都填了时应正常发布（必填收紧不误伤正常路径）", async () => {
      (repository.create as jest.Mock).mockResolvedValue(makeRow());
      await service.create("host-1", {
        ...validDto,
        district: "浦东",
        hostContactPhone: "13800138000",
      });

      expect(repository.create as jest.Mock).toHaveBeenCalled();
    });

    it("开始时间早于当前时间时应拒绝发布，且是 422 ACTIVITY_ALREADY_STARTED", async () => {
      const error = await service
        .create("host-1", {
          ...validDto,
          scheduledAt: new Date(Date.now() - 60_000).toISOString(),
        })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(UnprocessableEntityException);
      expect(errorShape(error)).toEqual({
        status: 422,
        code: "ACTIVITY_ALREADY_STARTED",
      });
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("固定费用模式未填金额时应拒绝发布，且是 422 VALIDATION_ERROR", async () => {
      const error = await service
        .create("host-1", {
          ...validDto,
          feeMode: "fixed" as never,
          feeCents: 0,
        })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(UnprocessableEntityException);
      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("固定费用模式完全没填金额字段时也应拒绝发布", async () => {
      const error = await service
        .create("host-1", { ...validDto, feeMode: "fixed" as never })
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
    });

    it("免费与 AA 模式不要求金额，应正常发布", async () => {
      (repository.create as jest.Mock).mockResolvedValue(makeRow());

      for (const feeMode of ["free", "aa"]) {
        const result = await service.create("host-1", {
          ...validDto,
          feeMode: feeMode as never,
        });
        expect(result.id).toBe("activity-1");
      }
      expect(repository.create as jest.Mock).toHaveBeenCalledTimes(2);
    });
  });

  describe("发局 DTO 校验（3.2 响应要指明字段）", () => {
    const pipe = createValidationPipe();

    async function reject(body: Record<string, unknown>) {
      const error = await pipe
        .transform(body, { type: "body", metatype: CreateActivityDto })
        .catch((e: unknown) => e);
      const shape = errorShape(error);
      const details = (
        error as { getResponse?: () => { details?: { field: string }[] } }
      ).getResponse?.().details;
      return { shape, fields: (details ?? []).map((d) => d.field) };
    }

    it("缺标题时错误码是 422 VALIDATION_ERROR，且 details 指明 title", async () => {
      const { shape, fields } = await reject({
        ...validDto,
        title: undefined,
      });

      expect(shape).toEqual({ status: 422, code: "VALIDATION_ERROR" });
      expect(fields).toContain("title");
    });

    it("缺开始时间时 details 指明 scheduledAt", async () => {
      const { shape, fields } = await reject({
        ...validDto,
        scheduledAt: undefined,
      });

      expect(shape).toEqual({ status: 422, code: "VALIDATION_ERROR" });
      expect(fields).toContain("scheduledAt");
    });

    it("人数低于平台成局门槛 → 422 且 details 指明 capacity", async () => {
      // 门槛 = 3 人（契约 `MinActivityCapacity`，与看板「成局率 (≥3人)」同口径）：
      // 2 人的局**在数学上永远成不了局**，必须在参数校验层就拦下（防前端绕过）。
      // ⚠️ 这里用契约常量而不是字面量 2 —— DTO 的下限若与契约漂移，这条就红
      const { shape, fields } = await reject({
        ...validDto,
        capacity: MinActivityCapacity - 1,
      });

      expect(shape).toEqual({ status: 422, code: "VALIDATION_ERROR" });
      expect(fields).toContain("capacity");
    });

    it("人数正好等于门槛 → 校验通过", async () => {
      const dto = (await pipe.transform(
        { ...validDto, capacity: MinActivityCapacity },
        { type: "body", metatype: CreateActivityDto },
      )) as CreateActivityDto;

      expect(dto.capacity).toBe(MinActivityCapacity);
    });

    it("api 侧的运行时取值与契约门槛一致（编译期绑定之外再兜一道）", () => {
      expect(MIN_ACTIVITY_CAPACITY).toBe(MinActivityCapacity);
    });

    it("人数超上限（capacity=501）→ 422 且 details 指明 capacity", async () => {
      const { shape, fields } = await reject({ ...validDto, capacity: 501 });

      expect(shape).toEqual({ status: 422, code: "VALIDATION_ERROR" });
      expect(fields).toContain("capacity");
    });

    it("B 端官方发布走同一份校验：低于门槛也是 422（继承来的，不是重抄的）", async () => {
      const error = await pipe
        .transform(
          {
            ...validDto,
            hostId: "11111111-1111-4111-8111-111111111111",
            status: "open",
            capacity: MinActivityCapacity - 1,
          },
          { type: "body", metatype: AdminCreateActivityDto },
        )
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
    });

    it("场地设施说明超长时 details 指明 venueNotes", async () => {
      const { shape, fields } = await reject({
        ...validDto,
        venueNotes: "長".repeat(201),
      });

      expect(shape).toEqual({ status: 422, code: "VALIDATION_ERROR" });
      expect(fields).toContain("venueNotes");
    });

    it("集合特征超长时 details 指明 meetingFeature", async () => {
      const { shape, fields } = await reject({
        ...validDto,
        meetingFeature: "長".repeat(201),
      });

      expect(shape).toEqual({ status: 422, code: "VALIDATION_ERROR" });
      expect(fields).toContain("meetingFeature");
    });

    it("上传地址请求体只收三个字段：多带一个字段就被拒（文件不经后端）", async () => {
      const pipe = createValidationPipe();
      const error = await pipe
        .transform(
          {
            fileName: "cover.jpg",
            contentType: "image/jpeg",
            size: 1024,
            // 多余字段：forbidNonWhitelisted 会拒掉
            file: "base64-blob",
          },
          { type: "body", metatype: CoverUploadUrlRequestDto },
        )
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
    });
  });

  // ---------------------------------------------------------------- P5 状态惰性判定

  describe("活动状态随时间自动流转（4.1）", () => {
    const scheduledAt = new Date("2026-12-01T09:00:00Z");
    const endsAt = new Date("2026-12-01T11:00:00Z");

    it("未开始时状态是库里的 open", () => {
      const status = deriveActivityStatus(
        { status: "OPEN", scheduledAt, endsAt },
        new Date("2026-12-01T08:59:59Z"),
      );
      expect(status).toBe("open");
    });

    it("到达开始时刻判为进行中", () => {
      const status = deriveActivityStatus(
        { status: "OPEN", scheduledAt, endsAt },
        new Date("2026-12-01T09:00:00Z"),
      );
      expect(status).toBe("ongoing");
    });

    it("到达结束时刻判为已结束", () => {
      const status = deriveActivityStatus(
        { status: "OPEN", scheduledAt, endsAt },
        new Date("2026-12-01T11:00:00Z"),
      );
      expect(status).toBe("completed");
    });

    it("已取消的状态优先于时间判定（活动开始后仍是已取消）", () => {
      const status = deriveActivityStatus(
        { status: "CANCELLED", scheduledAt, endsAt },
        new Date("2026-12-02T09:00:00Z"),
      );
      expect(status).toBe("cancelled");
    });

    it("已下架的状态优先于时间判定", () => {
      const status = deriveActivityStatus(
        { status: "OFFLINE", scheduledAt, endsAt },
        new Date("2026-12-02T09:00:00Z"),
      );
      expect(status).toBe("offline");
    });

    it("库里存的仍是 OPEN，对外状态才是 ongoing（状态不落库）", () => {
      const row = makeRow({
        scheduledAt: new Date(Date.now() - 1000),
        endsAt: new Date(Date.now() + 3600_000),
        status: "OPEN",
      });
      const activity = toActivity(row as never);
      expect(row.status).toBe("OPEN");
      expect(activity.status).toBe("ongoing");
    });

    it("对外状态为 completed 时，库里不会出现 COMPLETED", () => {
      const row = makeRow({
        scheduledAt: new Date(Date.now() - 7200_000),
        endsAt: new Date(Date.now() - 3600_000),
        status: "OPEN",
      });
      const activity = toActivity(row as never);
      expect(activity.status).toBe("completed");
      expect(row.status).toBe("OPEN");
    });

    it("已结束的活动仍能按 id 查到详情，状态显示为已结束", async () => {
      (repository.findById as jest.Mock).mockResolvedValue(
        makeRow({
          scheduledAt: new Date(Date.now() - 7200_000),
          endsAt: new Date(Date.now() - 3600_000),
        }),
      );

      const activity = await service.detail("activity-1");

      expect(activity.id).toBe("activity-1");
      expect(activity.status).toBe("completed");
    });
  });

  // ---------------------------------------------------------------- 评价展示（0006c）

  describe("活动详情里的团长评价与有效信用分（0006c）", () => {
    it("带出团长的评价均分与条数", async () => {
      (repository.findById as jest.Mock).mockResolvedValue(makeRow());
      (feedbackRepository.statsOf as jest.Mock).mockResolvedValue({
        average: 4.3,
        count: 5,
        attendedCount: 5,
        absentCount: 0,
      });

      const activity = await service.detail("activity-1");

      expect(activity.hostRatingAverage).toBe(4.3);
      expect(activity.hostRatingCount).toBe(5);
    });

    it("**还没有评价 → 均分是 null 而不是 0**（「暂无评价」不是「0 分」）", async () => {
      (repository.findById as jest.Mock).mockResolvedValue(makeRow());
      (feedbackRepository.statsOf as jest.Mock).mockResolvedValue({
        average: null,
        count: 0,
        attendedCount: 0,
        absentCount: 0,
      });

      const activity = await service.detail("activity-1");

      expect(activity.hostRatingAverage).toBeNull();
      expect(activity.hostRatingCount).toBe(0);
    });

    it("团长的信用分用**有效信用分**（人工纠偏有效期内是调整值）", async () => {
      (repository.findById as jest.Mock).mockResolvedValue(makeRow());
      (creditService.effectiveScore as jest.Mock).mockResolvedValue(88);

      const activity = await service.detail("activity-1");

      expect(activity.hostCreditScore).toBe(88);
    });
  });

  // ---------------------------------------------------------------- P4 取消规则

  describe("取消规则（5.1 / 5.2 / 5.3）", () => {
    it("非发起人取消返回 403 ACTIVITY_NOT_HOST，且活动状态不变", async () => {
      (repository.findById as jest.Mock).mockResolvedValue(makeRow());

      const error = await service
        .cancel("activity-1", "someone-else", { reason: "不去了" })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ForbiddenException);
      expect(errorShape(error)).toEqual({
        status: 403,
        code: "ACTIVITY_NOT_HOST",
      });
      expect(repository.cancel as jest.Mock).not.toHaveBeenCalled();
    });

    it("活动不存在返回 404", async () => {
      (repository.findById as jest.Mock).mockResolvedValue(null);

      const error = await service
        .cancel("activity-1", "host-1", {})
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(NotFoundException);
      expect(errorShape(error).status).toBe(404);
    });

    it("重复取消返回 409 ACTIVITY_CANCELLED", async () => {
      (repository.findById as jest.Mock).mockResolvedValue(
        makeRow({ status: "CANCELLED" }),
      );

      const error = await service
        .cancel("activity-1", "host-1", {})
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect(errorShape(error)).toEqual({
        status: 409,
        code: "ACTIVITY_CANCELLED",
      });
    });

    it("已下架的活动取消返回 409 ACTIVITY_OFFLINE", async () => {
      (repository.findById as jest.Mock).mockResolvedValue(
        makeRow({ status: "OFFLINE" }),
      );

      const error = await service
        .cancel("activity-1", "host-1", {})
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 409,
        code: "ACTIVITY_OFFLINE",
      });
    });

    it("活动已开始后取消返回 422 ACTIVITY_ALREADY_STARTED", async () => {
      (repository.findById as jest.Mock).mockResolvedValue(
        makeRow({ scheduledAt: new Date(Date.now() - 1000) }),
      );

      const error = await service
        .cancel("activity-1", "host-1", {})
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(UnprocessableEntityException);
      expect(errorShape(error)).toEqual({
        status: 422,
        code: "ACTIVITY_ALREADY_STARTED",
      });
      expect(repository.cancel as jest.Mock).not.toHaveBeenCalled();
    });

    it("发起人取消成功，活动状态变为已取消", async () => {
      (repository.findById as jest.Mock).mockResolvedValue(makeRow());
      (repository.cancel as jest.Mock).mockResolvedValue(
        makeRow({ status: "CANCELLED" }),
      );

      const activity = await service.cancel("activity-1", "host-1", {});

      expect(activity.status).toBe("cancelled");
    });

    it("取消原因会传给 repository（不再被丢弃）", async () => {
      (repository.findById as jest.Mock).mockResolvedValue(makeRow());
      (repository.cancel as jest.Mock).mockResolvedValue(
        makeRow({ status: "CANCELLED" }),
      );

      await service.cancel("activity-1", "host-1", { reason: "临时有事" });

      expect(repository.cancel as jest.Mock).toHaveBeenCalledWith(
        "activity-1",
        "临时有事",
      );
    });

    it("没填取消原因时传 undefined（该字段保持 null）", async () => {
      (repository.findById as jest.Mock).mockResolvedValue(makeRow());
      (repository.cancel as jest.Mock).mockResolvedValue(
        makeRow({ status: "CANCELLED" }),
      );

      await service.cancel("activity-1", "host-1", {});

      expect(repository.cancel as jest.Mock).toHaveBeenCalledWith(
        "activity-1",
        undefined,
      );
    });

    it("同一时刻：状态判为进行中，取消也被拒（口径一致）", async () => {
      const scheduledAt = new Date(Date.now() + 60_000);
      const row = makeRow({
        scheduledAt,
        endsAt: new Date(scheduledAt.getTime() + 120 * 60_000),
      });
      (repository.findById as jest.Mock).mockResolvedValue(row);

      // 用「恰好等于开始时刻」的时刻来判定两处口径
      const atStart = scheduledAt;
      const status = deriveActivityStatus(
        { status: "OPEN", scheduledAt, endsAt: row.endsAt },
        atStart,
      );
      expect(status).toBe("ongoing");

      // 而取消的判断用的是「now >= scheduledAt」—— 把 now 推到开始时刻之后
      jest.spyOn(Date, "now").mockReturnValue(scheduledAt.getTime());
      const error = await service
        .cancel("activity-1", "host-1", {})
        .catch((e: unknown) => e);
      expect(errorShape(error).code).toBe("ACTIVITY_ALREADY_STARTED");
      jest.restoreAllMocks();
    });
  });

  // ---------------------------------------------------------------- 封面图直传

  describe("封面图直传（6.3 / 6.4）", () => {
    const coverKey =
      "activities/2026/11/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed.jpg";

    it("内容类型不在允许范围时返回 422 VALIDATION_ERROR", async () => {
      const error = await service
        .createCoverUploadUrl("user-1", {
          fileName: "a.gif",
          contentType: "image/gif",
          size: 1024,
        })
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
      expect(storage.createCoverUploadUrl as jest.Mock).not.toHaveBeenCalled();
    });

    it("体积超限时返回 422 VALIDATION_ERROR 并说明上限", async () => {
      const error = await service
        .createCoverUploadUrl("user-1", {
          fileName: "big.jpg",
          contentType: "image/jpeg",
          size: 6 * 1024 * 1024,
        })
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
      expect(
        (error as { getResponse: () => { message: string } }).getResponse()
          .message,
      ).toContain("MB");
    });

    it("正常请求时透传存储层的结果", async () => {
      (storage.createCoverUploadUrl as jest.Mock).mockResolvedValue({
        uploadUrl: "http://localhost:9000/citybuddy/activities/x?sig=...",
        coverKey,
        coverUrl: `http://localhost:9000/citybuddy/${coverKey}`,
        expiresIn: 900,
      });

      const result = await service.createCoverUploadUrl("user-1", {
        fileName: "cover.jpg",
        contentType: "image/jpeg",
        size: 1024,
      });

      expect(result.coverKey).toBe(coverKey);
      expect(result.expiresIn).toBe(900);
    });

    it("对象存储不可用时返回 503 STORAGE_SERVICE_UNAVAILABLE", async () => {
      (storage.createCoverUploadUrl as jest.Mock).mockRejectedValue(
        new ServiceUnavailableException({
          code: "STORAGE_SERVICE_UNAVAILABLE",
          message: "对象存储暂时不可用，请稍后再试",
        }),
      );

      const error = await service
        .createCoverUploadUrl("user-1", {
          fileName: "cover.jpg",
          contentType: "image/jpeg",
          size: 1024,
        })
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 503,
        code: "STORAGE_SERVICE_UNAVAILABLE",
      });
    });

    it("对象标识不合法时拒绝发布，且不创建活动", async () => {
      const error = await service
        .create("host-1", { ...validDto, coverKey: "../../etc/passwd" })
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("合法的对象标识会落库 cover_key 并写入派生的 cover_url", async () => {
      (repository.create as jest.Mock).mockResolvedValue(
        makeRow({
          coverKey,
          coverUrl: `http://localhost:9000/citybuddy/${coverKey}`,
        }),
      );

      await service.create("host-1", { ...validDto, coverKey });

      expect(repository.create as jest.Mock).toHaveBeenCalledWith(
        "host-1",
        expect.objectContaining({ coverKey }),
        { key: coverKey, url: `http://localhost:9000/citybuddy/${coverKey}` },
        // ⚠️ 0013 起联系方式必填 ⇒ 第 4 个位置参数是**密文**
        "enc:13800138000",
        // ⚠️ 第 5 个参数是 0007c 加的发布选项。C 端调用点不传 options，
        // 所以这里**必须是默认值**（非官方 + 直接上线）—— 这条断言就是
        // 「加了官方发布能力，C 端发局行为一个字没变」的机械证明。
        { isOfficial: false, status: "OPEN" },
      );
    });

    it("不传封面图时 cover_key 与 cover_url 都为 null", async () => {
      (repository.create as jest.Mock).mockResolvedValue(makeRow());

      await service.create("host-1", validDto);

      expect(repository.create as jest.Mock).toHaveBeenCalledWith(
        "host-1",
        expect.anything(),
        { key: null, url: null },
        // ⚠️ 0013 起联系方式必填 ⇒ 第 4 个位置参数是**密文**，不再是 null
        "enc:13800138000",
        { isOfficial: false, status: "OPEN" },
      );
    });
  });

  // ---------------------------------------------------------------- 合规检测（0005b）

  describe("发局前的合规检测（P2）", () => {
    it("文案被判违规时应拒绝发布，且是 422 MODERATION_REJECTED", async () => {
      (moderation.checkText as jest.Mock).mockResolvedValue({
        passed: false,
        hits: ["微信号"],
        categories: ["traffic"],
        degraded: false,
      });

      const error = await service
        .create("host-1", validDto)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(UnprocessableEntityException);
      expect(errorShape(error)).toEqual({
        status: 422,
        code: "MODERATION_REJECTED",
      });
      // **活动不被创建** —— 检测必须在落库之前
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("封面图被判违规时应拒绝发布，且活动不被创建", async () => {
      const coverKey =
        "activities/2026/11/11111111-1111-4111-8111-111111111111.png";
      (moderation.checkCoverImage as jest.Mock).mockResolvedValue({
        passed: false,
        hits: ["图片中有二维码"],
        categories: ["traffic"],
        degraded: false,
      });

      const error = await service
        .create("host-1", { ...validDto, coverKey })
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "MODERATION_REJECTED",
      });
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("合规时应正常发布", async () => {
      (repository.create as jest.Mock).mockResolvedValue(makeRow());

      const result = await service.create("host-1", validDto);

      expect(result.id).toBe("activity-1");
      expect(moderation.checkText as jest.Mock).toHaveBeenCalled();
    });

    it("没有封面图时不做封面图检测", async () => {
      (repository.create as jest.Mock).mockResolvedValue(makeRow());

      await service.create("host-1", validDto);

      expect(moderation.checkCoverImage as jest.Mock).not.toHaveBeenCalled();
    });

    // 集合特征会被展示给**其他用户** —— 团长在里面写微信号 / 手机号，
    // 等于用平台自己的版面给站外引流（PRD §6 红线）。
    // 它只过规则层，不进 AI 语义层（理由见 activity.service.ts 的注释）。
    it("集合特征含微信号形态时应拒绝发布，且活动不被创建", async () => {
      const error = await service
        .create("host-1", {
          ...validDto,
          meetingFeature: "加我微信 zhouqi_0822 就行",
        })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(UnprocessableEntityException);
      expect(errorShape(error)).toEqual({
        status: 422,
        code: "MODERATION_REJECTED",
      });
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("集合特征含手机号形态时应拒绝发布，且活动不被创建", async () => {
      const error = await service
        .create("host-1", {
          ...validDto,
          meetingFeature: "打我电话 13800138000",
        })
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "MODERATION_REJECTED",
      });
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    // 0008b 加 venueNotes / equipmentNotes 时漏了这道检查 —— 老字段不是后门。
    // 这两个字段同样会展示给其他用户，写微信号就等于用平台版面给站外引流。
    it("场地设施说明含微信号形态时应拒绝发布，且活动不被创建", async () => {
      const error = await service
        .create("host-1", {
          ...validDto,
          venueNotes: "场地很好，详情加微信 zhouqi_0822",
        })
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "MODERATION_REJECTED",
      });
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("装备清单含手机号形态时应拒绝发布，且活动不被创建", async () => {
      const error = await service
        .create("host-1", {
          ...validDto,
          equipmentNotes: "球拍可租，联系 13800138000",
        })
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "MODERATION_REJECTED",
      });
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("被拒时错误里指明是**哪个字段**不合规", async () => {
      const error = (await service
        .create("host-1", {
          ...validDto,
          equipmentNotes: "球拍可租，联系 13800138000",
        })
        .catch((e: unknown) => e)) as {
        getResponse: () => { details?: { field?: string } };
      };

      expect(error.getResponse().details?.field).toBe("equipmentNotes");
    });

    it("省略集合特征时正常发布，且集合特征为 null", async () => {
      (repository.create as jest.Mock).mockResolvedValue(makeRow());

      const result = await service.create("host-1", validDto);

      expect(result.id).toBe("activity-1");
      expect(result.meetingFeature).toBeNull();
    });

    it("填了场地设施说明与装备清单时原样返回，省略时都是 null", async () => {
      (repository.create as jest.Mock).mockResolvedValue(
        makeRow({
          venueNotes: "配备中央空调与淋浴更衣室",
          equipmentNotes: "需自备羽毛球拍",
        }),
      );

      const filled = await service.create("host-1", {
        ...validDto,
        venueNotes: "配备中央空调与淋浴更衣室",
        equipmentNotes: "需自备羽毛球拍",
      });

      expect(filled.venueNotes).toBe("配备中央空调与淋浴更衣室");
      expect(filled.equipmentNotes).toBe("需自备羽毛球拍");

      (repository.create as jest.Mock).mockResolvedValue(makeRow());
      const omitted = await service.create("host-1", validDto);

      expect(omitted.venueNotes).toBeNull();
      expect(omitted.equipmentNotes).toBeNull();
    });

    it("填了集合特征时正常发布，且原样返回", async () => {
      (repository.create as jest.Mock).mockResolvedValue(
        makeRow({ meetingFeature: "穿蓝色冲锋衣，在 3 号场门口等" }),
      );

      const result = await service.create("host-1", {
        ...validDto,
        meetingFeature: "穿蓝色冲锋衣，在 3 号场门口等",
      });

      expect(result.meetingFeature).toBe("穿蓝色冲锋衣，在 3 号场门口等");
    });
  });

  // ---------------------------------------------------------------- AI 帮写（P3）

  describe("AI 帮写文案（P3）", () => {
    const request = {
      title: "周六羽毛球",
      description: "新手友好，自带球拍",
      category: "sports" as never,
      city: "上海",
    };

    it("模型正常返回时应透传标题、描述与标签", async () => {
      (ai.post as jest.Mock).mockResolvedValue({
        title: "周六滨江羽毛球新手局",
        description: "新手友好，自带球拍，场地费 AA。",
        tags: ["羽毛球", "新手"],
        engine: "ai",
      });

      const result = await service.copywriting(request);

      expect(result.title).toBe("周六滨江羽毛球新手局");
      expect(result.tags).toEqual(["羽毛球", "新手"]);
      expect(result.engine).toBe("ai");
      expect(result.degraded).toBe(false);
    });

    it("AI 不可用时应保留用户输入，而不是编造文案", async () => {
      (ai.post as jest.Mock).mockRejectedValue(new Error("ai-service 不可用"));

      const result = await service.copywriting(request);

      expect(result.engine).toBe("fallback");
      expect(result.degraded).toBe(true);
      expect(result.title).toBe(request.title);
      expect(result.description).toBe(request.description);
    });

    it("生成的文案含引流信息时应视为帮写失败，保留用户输入", async () => {
      (ai.post as jest.Mock).mockResolvedValue({
        title: "周六羽毛球局",
        description: "加微信 abc12345 报名",
        tags: [],
        engine: "ai",
      });

      const result = await service.copywriting(request);

      expect(result.engine).toBe("fallback");
      expect(result.description).toBe(request.description);
    });

    it("帮写不会顺手把活动发出去", async () => {
      (ai.post as jest.Mock).mockResolvedValue({
        title: "周六羽毛球局",
        description: "新手友好",
        tags: [],
        engine: "ai",
      });

      await service.copywriting(request);

      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });
  });
  // ---------------------------------------------------------------- 团长联系方式（0008c-1）

  describe("团长联系方式（0008c-1）", () => {
    it("带合法手机号发局时应发布成功 —— 不因手机号形态被当成引流拒掉", async () => {
      (repository.create as jest.Mock).mockResolvedValue(makeRow());

      const result = await service.create("host-1", {
        ...validDto,
        hostContactPhone: "13800138000",
      });

      expect(result.id).toBe("activity-1");
      // ⚠️ **关键断言**：它**没有**进合规规则层
      // —— 规则层里有手机号形态的检测规则，进去就会被拒。
      expect(moderation.checkText as jest.Mock).toHaveBeenCalledWith(
        expect.objectContaining({ title: "周末爬山" }),
        expect.anything(),
      );
    });

    it("团长联系方式写入的是**密文**（仓库层只见密文）", async () => {
      (repository.create as jest.Mock).mockResolvedValue(makeRow());

      await service.create("host-1", {
        ...validDto,
        hostContactPhone: "13800138000",
      });

      expect(crypto.encryptHostContact as jest.Mock).toHaveBeenCalledWith(
        "13800138000",
      );
      // 仓库收到的第 4 个参数是密文，不是明文
      const call = (repository.create as jest.Mock).mock.calls[0];
      expect(call[3]).toBe("enc:13800138000");
    });

    it("没填团长联系方式时拒绝发布且不落库（0013 起为必填），更不会加密空串", async () => {
      // ⚠️ 这条原来断言「没填就传 null」—— 0013 起**没有「没填」这条路径了**。
      // 保留「不加密空串」的意图：缺失就是缺失，不该落一个空值进库。
      const { hostContactPhone, ...withoutPhone } = validDto;
      void hostContactPhone;

      const error = await service
        .create("host-1", withoutPhone as never)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(UnprocessableEntityException);
      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
      expect(crypto.encryptHostContact as jest.Mock).not.toHaveBeenCalled();
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("标题只有空白字符时视为缺失（技术债 ⑯），活动不落库", async () => {
      const error = await service
        .create("host-1", { ...validDto, title: "   " })
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("标题会先 trim 再落库", async () => {
      (repository.create as jest.Mock).mockResolvedValue(makeRow());

      await service.create("host-1", { ...validDto, title: "  周末爬山  " });

      const call = (repository.create as jest.Mock).mock.calls[0];
      expect(call[1].title).toBe("周末爬山");
    });
  });

  describe("读取团长联系方式（0008c-1）", () => {
    beforeEach(() => {
      (repository.findHostContactFor as jest.Mock).mockReset();
    });

    it("已报名且团长填了号码时返回该手机号", async () => {
      (repository.findHostContactFor as jest.Mock).mockResolvedValue({
        enrolled: true,
        hostContactPhone: "enc:13800138000",
      });

      const result = await service.hostContact("activity-1", "user-1");

      expect(result).toEqual({ phone: "13800138000" });
    });

    it("已报名但团长没填号码时返回 phone: null（**历史活动**的读路径）", async () => {
      (repository.findHostContactFor as jest.Mock).mockResolvedValue({
        enrolled: true,
        // ⚠️ **读路径仍可能是 null** —— 0013 只收紧**写**路径，
        // 历史上没填号码的活动照样存在（seed 的 27 条就是）⇒ 这里必须是 null。
        hostContactPhone: null,
      });

      const result = await service.hostContact("activity-1", "user-1");

      expect(result).toEqual({ phone: null });
    });

    it("未报名时拒绝（403）—— 不泄露该活动有没有填联系方式", async () => {
      (repository.findHostContactFor as jest.Mock).mockResolvedValue({
        enrolled: false,
        hostContactPhone: null,
      });

      const error = await service
        .hostContact("activity-1", "user-1")
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 403,
        code: "ACTIVITY_NOT_ENROLLED",
      });
      expect(crypto.decryptHostContact as jest.Mock).not.toHaveBeenCalled();
    });

    it("活动不存在时是 404", async () => {
      (repository.findHostContactFor as jest.Mock).mockResolvedValue(null);

      const error = await service
        .hostContact("activity-1", "user-1")
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 404,
        code: "ACTIVITY_NOT_FOUND",
      });
    });

    it("解密失败时降级成 phone: null，**不抛错**（密钥轮换后旧密文解不开）", async () => {
      (repository.findHostContactFor as jest.Mock).mockResolvedValue({
        enrolled: true,
        hostContactPhone: "enc:13800138000",
      });
      (crypto.decryptHostContact as jest.Mock).mockImplementation(() => {
        throw new Error("Unsupported state or unable to authenticate data");
      });

      const result = await service.hostContact("activity-1", "user-1");

      // ⚠️ **不能是 500** —— 那是运维事件（密钥轮换），不是用户事件
      expect(result).toEqual({ phone: null });
    });
  });

  // ---------------------------------------------------------------- 封面图归属（技术债 ⑰）

  describe("封面图 key 的归属校验（技术债 ⑰）", () => {
    const coverKey =
      "activities/2026/11/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed.jpg";

    it("签发上传地址时记下归属（key → 用户）", async () => {
      (storage.createCoverUploadUrl as jest.Mock).mockResolvedValue({
        uploadUrl: "http://minio/put",
        coverKey,
        coverUrl: `http://localhost:9000/citybuddy/${coverKey}`,
        expiresIn: 900,
      });

      await service.createCoverUploadUrl("user-1", {
        fileName: "a.jpg",
        contentType: "image/jpeg",
        size: 1000,
      });

      expect(repository.recordCoverUpload as jest.Mock).toHaveBeenCalledWith(
        coverKey,
        "user-1",
      );
    });

    it("用**别人**签发的 key 发局时应拒绝（422），活动不落库", async () => {
      (repository.isCoverKeyOwnedBy as jest.Mock).mockResolvedValue(false);

      const error = await service
        .create("user-1", { ...validDto, coverKey })
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("查无此 key 也要拒绝 —— 只有本次用户自己签发过的才算数", async () => {
      (repository.isCoverKeyOwnedBy as jest.Mock).mockResolvedValue(false);

      const error = await service
        .create("user-1", { ...validDto, coverKey })
        .catch((e: unknown) => e);

      expect(errorShape(error).code).toBe("VALIDATION_ERROR");
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("用**自己**签发的 key 发局时应正常发布", async () => {
      (repository.isCoverKeyOwnedBy as jest.Mock).mockResolvedValue(true);
      (repository.create as jest.Mock).mockResolvedValue(makeRow());

      await service.create("user-1", { ...validDto, coverKey });

      expect(repository.create as jest.Mock).toHaveBeenCalled();
    });

    it("不传封面图时不查归属", async () => {
      (repository.create as jest.Mock).mockResolvedValue(makeRow());

      await service.create("user-1", validDto);

      expect(repository.isCoverKeyOwnedBy as jest.Mock).not.toHaveBeenCalled();
    });
  });

  // ------------------------------------------------- 官方活动发布的可选项（0007c）

  /**
   * 这一组断言的是 design.md D2 的核心承诺：
   * **官方发布与普通发布共用同一条链路，差异只有三点**
   * （isOfficial 强制、status 可为草稿、封面归属校验的主体是运营账号）。
   *
   * 尤其重要的是「合规检测不豁免」—— 官方局一样展示给 C 端用户，
   * 运营账号被盗或误粘贴引流文案的后果比用户发局更严重。
   */
  describe("官方活动发布的可选项（0007c）", () => {
    const coverKey =
      "activities/2026/11/1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed.jpg";

    it("传 isOfficial + draft 时，仓库收到 DRAFT 与官方标记", async () => {
      (repository.create as jest.Mock).mockResolvedValue(
        makeRow({ isOfficial: true, status: "DRAFT" }),
      );

      await service.create("official-host-1", validDto, {
        isOfficial: true,
        status: "draft",
      });

      expect(repository.create as jest.Mock).toHaveBeenCalledWith(
        "official-host-1",
        expect.anything(),
        { key: null, url: null },
        // ⚠️ 0013 起联系方式必填 ⇒ 第 4 个位置参数是**密文**，不再是 null
        "enc:13800138000",
        { isOfficial: true, status: "DRAFT" },
      );
    });

    it("传 isOfficial + open 时，仓库收到 OPEN", async () => {
      (repository.create as jest.Mock).mockResolvedValue(
        makeRow({ isOfficial: true }),
      );

      await service.create("official-host-1", validDto, {
        isOfficial: true,
        status: "open",
      });

      expect(repository.create as jest.Mock).toHaveBeenCalledWith(
        "official-host-1",
        expect.anything(),
        { key: null, url: null },
        // ⚠️ 0013 起联系方式必填 ⇒ 第 4 个位置参数是**密文**，不再是 null
        "enc:13800138000",
        { isOfficial: true, status: "OPEN" },
      );
    });

    it("官方发布**同样跑文本合规检测**（不豁免）", async () => {
      (repository.create as jest.Mock).mockResolvedValue(makeRow());

      await service.create("official-host-1", validDto, { isOfficial: true });

      expect(moderation.checkText as jest.Mock).toHaveBeenCalledTimes(1);
    });

    it("官方内容命中敏感词时拒绝发布，且活动不落库", async () => {
      (moderation.checkText as jest.Mock).mockResolvedValue({
        passed: false,
        hits: ["加微信"],
        categories: ["traffic"],
        degraded: false,
      });

      const error = await service
        .create("official-host-1", validDto, { isOfficial: true })
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "MODERATION_REJECTED",
      });
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("封面图归属按 coverOwnerId 校验，而不是 hostId（design.md D3）", async () => {
      (repository.isCoverKeyOwnedBy as jest.Mock).mockResolvedValue(true);
      (repository.create as jest.Mock).mockResolvedValue(makeRow());

      await service.create(
        "official-host-1",
        { ...validDto, coverKey },
        {
          coverOwnerId: "operator-1",
          isOfficial: true,
        },
      );

      // 上传的人是运营账号，活动的 host 是官方身份 —— 校验的主体必须是签发者
      expect(repository.isCoverKeyOwnedBy as jest.Mock).toHaveBeenCalledWith(
        coverKey,
        "operator-1",
      );
    });

    it("不传 coverOwnerId 时归属校验回落到 hostId（C 端行为不变）", async () => {
      (repository.isCoverKeyOwnedBy as jest.Mock).mockResolvedValue(true);
      (repository.create as jest.Mock).mockResolvedValue(makeRow());

      await service.create("user-1", { ...validDto, coverKey });

      expect(repository.isCoverKeyOwnedBy as jest.Mock).toHaveBeenCalledWith(
        coverKey,
        "user-1",
      );
    });

    it("封面图归属校验失败时拒绝发布（B 端护栏与 C 端一样强）", async () => {
      (repository.isCoverKeyOwnedBy as jest.Mock).mockResolvedValue(false);

      const error = await service
        .create(
          "official-host-1",
          { ...validDto, coverKey },
          { coverOwnerId: "operator-B", isOfficial: true },
        )
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "VALIDATION_ERROR",
      });
      expect(repository.create as jest.Mock).not.toHaveBeenCalled();
    });

    it("官方发布的必填校验与 C 端一致（开始时间已过照样拒）", async () => {
      const error = await service
        .create(
          "official-host-1",
          {
            ...validDto,
            scheduledAt: new Date(Date.now() - 1000).toISOString(),
          },
          { isOfficial: true },
        )
        .catch((e: unknown) => e);

      expect(errorShape(error)).toEqual({
        status: 422,
        code: "ACTIVITY_ALREADY_STARTED",
      });
    });
  });
});
