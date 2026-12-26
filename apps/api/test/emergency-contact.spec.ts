import { NotFoundException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { SecretCryptoService } from "../src/common/crypto/secret-crypto.service";
import { AdminService } from "../src/modules/admin/admin.service";
import { EmergencyContactRepository } from "../src/modules/emergency-contact/emergency-contact.repository";
import { EmergencyContactService } from "../src/modules/emergency-contact/emergency-contact.service";
import { CreditService } from "../src/modules/activity-feedback/credit.service";
import type { SensitiveWordLibraryService } from "../src/modules/moderation/sensitive-word-library.service";
import type { ActivityService } from "../src/modules/activity/activity.service";
import type { DiscoveryService } from "../src/modules/discovery/discovery.service";
import { EnrollmentRepository } from "../src/modules/enrollment/enrollment.repository";
import {
  EnrollmentService,
  toEnrollment,
} from "../src/modules/enrollment/enrollment.service";
import type { StorageService } from "../src/modules/storage/storage.service";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { AiServiceClient } from "../src/common/ai/ai-service.client";

/**
 * 紧急联系人的单测（0004b）。
 *
 * 覆盖的**不变量**：
 *   · 落库的是密文，明文只在本人 / 平台的授权出口出现；
 *   · 报名记录里紧急联系人**默认不带**（安全默认值）——0006a 接名单接口时不改代码也安全；
 *   · 报名与账号级紧急联系人**原子**写入（报名被拒 ⇒ 账号上的记录不变）；
 *   · 平台可查，普通用户查不到。
 */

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

interface ContactRow {
  userId: string;
  name: string;
  phone: string;
  createdAt: Date;
  updatedAt: Date;
}

interface ServiceHarness {
  service: EmergencyContactService;
  findByUserId: jest.Mock;
  upsertByUserId: jest.Mock;
  userExists: jest.Mock;
  crypto: SecretCryptoService;
}

function makeService(
  options: { row?: ContactRow | null; exists?: boolean } = {},
): ServiceHarness {
  const crypto = makeCrypto();
  const findByUserId = jest
    .fn()
    .mockResolvedValue(options.row === undefined ? null : options.row);
  const upsertByUserId = jest
    .fn()
    .mockImplementation(
      async (userId: string, data: { name: string; phone: string }) => ({
        userId,
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    );
  const userExists = jest.fn().mockResolvedValue(options.exists ?? true);

  const repository = {
    findByUserId,
    upsertByUserId,
    userExists,
  } as unknown as EmergencyContactRepository;

  return {
    service: new EmergencyContactService(repository, crypto),
    findByUserId,
    upsertByUserId,
    userExists,
    crypto,
  };
}

describe("EmergencyContactService —— 本人可见", () => {
  it("查自己的紧急联系人，返回明文", async () => {
    const { crypto } = makeService();
    // 直接构造一条已加密的记录
    const encrypted = {
      userId: USER_ID,
      name: crypto.encryptEmergencyContact("妈妈"),
      phone: crypto.encryptEmergencyContact("13800138000"),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const harness = makeService({ row: encrypted });

    const contact = await harness.service.mine(USER_ID);
    expect(contact).toEqual({ name: "妈妈", phone: "13800138000" });
  });

  it("没填过紧急联系人 → 404，且错误码是 EMERGENCY_CONTACT_NOT_FOUND", async () => {
    const { service } = makeService({ row: null });

    await expect(service.mine(USER_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.mine(USER_ID)).rejects.toMatchObject({
      response: { code: "EMERGENCY_CONTACT_NOT_FOUND" },
    });
  });

  it("保存时写进库的是密文，返回给本人的是明文", async () => {
    const { service, upsertByUserId } = makeService();

    const contact = await service.save(USER_ID, {
      name: "妈妈",
      phone: "13800138000",
    });

    expect(contact).toEqual({ name: "妈妈", phone: "13800138000" });

    const [userId, data] = upsertByUserId.mock.calls[0];
    expect(userId).toBe(USER_ID);
    expect(data.name).not.toBe("妈妈");
    expect(data.phone).not.toBe("13800138000");
    expect(data.name.startsWith("v1.")).toBe(true);
    expect(data.phone.startsWith("v1.")).toBe(true);
  });

  it("再次保存以本次填写为准（覆盖）", async () => {
    const { service, upsertByUserId } = makeService();

    await service.save(USER_ID, { name: "妈妈", phone: "13800138000" });
    await service.save(USER_ID, { name: "爸爸", phone: "13900139000" });

    expect(upsertByUserId).toHaveBeenCalledTimes(2);
    const [, data] = upsertByUserId.mock.calls[1];
    expect(data.name).not.toBe("爸爸");
  });
});

describe("EmergencyContactService —— 平台可见", () => {
  it("平台按用户查，返回明文", async () => {
    const { crypto } = makeService();
    const encrypted = {
      userId: USER_ID,
      name: crypto.encryptEmergencyContact("妈妈"),
      phone: crypto.encryptEmergencyContact("13800138000"),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const harness = makeService({ row: encrypted });

    const contact = await harness.service.forPlatform(USER_ID);
    expect(contact).toEqual({ name: "妈妈", phone: "13800138000" });
  });

  it("用户不存在 → 404 USER_NOT_FOUND（与「还没填」区分开）", async () => {
    const { service, userExists } = makeService({ row: null, exists: false });

    await expect(service.forPlatform(USER_ID)).rejects.toMatchObject({
      response: { code: "USER_NOT_FOUND" },
    });
    expect(userExists).toHaveBeenCalledWith(USER_ID);
  });

  it("用户存在但没填 → 404 EMERGENCY_CONTACT_NOT_FOUND", async () => {
    const { service } = makeService({ row: null, exists: true });

    await expect(service.forPlatform(USER_ID)).rejects.toMatchObject({
      response: { code: "EMERGENCY_CONTACT_NOT_FOUND" },
    });
  });
});

describe("AdminService —— 平台端点", () => {
  it("把查询交给紧急联系人服务（鉴权在控制器那一层）", async () => {
    const forPlatform = jest
      .fn()
      .mockResolvedValue({ name: "妈妈", phone: "13800138000" });
    const admin = new AdminService(
      {} as unknown as PrismaService,
      { forPlatform } as unknown as EmergencyContactService,
      {} as unknown as CreditService,
      {} as unknown as SensitiveWordLibraryService,
      {} as unknown as SecretCryptoService,
      // 官方活动发布复用的发布链路（0007c）—— 紧急联系人用例不碰它
      {} as unknown as ActivityService,
      // 调试台试跑复用的匹配链路（0010a）—— 紧急联系人用例不碰它
      {} as unknown as DiscoveryService,
      // AI 服务客户端（只用于健康探测，0010a）—— 紧急联系人用例不碰它
      {} as unknown as AiServiceClient,
    );

    const result = await admin.emergencyContact(USER_ID);

    expect(forPlatform).toHaveBeenCalledWith(USER_ID);
    expect(result).toEqual({ name: "妈妈", phone: "13800138000" });
  });
});

describe("toEnrollment —— 紧急联系人的可见性（安全默认值）", () => {
  const row = {
    id: "e-1",
    activityId: "a-1",
    userId: USER_ID,
    user: { nickname: "搭子" },
    status: "CONFIRMED",
    emergencyContactName: "v1.aaa.bbb.ccc.ddd",
    emergencyContactPhone: "v1.eee.fff.ggg.hhh",
    agreementAcceptedAt: new Date("2026-11-01T09:00:00Z"),
    createdAt: new Date("2026-11-01T09:00:00Z"),
  };

  it("**默认不带**紧急联系人姓名 —— 名单场景直接复用也不会泄漏", () => {
    const result = toEnrollment(row as never);
    expect(result.emergencyContactName).toBeNull();
  });

  it("电话恒为掩码，任何视角都一样", () => {
    expect(toEnrollment(row as never).emergencyContactPhone).toBe("******");
    expect(
      toEnrollment(row as never, { emergencyContactName: "妈妈" })
        .emergencyContactPhone,
    ).toBe("******");
  });

  it("本人视角才带出明文姓名", () => {
    const result = toEnrollment(row as never, {
      emergencyContactName: "妈妈",
    });
    expect(result.emergencyContactName).toBe("妈妈");
  });
});

describe("EnrollmentService —— 报名路径加密", () => {
  function makeEnrollmentService(options: { rows?: unknown[] } = {}) {
    const enrollWithQuota = jest
      .fn()
      .mockImplementation(
        async (
          _activityId: string,
          _userId: string,
          data: Record<string, unknown>,
        ) => ({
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
        }),
      );
    const listByUser = jest.fn().mockResolvedValue(options.rows ?? []);
    const repository = {
      findByActivityAndUser: jest.fn().mockResolvedValue(null),
      // ⚠️ **发起人校验**（2026-12-22）：hostId ≠ 报名人 ⇒ 走正常报名路径
      findActivityHostAndEnds: jest.fn().mockResolvedValue({
        hostId: "host-of-somebody-else",
        endsAt: new Date(Date.now() + 3600_000),
      }),
      enrollWithQuota,
      listByUser,
    } as unknown as EnrollmentRepository;

    const emergencyContact = makeService().service;
    const storage = {
      buildExportKey: jest.fn().mockReturnValue("exports/test.csv"),
      uploadBuffer: jest
        .fn()
        .mockResolvedValue({ publicUrl: "https://example.com/test.csv" }),
    } as unknown as StorageService;
    const service = new EnrollmentService(
      repository,
      emergencyContact,
      storage,
    );
    return { service, enrollWithQuota, listByUser };
  }

  it("交给 repository 的是**密文**，不是明文", async () => {
    const { service, enrollWithQuota } = makeEnrollmentService();

    await service.enroll("a-1", USER_ID, {
      emergencyContactName: "妈妈",
      emergencyContactPhone: "13800138000",
      agreementAccepted: true,
    } as never);

    const data = enrollWithQuota.mock.calls[0][2];
    expect(data.emergencyContactName).not.toBe("妈妈");
    expect(data.emergencyContactPhone).not.toBe("13800138000");
    expect(data.emergencyContactName.startsWith("v1.")).toBe(true);
  });

  it("返回给本人的报名记录带姓名、电话是掩码", async () => {
    const { service } = makeEnrollmentService();

    const result = await service.enroll("a-1", USER_ID, {
      emergencyContactName: "妈妈",
      emergencyContactPhone: "13800138000",
      agreementAccepted: true,
    } as never);

    expect(result.emergencyContactName).toBe("妈妈");
    expect(result.emergencyContactPhone).toBe("******");
  });

  it("我的报名列表：姓名解密成明文，电话仍是掩码", async () => {
    const crypto = makeCrypto();
    const { service } = makeEnrollmentService({
      rows: [
        {
          id: "e-1",
          activityId: "a-1",
          userId: USER_ID,
          user: { nickname: "搭子" },
          status: "PENDING",
          emergencyContactName: crypto.encryptEmergencyContact("妈妈"),
          emergencyContactPhone: crypto.encryptEmergencyContact("13800138000"),
          agreementAcceptedAt: new Date(),
          createdAt: new Date(),
        },
      ],
    });

    const [result] = await service.listMine(USER_ID);
    expect(result.emergencyContactName).toBe("妈妈");
    expect(result.emergencyContactPhone).toBe("******");
  });
});

describe("EnrollmentRepository —— 报名与账号级紧急联系人原子写入", () => {
  function makeRepository(options: { full?: boolean } = {}) {
    const tx = {
      activity: {
        findUnique: jest.fn().mockResolvedValue({
          capacity: 10,
          enrolledCount: options.full ? 10 : 1,
          status: "OPEN",
          scheduledAt: new Date(Date.now() + 3600_000),
        }),
        // 护栏命中 0 行 = 没抢到名额（0006a 起是「资格判定 + 占名额」同一条语句）
        updateMany: jest
          .fn()
          .mockResolvedValue({ count: options.full ? 0 : 1 }),
      },
      enrollment: {
        create: jest.fn().mockResolvedValue({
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

  it("名额已满 → 报名被拒，账号级紧急联系人**不被写**", async () => {
    const { repository, tx } = makeRepository({ full: true });

    await expect(
      repository.enrollWithQuota("a-1", USER_ID, payload),
    ).rejects.toThrow("ACTIVITY_FULL");
    expect(tx.userEmergencyContact.upsert).not.toHaveBeenCalled();
  });

  it("活动不存在 → 报名被拒，账号级紧急联系人**不被写**", async () => {
    const { repository, tx } = makeRepository();
    tx.activity.findUnique.mockResolvedValue(null);

    await expect(
      repository.enrollWithQuota("a-1", USER_ID, payload),
    ).rejects.toThrow("ACTIVITY_NOT_FOUND");
    expect(tx.userEmergencyContact.upsert).not.toHaveBeenCalled();
  });
});

describe("decryptContactName —— 密文解不开时降级成 null（不抛）", () => {
  /**
   * ⚠️ **这是 0015 顺手撞出来的既有缺陷**（不是 0015 引入的）：
   * 密钥轮换 / 密文损坏时，`decryptContactName` 原来直接抛
   * ⇒ `GET /enrollments/mine` 整个 500 ⇒ 个人中心**整页**显示
   * 「服务暂时不可用」，连带**其它正常**的报名也一起看不到。
   *
   * ⇒ 口径与 `hostContactPhone` 一致：**解不开 = 「尚未提供」= `null`**。
   */
  it("密文解不开 → 返回 null，**不抛**", () => {
    const { service } = makeService();

    // ⚠️ 用一个**别的密钥**加密出来的密文（当前 key 解不开）
    const otherKey = Buffer.from(
      "ffffffffffffffffffffffffffffffff",
      "utf8",
    ).toString("base64");
    const otherCrypto = new SecretCryptoService({
      get: (key: string) =>
        key === "app.phoneEncryptionKey" ? otherKey : undefined,
    } as unknown as ConfigService);
    const cipher = otherCrypto.encryptEmergencyContact("妈妈");

    expect(() => service.decryptContactName(cipher)).not.toThrow();
    expect(service.decryptContactName(cipher)).toBeNull();
  });

  it("密文解得开 → 照常返回明文（没把正常路径也降级掉）", () => {
    const { service, crypto } = makeService();

    const cipher = crypto.encryptEmergencyContact("妈妈");

    expect(service.decryptContactName(cipher)).toBe("妈妈");
  });
});
