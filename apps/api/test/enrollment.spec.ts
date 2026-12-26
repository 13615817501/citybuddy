import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { SecretCryptoService } from "../src/common/crypto/secret-crypto.service";
import { EmergencyContactRepository } from "../src/modules/emergency-contact/emergency-contact.repository";
import { EmergencyContactService } from "../src/modules/emergency-contact/emergency-contact.service";
import { EnrollmentRepository } from "../src/modules/enrollment/enrollment.repository";
import {
  EnrollmentService,
  toActivityParticipant,
} from "../src/modules/enrollment/enrollment.service";
import type { StorageService } from "../src/modules/storage/storage.service";
import type { PrismaService } from "../src/prisma/prisma.service";

/**
 * 报名链路（0006a）的单测。
 *
 * 覆盖的**不变量**：
 *   · 报名资格与占名额是**同一条带护栏的语句** —— 不是「先查后写」；
 *   · 护栏不成立时，错误码说的是**真正的原因**（已取消 / 已下架 / 已截止 / 名额满）；
 *   · 紧急联系人可以**复用**账号上已保存的，但「只给一个」不成立；
 *   · 名单**结构上**就装不下紧急联系人。
 *
 * ⚠️ **并发证明不了在这里做**：这里的 tx 是假的，`$transaction` 就是 `fn(tx)` ——
 * 它天然串行。真并发在**冒烟脚本**里打（真 HTTP + 真库）。
 * 这里断言的是**机制**（护栏在 where 里），与 `activity.repository.spec.ts` 同风格。
 */

const MASTER_KEY = Buffer.from(
  "0123456789abcdef0123456789abcdef",
  "utf8",
).toString("base64");

const USER_ID = "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8";
const OTHER_USER_ID = "4a2b3c5d-6e7f-4081-92a3-b4c5d6e7f809";

const config = {
  get: (key: string) =>
    key === "app.phoneEncryptionKey" ? MASTER_KEY : undefined,
} as unknown as ConfigService;

function makeCrypto(): SecretCryptoService {
  return new SecretCryptoService(config);
}

/** 取异常里的业务错误码与 HTTP 状态码。 */
function errorShape(error: unknown): { status: number; code: string } {
  const response = (
    error as { getResponse?: () => { code?: string } }
  ).getResponse?.();
  const status = (error as { getStatus?: () => number }).getStatus?.() ?? 0;
  return { status, code: response?.code ?? "" };
}

// ---------------------------------------------------------------------------
// Repository：资格判定与原子占名额
// ---------------------------------------------------------------------------

describe("EnrollmentRepository —— 报名资格判定与原子占名额", () => {
  const HOUR = 3600_000;

  interface ActivitySnapshot {
    capacity: number;
    enrolledCount: number;
    status: string;
    scheduledAt: Date;
  }

  function makeRepository(
    options: {
      activity?: ActivitySnapshot | null;
      /** 护栏命中的行数 —— 0 表示「没抢到名额」 */
      claimCount?: number;
      createError?: unknown;
    } = {},
  ) {
    const activity: ActivitySnapshot | null =
      options.activity === undefined
        ? {
            capacity: 10,
            enrolledCount: 1,
            status: "OPEN",
            scheduledAt: new Date(Date.now() + HOUR),
          }
        : options.activity;

    const tx = {
      activity: {
        findUnique: jest.fn().mockResolvedValue(activity),
        updateMany: jest.fn().mockResolvedValue({
          count: options.claimCount ?? 1,
        }),
      },
      enrollment: {
        create: options.createError
          ? jest.fn().mockRejectedValue(options.createError)
          : jest.fn().mockResolvedValue({
              id: "e-1",
              activityId: "a-1",
              userId: USER_ID,
              user: { nickname: "搭子" },
              status: "PENDING",
              emergencyContactName: "v1.a.b.c",
              emergencyContactPhone: "v1.d.e.f",
              agreementAcceptedAt: new Date(),
              createdAt: new Date(),
            }),
      },
      userEmergencyContact: {
        upsert: jest.fn().mockResolvedValue({}),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (fn: (arg: unknown) => unknown) => fn(tx)),
    } as unknown as PrismaService;

    return { repository: new EnrollmentRepository(prisma), prisma, tx };
  }

  const payload = {
    emergencyContactName: "v1.aaa.bbb.ccc",
    emergencyContactPhone: "v1.ddd.eee.fff",
    agreementAcceptedAt: new Date(),
  };

  it("资格判定与占名额是**同一条带护栏的语句**（不是先查后写）", async () => {
    const { repository, tx } = makeRepository();

    await repository.enrollWithQuota("a-1", USER_ID, payload);

    // 第一次 updateMany 就是「资格判定 + 占名额」——
    // 护栏与自增在同一条语句里，没有「判定过了、还没写」的那个窗口
    const [claimArgs] = tx.activity.updateMany.mock.calls[0];
    expect(claimArgs.where).toEqual(
      expect.objectContaining({
        id: "a-1",
        status: { notIn: ["CANCELLED", "OFFLINE"] },
        enrolledCount: { lt: 10 },
      }),
    );
    expect(claimArgs.where.scheduledAt.gt).toBeInstanceOf(Date);
    // 自增，不是「读出来 + 1」
    expect(claimArgs.data).toEqual({ enrolledCount: { increment: 1 } });
  });

  it("活动已取消 → 报名被拒，且账号级紧急联系人**不被写**", async () => {
    const { repository, tx } = makeRepository({
      activity: {
        capacity: 10,
        enrolledCount: 1,
        status: "CANCELLED",
        scheduledAt: new Date(Date.now() + HOUR),
      },
      claimCount: 0,
    });

    await expect(
      repository.enrollWithQuota("a-1", USER_ID, payload),
    ).rejects.toThrow("ACTIVITY_CANCELLED");
    expect(tx.userEmergencyContact.upsert).not.toHaveBeenCalled();
    expect(tx.enrollment.create).not.toHaveBeenCalled();
  });

  it("活动已强制下架 → 报名被拒", async () => {
    const { repository } = makeRepository({
      activity: {
        capacity: 10,
        enrolledCount: 1,
        status: "OFFLINE",
        scheduledAt: new Date(Date.now() + HOUR),
      },
      claimCount: 0,
    });

    await expect(
      repository.enrollWithQuota("a-1", USER_ID, payload),
    ).rejects.toThrow("ACTIVITY_OFFLINE");
  });

  it("活动已开始 → 报名被拒（ENROLLMENT_CLOSED）", async () => {
    const { repository } = makeRepository({
      activity: {
        capacity: 10,
        enrolledCount: 1,
        status: "OPEN",
        scheduledAt: new Date(Date.now() - HOUR),
      },
      claimCount: 0,
    });

    await expect(
      repository.enrollWithQuota("a-1", USER_ID, payload),
    ).rejects.toThrow("ENROLLMENT_CLOSED");
  });

  it("**恰好等于开始时刻**就算已开始 → 报名被拒（与取消侧同一口径）", async () => {
    const scheduledAt = new Date("2026-12-01T09:00:00Z");
    const { repository } = makeRepository({
      activity: {
        capacity: 10,
        enrolledCount: 1,
        status: "OPEN",
        scheduledAt,
      },
      claimCount: 0,
    });
    // 把「现在」冻结在**恰好等于开始时刻**的那一瞬间
    jest.spyOn(Date, "now").mockReturnValue(scheduledAt.getTime());

    await expect(
      repository.enrollWithQuota("a-1", USER_ID, payload),
    ).rejects.toThrow("ENROLLMENT_CLOSED");
    jest.restoreAllMocks();
  });

  it("已取消的活动**优先于**时间判定 —— 取消 + 已开始 → 报「已取消」不是「已截止」", async () => {
    const { repository } = makeRepository({
      activity: {
        capacity: 10,
        enrolledCount: 1,
        status: "CANCELLED",
        scheduledAt: new Date(Date.now() - HOUR),
      },
      claimCount: 0,
    });

    await expect(
      repository.enrollWithQuota("a-1", USER_ID, payload),
    ).rejects.toThrow("ACTIVITY_CANCELLED");
  });

  it("名额已满 → 报名被拒（ACTIVITY_FULL）", async () => {
    const { repository } = makeRepository({
      activity: {
        capacity: 10,
        enrolledCount: 10,
        status: "OPEN",
        scheduledAt: new Date(Date.now() + HOUR),
      },
      claimCount: 0,
    });

    await expect(
      repository.enrollWithQuota("a-1", USER_ID, payload),
    ).rejects.toThrow("ACTIVITY_FULL");
  });

  it("活动不存在 → 报名被拒", async () => {
    const { repository, tx } = makeRepository({ activity: null });

    await expect(
      repository.enrollWithQuota("a-1", USER_ID, payload),
    ).rejects.toThrow("ACTIVITY_NOT_FOUND");
    expect(tx.activity.updateMany).not.toHaveBeenCalled();
  });

  it("活动转 full 的那条语句**也带 status 护栏** —— 不会把并发发生的取消覆盖掉", async () => {
    const { repository, tx } = makeRepository();

    await repository.enrollWithQuota("a-1", USER_ID, payload);

    // 第二次 updateMany 是「转 full」
    const [fullArgs] = tx.activity.updateMany.mock.calls[1];
    expect(fullArgs.where.status).toEqual({
      notIn: ["CANCELLED", "OFFLINE"],
    });
    expect(fullArgs.data).toEqual({ status: "FULL" });
  });

  it("同一用户并发重复报名 → 唯一约束冲突映射成 ENROLLMENT_DUPLICATED", async () => {
    // 数据库唯一约束冲突的形状（Prisma 的 P2002）
    const { repository } = makeRepository({
      createError: Object.assign(new Error("Unique constraint failed"), {
        code: "P2002",
      }),
    });

    await expect(
      repository.enrollWithQuota("a-1", USER_ID, payload),
    ).rejects.toThrow("ENROLLMENT_DUPLICATED");
  });

  it("账号级紧急联系人与报名记录写在**同一个事务**里", async () => {
    const { repository, prisma, tx } = makeRepository();

    await repository.enrollWithQuota("a-1", USER_ID, payload);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.userEmergencyContact.upsert).toHaveBeenCalledTimes(1);
    const [args] = tx.userEmergencyContact.upsert.mock.calls[0];
    expect(args.where).toEqual({ userId: USER_ID });
    // 存的是**同一份密文**（不是明文）
    expect(args.create.name).toBe(payload.emergencyContactName);
    expect(args.create.phone).toBe(payload.emergencyContactPhone);
  });
});

// ---------------------------------------------------------------------------
// Service：报名错误码与紧急联系人复用
// ---------------------------------------------------------------------------

describe("EnrollmentService —— 报名错误码与紧急联系人复用", () => {
  interface Harness {
    service: EnrollmentService;
    enrollWithQuota: jest.Mock;
    emergencyContact: EmergencyContactService;
  }

  function makeService(
    options: {
      /** 账号上已保存的紧急联系人（明文）；null = 从没存过 */
      saved?: { name: string; phone: string } | null;
      repositoryError?: string;
      /** 活动发起人；默认不是本人（= 正常报名路径） */
      hostId?: string;
    } = {},
  ): Harness {
    const crypto = makeCrypto();
    const emergencyContactRepository = {
      findByUserId: jest.fn().mockResolvedValue(
        options.saved
          ? {
              userId: USER_ID,
              name: crypto.encryptEmergencyContact(options.saved.name),
              phone: crypto.encryptEmergencyContact(options.saved.phone),
              createdAt: new Date(),
              updatedAt: new Date(),
            }
          : null,
      ),
      upsertByUserId: jest.fn(),
      userExists: jest.fn().mockResolvedValue(true),
    } as unknown as EmergencyContactRepository;
    const emergencyContact = new EmergencyContactService(
      emergencyContactRepository,
      crypto,
    );

    const enrollWithQuota = jest
      .fn()
      .mockImplementation(
        async (
          _activityId: string,
          _userId: string,
          data: Record<string, unknown>,
        ) => {
          if (options.repositoryError) {
            throw new Error(options.repositoryError);
          }
          return {
            enrollment: {
              id: "e-1",
              activityId: "a-1",
              userId: USER_ID,
              user: { nickname: "搭子" },
              status: "PENDING",
              emergencyContactName: data.emergencyContactName,
              emergencyContactPhone: data.emergencyContactPhone,
              agreementAcceptedAt: new Date(),
              createdAt: new Date(),
            },
            enrolledCount: 1,
          };
        },
      );

    const repository = {
      findByActivityAndUser: jest.fn().mockResolvedValue(null),
      // ⚠️ **发起人校验**用这个（2026-12-22）：hostId 与报名人相同 ⇒ 拒绝自报名
      findActivityHostAndEnds: jest.fn().mockResolvedValue({
        hostId: options.hostId ?? "host-of-somebody-else",
        endsAt: new Date(Date.now() + 3600_000),
      }),
      enrollWithQuota,
      listByUser: jest.fn().mockResolvedValue([]),
    } as unknown as EnrollmentRepository;

    const storage = {
      buildExportKey: jest.fn().mockReturnValue("exports/test.csv"),
      uploadBuffer: jest
        .fn()
        .mockResolvedValue({ publicUrl: "https://example.com/test.csv" }),
    } as unknown as StorageService;

    return {
      service: new EnrollmentService(repository, emergencyContact, storage),
      enrollWithQuota,
      emergencyContact,
    };
  }

  it("发起人报名自己的活动 → 409 HOST_CANNOT_ENROLL_SELF", async () => {
    const { service, enrollWithQuota } = makeService({
      hostId: USER_ID, // 发起人 = 报名人
      saved: { name: "张阿姨", phone: "13800138000" },
    });

    const error = await service
      .enroll("a-1", USER_ID, { agreementAccepted: true } as never)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConflictException);
    expect(errorShape(error)).toEqual({
      status: 409,
      code: "HOST_CANNOT_ENROLL_SELF",
    });
    // ⚠️ **不能占名额** —— 被拒在事务之前
    expect(enrollWithQuota).not.toHaveBeenCalled();
  });

  it("未勾选免责协议 → 422 AGREEMENT_REQUIRED", async () => {
    const { service, enrollWithQuota } = makeService();

    const error = await service
      .enroll("a-1", USER_ID, { agreementAccepted: false } as never)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect(errorShape(error)).toEqual({
      status: 422,
      code: "AGREEMENT_REQUIRED",
    });
    expect(enrollWithQuota).not.toHaveBeenCalled();
  });

  it("两个紧急联系人字段都没填、账号上存过 → **复用**已保存的那份", async () => {
    const { service, enrollWithQuota } = makeService({
      saved: { name: "妈妈", phone: "13800138000" },
    });

    const result = await service.enroll("a-1", USER_ID, {
      agreementAccepted: true,
    } as never);

    // 复用的值写进了报名快照（**当时的那一份**）
    const data = enrollWithQuota.mock.calls[0][2];
    expect(data.emergencyContactName).not.toBe("妈妈");
    expect(data.emergencyContactPhone).not.toBe("13800138000");
    expect(data.emergencyContactName.startsWith("v1.")).toBe(true);
    // 本人视角看到的姓名是**复用过来的**那个
    expect(result.emergencyContactName).toBe("妈妈");
    expect(result.emergencyContactPhone).toBe("******");
  });

  it("两个都没填、账号上也**从没存过** → 422 EMERGENCY_CONTACT_REQUIRED，并指明缺失项", async () => {
    const { service, enrollWithQuota } = makeService({ saved: null });

    const error = await service
      .enroll("a-1", USER_ID, { agreementAccepted: true } as never)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect(errorShape(error)).toEqual({
      status: 422,
      code: "EMERGENCY_CONTACT_REQUIRED",
    });
    const details = (
      error as { getResponse?: () => { details?: { missing: string[] } } }
    ).getResponse?.().details;
    expect(details?.missing).toEqual([
      "emergencyContactName",
      "emergencyContactPhone",
    ]);
    expect(enrollWithQuota).not.toHaveBeenCalled();
  });

  it("只给了姓名 → 拒绝并指明缺的是电话（不拿已存的拼半新半旧）", async () => {
    const { service, enrollWithQuota } = makeService({
      saved: { name: "妈妈", phone: "13800138000" },
    });

    const error = await service
      .enroll("a-1", USER_ID, {
        emergencyContactName: "爸爸",
        agreementAccepted: true,
      } as never)
      .catch((e: unknown) => e);

    expect(errorShape(error)).toEqual({
      status: 422,
      code: "EMERGENCY_CONTACT_REQUIRED",
    });
    const details = (
      error as { getResponse?: () => { details?: { missing: string[] } } }
    ).getResponse?.().details;
    expect(details?.missing).toEqual(["emergencyContactPhone"]);
    expect(enrollWithQuota).not.toHaveBeenCalled();
  });

  it("只给了电话 → 拒绝并指明缺的是姓名", async () => {
    const { service } = makeService({
      saved: { name: "妈妈", phone: "13800138000" },
    });

    const error = await service
      .enroll("a-1", USER_ID, {
        emergencyContactPhone: "13800138000",
        agreementAccepted: true,
      } as never)
      .catch((e: unknown) => e);

    const details = (
      error as { getResponse?: () => { details?: { missing: string[] } } }
    ).getResponse?.().details;
    expect(details?.missing).toEqual(["emergencyContactName"]);
  });

  it("两个都填了 → 用本次的，并以本次为准更新账号上已保存的", async () => {
    const { service, enrollWithQuota } = makeService({
      saved: { name: "妈妈", phone: "13800138000" },
    });

    await service.enroll("a-1", USER_ID, {
      emergencyContactName: "爸爸",
      emergencyContactPhone: "13900139000",
      agreementAccepted: true,
    } as never);

    const data = enrollWithQuota.mock.calls[0][2];
    expect(data.emergencyContactName).not.toBe("爸爸");
    expect(data.emergencyContactPhone).not.toBe("13900139000");
  });

  it("活动已开始 → 422 ENROLLMENT_CLOSED", async () => {
    const { service } = makeService({ repositoryError: "ENROLLMENT_CLOSED" });

    const error = await service
      .enroll("a-1", USER_ID, {
        emergencyContactName: "妈妈",
        emergencyContactPhone: "13800138000",
        agreementAccepted: true,
      } as never)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect(errorShape(error)).toEqual({
      status: 422,
      code: "ENROLLMENT_CLOSED",
    });
  });

  it("活动已取消 → 409 ACTIVITY_CANCELLED", async () => {
    const { service } = makeService({ repositoryError: "ACTIVITY_CANCELLED" });

    const error = await service
      .enroll("a-1", USER_ID, {
        emergencyContactName: "妈妈",
        emergencyContactPhone: "13800138000",
        agreementAccepted: true,
      } as never)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConflictException);
    expect(errorShape(error)).toEqual({
      status: 409,
      code: "ACTIVITY_CANCELLED",
    });
  });

  it("活动已强制下架 → 409 ACTIVITY_OFFLINE", async () => {
    const { service } = makeService({ repositoryError: "ACTIVITY_OFFLINE" });

    const error = await service
      .enroll("a-1", USER_ID, {
        emergencyContactName: "妈妈",
        emergencyContactPhone: "13800138000",
        agreementAccepted: true,
      } as never)
      .catch((e: unknown) => e);

    expect(errorShape(error)).toEqual({
      status: 409,
      code: "ACTIVITY_OFFLINE",
    });
  });

  it("名额已满 → 409 ACTIVITY_FULL", async () => {
    const { service } = makeService({ repositoryError: "ACTIVITY_FULL" });

    const error = await service
      .enroll("a-1", USER_ID, {
        emergencyContactName: "妈妈",
        emergencyContactPhone: "13800138000",
        agreementAccepted: true,
      } as never)
      .catch((e: unknown) => e);

    expect(errorShape(error)).toEqual({
      status: 409,
      code: "ACTIVITY_FULL",
    });
  });

  it("重复报名 → 409 ENROLLMENT_DUPLICATED", async () => {
    const { service } = makeService({
      repositoryError: "ENROLLMENT_DUPLICATED",
    });

    const error = await service
      .enroll("a-1", USER_ID, {
        emergencyContactName: "妈妈",
        emergencyContactPhone: "13800138000",
        agreementAccepted: true,
      } as never)
      .catch((e: unknown) => e);

    expect(errorShape(error)).toEqual({
      status: 409,
      code: "ENROLLMENT_DUPLICATED",
    });
  });

  it("活动不存在 → 404 ACTIVITY_NOT_FOUND", async () => {
    const { service } = makeService({
      repositoryError: "ACTIVITY_NOT_FOUND",
    });

    const error = await service
      .enroll("a-1", USER_ID, {
        emergencyContactName: "妈妈",
        emergencyContactPhone: "13800138000",
        agreementAccepted: true,
      } as never)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(NotFoundException);
    expect(errorShape(error)).toEqual({
      status: 404,
      code: "ACTIVITY_NOT_FOUND",
    });
  });
});

// ---------------------------------------------------------------------------
// Repository：名单
// ---------------------------------------------------------------------------

describe("EnrollmentRepository —— 按活动列报名人", () => {
  function makeRepository() {
    const findMany = jest.fn().mockResolvedValue([]);
    const findUnique = jest.fn().mockResolvedValue({ id: "a-1" });
    const prisma = {
      enrollment: { findMany },
      activity: { findUnique },
    } as unknown as PrismaService;

    return {
      repository: new EnrollmentRepository(prisma),
      findMany,
      findUnique,
    };
  }

  it("**已取消的报名不在名单里** —— where 排除了 CANCELLED", async () => {
    const { repository, findMany } = makeRepository();

    await repository.listByActivity("a-1");

    const [args] = findMany.mock.calls[0];
    expect(args.where).toEqual({
      activityId: "a-1",
      status: { not: "CANCELLED" },
    });
  });

  it("名单要带出**头像**，且按报名时间正序", async () => {
    const { repository, findMany } = makeRepository();

    await repository.listByActivity("a-1");

    const [args] = findMany.mock.calls[0];
    expect(args.include.user.select).toEqual({
      nickname: true,
      avatarUrl: true,
      // 名单里显示「信用94 · 新手友好」那一类 —— 信用分与偏好标签也要带出来
      creditScore: true,
      preferenceSubTags: true,
    });
    expect(args.orderBy).toEqual({ createdAt: "asc" });
  });

  it("活动存在与否单独判定（名单为空 ≠ 活动不存在）", async () => {
    const { repository, findUnique } = makeRepository();

    await expect(repository.activityExists("a-1")).resolves.toBe(true);
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: "a-1" },
      select: { id: true },
    });

    findUnique.mockResolvedValue(null);
    await expect(repository.activityExists("a-2")).resolves.toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 名单：结构上就装不下联系方式
// ---------------------------------------------------------------------------

describe("toActivityParticipant —— 名单的安全默认值", () => {
  const row = {
    id: "e-1",
    activityId: "a-1",
    userId: OTHER_USER_ID,
    user: { nickname: "搭子", avatarUrl: "http://cdn/avatar.jpg" },
    status: "CONFIRMED",
    emergencyContactName: "v1.aaa.bbb.ccc",
    emergencyContactPhone: "v1.ddd.eee.fff",
    agreementAcceptedAt: new Date("2026-11-01T09:00:00Z"),
    createdAt: new Date("2026-11-01T09:00:00Z"),
  };

  it("名单项**没有**紧急联系人姓名 / 电话这两个键", () => {
    const participant = toActivityParticipant(row as never);

    expect(Object.keys(participant)).not.toContain("emergencyContactName");
    expect(Object.keys(participant)).not.toContain("emergencyContactPhone");
    expect(Object.keys(participant)).not.toContain("agreementAcceptedAt");
  });

  it("名单项含昵称、头像、报名状态与报名时间", () => {
    const participant = toActivityParticipant(row as never);

    expect(participant).toEqual({
      userId: OTHER_USER_ID,
      userNickname: "搭子",
      userAvatarUrl: "http://cdn/avatar.jpg",
      status: "confirmed",
      createdAt: "2026-11-01T09:00:00.000Z",
    });
  });

  it("名单里**看不到**任何人的紧急联系人明文", () => {
    const crypto = makeCrypto();
    const withPlain = {
      ...row,
      emergencyContactName: crypto.encryptEmergencyContact("张三"),
      emergencyContactPhone: crypto.encryptEmergencyContact("13800000000"),
    };

    const serialized = JSON.stringify(
      toActivityParticipant(withPlain as never),
    );

    expect(serialized).not.toContain("张三");
    expect(serialized).not.toContain("13800000000");
  });
});

describe("EnrollmentService —— 按活动列报名人", () => {
  function makeService(
    options: {
      exists?: boolean;
      rows?: unknown[];
    } = {},
  ) {
    const listByActivity = jest.fn().mockResolvedValue(options.rows ?? []);
    const repository = {
      activityExists: jest.fn().mockResolvedValue(options.exists ?? true),
      listByActivity,
    } as unknown as EnrollmentRepository;

    const crypto = makeCrypto();
    const emergencyContact = new EmergencyContactService(
      {
        findByUserId: jest.fn().mockResolvedValue(null),
        upsertByUserId: jest.fn(),
        userExists: jest.fn().mockResolvedValue(true),
      } as unknown as EmergencyContactRepository,
      crypto,
    );

    const storage = {
      buildExportKey: jest.fn().mockReturnValue("exports/test.csv"),
      uploadBuffer: jest
        .fn()
        .mockResolvedValue({ publicUrl: "https://example.com/test.csv" }),
    } as unknown as StorageService;

    return {
      service: new EnrollmentService(repository, emergencyContact, storage),
      listByActivity,
    };
  }

  it("活动不存在 → 404 ACTIVITY_NOT_FOUND（与「名单为空」区分开）", async () => {
    const { service } = makeService({ exists: false });

    const error = await service.listByActivity("a-1").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(NotFoundException);
    expect(errorShape(error)).toEqual({
      status: 404,
      code: "ACTIVITY_NOT_FOUND",
    });
  });

  it("名单里不含紧急联系人", async () => {
    const { service } = makeService({
      rows: [
        {
          id: "e-1",
          activityId: "a-1",
          userId: OTHER_USER_ID,
          user: { nickname: "搭子", avatarUrl: null },
          status: "PENDING",
          emergencyContactName: "v1.a.b.c",
          emergencyContactPhone: "v1.d.e.f",
          agreementAcceptedAt: new Date(),
          createdAt: new Date(),
        },
      ],
    });

    const participants = await service.listByActivity("a-1");

    expect(participants).toHaveLength(1);
    expect(Object.keys(participants[0])).not.toContain("emergencyContactName");
  });
});

// ---------------------------------------------------------------------------
// 「我参与的活动」读模型（0015）—— 一次查询带出活动标题与开始时间
// ---------------------------------------------------------------------------

describe("EnrollmentRepository —— 按用户取报名（我的报名列表）", () => {
  function makeRepository() {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      enrollment: { findMany },
    } as unknown as PrismaService;

    return { repository: new EnrollmentRepository(prisma), findMany };
  }

  it("**一次查询**里 join 出活动标题与开始时间（不是逐条取详情）", async () => {
    const { repository, findMany } = makeRepository();

    await repository.listByUser(USER_ID);

    // ⚠️ **只查一次** —— N+1 会被这条断言逮住
    expect(findMany).toHaveBeenCalledTimes(1);

    const [args] = findMany.mock.calls[0];
    expect(args.where).toEqual({ userId: USER_ID });
    expect(args.include.activity.select).toEqual({
      title: true,
      scheduledAt: true,
    });
  });

  it("按报名时间倒序（最近报的在前）", async () => {
    const { repository, findMany } = makeRepository();

    await repository.listByUser(USER_ID);

    const [args] = findMany.mock.calls[0];
    expect(args.orderBy).toEqual({ createdAt: "desc" });
  });
});

describe("EnrollmentService —— 我的报名列表带上活动信息", () => {
  function makeService(rows: unknown[]) {
    const listByUser = jest.fn().mockResolvedValue(rows);
    const repository = { listByUser } as unknown as EnrollmentRepository;
    const emergencyContact = {
      decryptContactName: jest.fn().mockReturnValue("张三"),
    } as unknown as EmergencyContactService;
    const storage = {} as StorageService;

    return {
      service: new EnrollmentService(repository, emergencyContact, storage),
      listByUser,
    };
  }

  function makeRow(activity: unknown) {
    return {
      id: "e-1",
      activityId: "a-1",
      userId: USER_ID,
      user: { nickname: "搭子" },
      status: "CONFIRMED",
      activity,
      emergencyContactName: "v1.a.b.c",
      emergencyContactPhone: "v1.d.e.f",
      agreementAcceptedAt: new Date("2026-11-01T09:00:00Z"),
      createdAt: new Date("2026-11-01T09:00:00Z"),
    };
  }

  it("带上活动的**当前**标题与开始时间", async () => {
    const { service } = makeService([
      makeRow({
        title: "周六羽毛球局",
        scheduledAt: new Date("2026-12-01T09:00:00Z"),
      }),
    ]);

    const result = await service.listMine(USER_ID);

    expect(result).toHaveLength(1);
    expect(result[0].activityTitle).toBe("周六羽毛球局");
    expect(result[0].activityStartsAt).toBe("2026-12-01T09:00:00.000Z");
  });

  it("活动已被删除 → 标题与时间是 **null**（不是空字符串）", async () => {
    const { service } = makeService([makeRow(null)]);

    const result = await service.listMine(USER_ID);

    expect(result[0].activityTitle).toBeNull();
    expect(result[0].activityStartsAt).toBeNull();
  });

  it("**只查一次**（查询次数不随报名条数增长）", async () => {
    const { service, listByUser } = makeService([
      makeRow({ title: "A", scheduledAt: new Date() }),
      makeRow({ title: "B", scheduledAt: new Date() }),
      makeRow({ title: "C", scheduledAt: new Date() }),
    ]);

    await service.listMine(USER_ID);

    expect(listByUser).toHaveBeenCalledTimes(1);
  });
});
