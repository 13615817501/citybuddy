/**
 * 取消报名（0020）的单测。
 *
 * 覆盖的**不变量**：
 *   · 释放名额是**一条带护栏的语句**（`enrolled_count > 0` 防超减），不是「先查后写」；
 *   · **先 CAS 抢占取消权、再释放名额** —— 否则并发重复取消会**双释放**名额；
 *   · 时间边界用**活动的开始时刻**（含恰好等于那一刻 ⇒ 不可取消）；
 *   · 已取消 / 未报名 / 活动已取消 / 活动已下架 ⇒ 各有各的码，**名额不发生变化**；
 *   · 满员活动因取消回到可报名（`FULL → OPEN`），且回退语句**也带 status 护栏**。
 *
 * ⚠️ **并发证明不了在这里做**（同 `enrollment.spec.ts` 的说明）：
 * 这里的 tx 是假的、`$transaction` 就是 `fn(tx)`，天然串行。
 * 这里断言的是**机制**（护栏在 where 里、语句的先后顺序）。
 */
import { ConflictException, NotFoundException } from "@nestjs/common";
import { UnprocessableEntityException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { SecretCryptoService } from "../src/common/crypto/secret-crypto.service";
import { EmergencyContactRepository } from "../src/modules/emergency-contact/emergency-contact.repository";
import { EmergencyContactService } from "../src/modules/emergency-contact/emergency-contact.service";
import { EnrollmentRepository } from "../src/modules/enrollment/enrollment.repository";
import { EnrollmentService } from "../src/modules/enrollment/enrollment.service";
import type { StorageService } from "../src/modules/storage/storage.service";
import type { PrismaService } from "../src/prisma/prisma.service";

const MASTER_KEY = Buffer.from(
  "0123456789abcdef0123456789abcdef",
  "utf8",
).toString("base64");

const USER_ID = "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8";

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
// Repository：抢取消权 + 原子释放名额
// ---------------------------------------------------------------------------

describe("EnrollmentRepository —— 取消报名与原子释放名额", () => {
  const HOUR = 3600_000;

  interface ActivitySnapshot {
    capacity: number;
    enrolledCount: number;
    status: string;
    scheduledAt: Date;
  }

  interface EnrollmentSnapshot {
    id: string;
    activityId: string;
    userId: string;
    status: string;
    user: { nickname: string };
    emergencyContactName: string;
    emergencyContactPhone: string;
    agreementAcceptedAt: Date;
    createdAt: Date;
  }

  function makeRepository(
    options: {
      activity?: ActivitySnapshot | null;
      enrollment?: EnrollmentSnapshot | null;
      /** 释放名额那条语句命中的行数 —— 0 表示「没释放成」 */
      releaseCount?: number;
      /** 抢占取消权那条语句命中的行数 —— 0 表示「别人已经取消过了」 */
      claimCount?: number;
    } = {},
  ) {
    const activity: ActivitySnapshot | null =
      options.activity === undefined
        ? {
            capacity: 5,
            enrolledCount: 3,
            status: "OPEN",
            scheduledAt: new Date(Date.now() + HOUR),
          }
        : options.activity;

    const enrollment: EnrollmentSnapshot | null =
      options.enrollment === undefined
        ? {
            id: "e-1",
            activityId: "a-1",
            userId: USER_ID,
            status: "PENDING",
            user: { nickname: "搭子" },
            emergencyContactName: "v1.aaa.bbb.ccc",
            emergencyContactPhone: "v1.ddd.eee.fff",
            agreementAcceptedAt: new Date(),
            createdAt: new Date(),
          }
        : options.enrollment;

    const tx = {
      activity: {
        findUnique: jest.fn().mockResolvedValue(activity),
        updateMany: jest
          .fn()
          .mockResolvedValue({ count: options.releaseCount ?? 1 }),
      },
      enrollment: {
        findUnique: jest.fn().mockImplementation(async () => enrollment),
        updateMany: jest.fn().mockImplementation(async () => {
          const count = options.claimCount ?? 1;
          // 模拟数据库：抢占成功就把状态改成 CANCELLED
          if (count > 0 && enrollment) enrollment.status = "CANCELLED";
          return { count };
        }),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (fn: (arg: unknown) => unknown) => fn(tx)),
    } as unknown as PrismaService;

    return { repository: new EnrollmentRepository(prisma), prisma, tx };
  }

  it("释放名额是**一条带护栏的语句**（`enrolled_count > 0` 防超减）", async () => {
    const { repository, tx } = makeRepository();

    await repository.cancelWithQuotaRelease("a-1", USER_ID);

    // 第一次 activity.updateMany 就是「释放名额」
    const [releaseArgs] = tx.activity.updateMany.mock.calls[0];
    expect(releaseArgs.where).toEqual(
      expect.objectContaining({
        id: "a-1",
        status: { notIn: ["CANCELLED", "OFFLINE"] },
        enrolledCount: { gt: 0 },
      }),
    );
    expect(releaseArgs.where.scheduledAt.gt).toBeInstanceOf(Date);
    // 减一，不是「读出来 - 1」
    expect(releaseArgs.data).toEqual({ enrolledCount: { decrement: 1 } });
  });

  it("**先 CAS 抢占取消权、再释放名额** —— 并发重复取消只会释放一次", async () => {
    const { repository, tx } = makeRepository();

    await repository.cancelWithQuotaRelease("a-1", USER_ID);

    // 抢取消权的那条语句：护栏是「还没被取消」
    const [claimArgs] = tx.enrollment.updateMany.mock.calls[0];
    expect(claimArgs.where).toEqual(
      expect.objectContaining({
        activityId: "a-1",
        userId: USER_ID,
        status: { not: "CANCELLED" },
      }),
    );
    expect(claimArgs.data).toEqual({ status: "CANCELLED" });
  });

  it("⚠️ **顺序是关键**：报名行的 CAS 必须**先于**名额的释放", async () => {
    // 反过来（先减名额、再置已取消）⇒ 两个并发取消会各减一次名额
    // —— `enrolled_count > 0` 挡不住这个（人数 5 → 3，只取消了一人）。
    const { repository, tx } = makeRepository();
    const order: string[] = [];
    tx.enrollment.updateMany.mockImplementation(async () => {
      order.push("claim");
      return { count: 1 };
    });
    tx.activity.updateMany.mockImplementation(async () => {
      order.push("release");
      return { count: 1 };
    });

    await repository.cancelWithQuotaRelease("a-1", USER_ID);

    expect(order.slice(0, 2)).toEqual(["claim", "release"]);
  });

  it("抢占取消权没抢到（并发被别人取消掉了）→ 幂等 ENROLLMENT_CANCELLED，**名额不动**", async () => {
    const { repository, tx } = makeRepository({ claimCount: 0 });

    await expect(
      repository.cancelWithQuotaRelease("a-1", USER_ID),
    ).rejects.toThrow("ENROLLMENT_CANCELLED");
    expect(tx.activity.updateMany).not.toHaveBeenCalled();
  });

  it("报名已取消 → 幂等 ENROLLMENT_CANCELLED，**名额不动**", async () => {
    const { repository, tx } = makeRepository({
      enrollment: {
        id: "e-1",
        activityId: "a-1",
        userId: USER_ID,
        status: "CANCELLED",
        user: { nickname: "搭子" },
        emergencyContactName: "v1.aaa.bbb.ccc",
        emergencyContactPhone: "v1.ddd.eee.fff",
        agreementAcceptedAt: new Date(),
        createdAt: new Date(),
      },
    });

    await expect(
      repository.cancelWithQuotaRelease("a-1", USER_ID),
    ).rejects.toThrow("ENROLLMENT_CANCELLED");
    expect(tx.activity.updateMany).not.toHaveBeenCalled();
  });

  it("未报名 → ENROLLMENT_NOT_FOUND，**名额不动**", async () => {
    const { repository, tx } = makeRepository({ enrollment: null });

    await expect(
      repository.cancelWithQuotaRelease("a-1", USER_ID),
    ).rejects.toThrow("ENROLLMENT_NOT_FOUND");
    expect(tx.activity.updateMany).not.toHaveBeenCalled();
  });

  it("活动已开始 → ENROLLMENT_CANCEL_CLOSED，**不做任何写**", async () => {
    const { repository, tx } = makeRepository({
      activity: {
        capacity: 5,
        enrolledCount: 3,
        status: "OPEN",
        scheduledAt: new Date(Date.now() - HOUR),
      },
    });

    await expect(
      repository.cancelWithQuotaRelease("a-1", USER_ID),
    ).rejects.toThrow("ENROLLMENT_CANCEL_CLOSED");
    expect(tx.enrollment.updateMany).not.toHaveBeenCalled();
    expect(tx.activity.updateMany).not.toHaveBeenCalled();
  });

  it("**恰好等于开始时刻**即不可取消（与报名侧同一口径）", async () => {
    const scheduledAt = new Date("2026-12-01T09:00:00Z");
    const { repository } = makeRepository({
      activity: {
        capacity: 5,
        enrolledCount: 3,
        status: "OPEN",
        scheduledAt,
      },
    });
    jest.spyOn(Date, "now").mockReturnValue(scheduledAt.getTime());

    await expect(
      repository.cancelWithQuotaRelease("a-1", USER_ID),
    ).rejects.toThrow("ENROLLMENT_CANCEL_CLOSED");
    jest.restoreAllMocks();
  });

  it("活动不存在 → ACTIVITY_NOT_FOUND", async () => {
    const { repository } = makeRepository({ activity: null });

    await expect(
      repository.cancelWithQuotaRelease("a-1", USER_ID),
    ).rejects.toThrow("ACTIVITY_NOT_FOUND");
  });

  it("活动已取消 → ACTIVITY_CANCELLED（**优先于**时间判定）", async () => {
    const { repository } = makeRepository({
      activity: {
        capacity: 5,
        enrolledCount: 3,
        status: "CANCELLED",
        scheduledAt: new Date(Date.now() - HOUR),
      },
    });

    await expect(
      repository.cancelWithQuotaRelease("a-1", USER_ID),
    ).rejects.toThrow("ACTIVITY_CANCELLED");
  });

  it("活动已下架 → ACTIVITY_OFFLINE", async () => {
    const { repository } = makeRepository({
      activity: {
        capacity: 5,
        enrolledCount: 3,
        status: "OFFLINE",
        scheduledAt: new Date(Date.now() + HOUR),
      },
    });

    await expect(
      repository.cancelWithQuotaRelease("a-1", USER_ID),
    ).rejects.toThrow("ACTIVITY_OFFLINE");
  });

  it("满员回退 FULL → OPEN，且那条语句**也带 status 护栏**", async () => {
    const { repository, tx } = makeRepository({
      activity: {
        capacity: 5,
        enrolledCount: 5,
        status: "FULL",
        scheduledAt: new Date(Date.now() + HOUR),
      },
    });

    await repository.cancelWithQuotaRelease("a-1", USER_ID);

    // 第二次 activity.updateMany 是「回退」
    const [revertArgs] = tx.activity.updateMany.mock.calls[1];
    expect(revertArgs.where).toEqual(
      expect.objectContaining({
        id: "a-1",
        status: "FULL",
        enrolledCount: { lt: 5 },
      }),
    );
    expect(revertArgs.data).toEqual({ status: "OPEN" });
  });

  it("释放名额没命中时，**重新读一次**说清原因（并发取消活动 → ACTIVITY_CANCELLED）", async () => {
    const { repository, tx } = makeRepository({ releaseCount: 0 });
    // 第二次 activity.findUnique 是「读原因」那一次 —— 返回已取消的活动
    tx.activity.findUnique
      .mockResolvedValueOnce({
        capacity: 5,
        enrolledCount: 3,
        status: "OPEN",
        scheduledAt: new Date(Date.now() + HOUR),
      })
      .mockResolvedValueOnce({
        capacity: 5,
        enrolledCount: 3,
        status: "CANCELLED",
        scheduledAt: new Date(Date.now() + HOUR),
      });

    await expect(
      repository.cancelWithQuotaRelease("a-1", USER_ID),
    ).rejects.toThrow("ACTIVITY_CANCELLED");
  });

  it("名额计数已经是 0 → **不减也不报错**，报名照样取消（不出现负数）", async () => {
    const { repository, tx } = makeRepository({
      activity: {
        capacity: 5,
        enrolledCount: 0,
        status: "OPEN",
        scheduledAt: new Date(Date.now() + HOUR),
      },
      releaseCount: 0,
    });

    const row = await repository.cancelWithQuotaRelease("a-1", USER_ID);
    expect(row.status).toBe("CANCELLED");
    // 只调了「释放」与「回退」两条 —— 没有第三条「再减一次」
    expect(tx.activity.updateMany).toHaveBeenCalledTimes(2);
  });

  it("全过程在**同一个事务**里", async () => {
    const { repository, prisma } = makeRepository();

    await repository.cancelWithQuotaRelease("a-1", USER_ID);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Service：错误码 → HTTP
// ---------------------------------------------------------------------------

describe("EnrollmentService —— 取消报名的错误码", () => {
  function makeService(options: { repositoryError?: string } = {}): {
    service: EnrollmentService;
    cancelWithQuotaRelease: jest.Mock;
  } {
    const crypto = makeCrypto();
    const emergencyContactRepository = {
      findByUserId: jest.fn().mockResolvedValue(null),
      upsertByUserId: jest.fn(),
      userExists: jest.fn().mockResolvedValue(true),
    } as unknown as EmergencyContactRepository;
    const emergencyContact = new EmergencyContactService(
      emergencyContactRepository,
      crypto,
    );

    const cancelWithQuotaRelease = jest.fn().mockImplementation(async () => {
      if (options.repositoryError) {
        throw new Error(options.repositoryError);
      }
      return {
        id: "e-1",
        activityId: "a-1",
        userId: USER_ID,
        user: { nickname: "搭子" },
        status: "CANCELLED",
        // 密文（本人视角解出来是「张阿姨」）
        emergencyContactName: crypto.encryptEmergencyContact("张阿姨"),
        emergencyContactPhone: "v1.ddd.eee.fff",
        agreementAcceptedAt: new Date(),
        createdAt: new Date(),
      };
    });

    const repository = {
      cancelWithQuotaRelease,
    } as unknown as EnrollmentRepository;

    const storage = {
      buildExportKey: jest.fn().mockReturnValue("exports/test.csv"),
      uploadBuffer: jest
        .fn()
        .mockResolvedValue({ publicUrl: "https://example.com/test.csv" }),
    } as unknown as StorageService;

    return {
      service: new EnrollmentService(repository, emergencyContact, storage),
      cancelWithQuotaRelease,
    };
  }

  it("取消成功 → 返回的报名状态是 `cancelled`", async () => {
    const { service } = makeService();

    const result = await service.cancel("a-1", USER_ID);

    expect(result.status).toBe("cancelled");
    expect(result.activityId).toBe("a-1");
  });

  it("取消成功 → **本人视角**带出紧急联系人姓名（电话仍是掩码）", async () => {
    const { service } = makeService();

    const result = await service.cancel("a-1", USER_ID);

    expect(result.emergencyContactName).toBe("张阿姨");
    expect(result.emergencyContactPhone).toBe("******");
  });

  it("活动已开始 → 422 ENROLLMENT_CANCEL_CLOSED", async () => {
    const { service } = makeService({
      repositoryError: "ENROLLMENT_CANCEL_CLOSED",
    });

    const error = await service.cancel("a-1", USER_ID).catch((e) => e);
    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect(errorShape(error)).toEqual({
      status: 422,
      code: "ENROLLMENT_CANCEL_CLOSED",
    });
  });

  it("重复取消 → 409 ENROLLMENT_CANCELLED", async () => {
    const { service } = makeService({
      repositoryError: "ENROLLMENT_CANCELLED",
    });

    const error = await service.cancel("a-1", USER_ID).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(errorShape(error)).toEqual({
      status: 409,
      code: "ENROLLMENT_CANCELLED",
    });
  });

  it("未报名 → 404 ENROLLMENT_NOT_FOUND", async () => {
    const { service } = makeService({
      repositoryError: "ENROLLMENT_NOT_FOUND",
    });

    const error = await service.cancel("a-1", USER_ID).catch((e) => e);
    expect(error).toBeInstanceOf(NotFoundException);
    expect(errorShape(error)).toEqual({
      status: 404,
      code: "ENROLLMENT_NOT_FOUND",
    });
  });

  it("活动已取消 → 409 ACTIVITY_CANCELLED", async () => {
    const { service } = makeService({ repositoryError: "ACTIVITY_CANCELLED" });

    const error = await service.cancel("a-1", USER_ID).catch((e) => e);
    expect(errorShape(error)).toEqual({
      status: 409,
      code: "ACTIVITY_CANCELLED",
    });
  });
});
