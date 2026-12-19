import { AdminService } from "../src/modules/admin/admin.service";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { AiServiceClient } from "../src/common/ai/ai-service.client";
import type { EmergencyContactService } from "../src/modules/emergency-contact/emergency-contact.service";
import type { CreditService } from "../src/modules/activity-feedback/credit.service";
import type { SensitiveWordLibraryService } from "../src/modules/moderation/sensitive-word-library.service";
import type { SecretCryptoService } from "../src/common/crypto/secret-crypto.service";
import type { ActivityService } from "../src/modules/activity/activity.service";
import type { DiscoveryService } from "../src/modules/discovery/discovery.service";

/**
 * 用户列表（0007 的 D2 配套）。
 *
 * 覆盖两件事：
 * 1. **手机号是掩码** —— 后端以前返回的是**密文**，运营看到的是一串乱码；
 * 2. **按手机号搜索走摘要** —— 密文每次加密都不同，`phone contains` 永远匹配不上。
 */

const USER_ID = "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8";

function makeService(
  options: {
    findMany?: jest.Mock;
    effectiveScores?: jest.Mock;
    decryptPhone?: jest.Mock;
    hashPhone?: jest.Mock;
    /** 用户总数（0011 的统计卡用） */
    count?: jest.Mock;
    /** 信用分均值（0011 的统计卡用） */
    aggregate?: jest.Mock;
  } = {},
) {
  const findMany =
    options.findMany ??
    jest.fn().mockResolvedValue([
      {
        id: USER_ID,
        nickname: "想运动的小林",
        phone: "v1.iv.cipher.tag",
        creditScore: 65,
        status: "ACTIVE",
        createdAt: new Date("2026-11-01T09:00:00Z"),
      },
    ]);
  const effectiveScores =
    options.effectiveScores ?? jest.fn().mockResolvedValue(new Map());
  const decryptPhone =
    options.decryptPhone ?? jest.fn().mockReturnValue("13800138000");
  const hashPhone = options.hashPhone ?? jest.fn().mockReturnValue("hash-abc");

  const prisma = {
    user: {
      findMany,
      count: options.count ?? jest.fn().mockResolvedValue(0),
      aggregate:
        options.aggregate ??
        jest.fn().mockResolvedValue({ _avg: { creditScore: null } }),
    },
  } as unknown as PrismaService;
  const credit = {
    effectiveScores,
  } as unknown as CreditService;

  const service = new AdminService(
    prisma,
    {} as unknown as EmergencyContactService,
    credit,
    {} as unknown as SensitiveWordLibraryService,
    { decryptPhone, hashPhone } as unknown as SecretCryptoService,
    // 官方活动发布复用的发布链路（0007c）—— 用户管理用例不碰它
    {} as unknown as ActivityService,
    // 调试台试跑复用的匹配链路（0010a）—— 用户管理用例不碰它
    {} as unknown as DiscoveryService,
    // AI 服务客户端（只用于健康探测，0010a）—— 用户管理用例不碰它
    {} as unknown as AiServiceClient,
  );

  return { service, findMany, effectiveScores, decryptPhone, hashPhone };
}

describe("AdminService —— 用户列表：手机号掩码", () => {
  it("返回的是**掩码**，不是密文也不是明文", async () => {
    const { service } = makeService();

    const { list } = await service.listUsers();

    expect(list[0].phone).toBe("138****8000");
    expect(list[0].phone).not.toContain("13800138000");
    expect(list[0].phone).not.toBe("v1.iv.cipher.tag");
  });

  it("解密失败时退化成 `****`，**不让整个列表挂掉**", async () => {
    const { service } = makeService({
      decryptPhone: jest.fn(() => {
        throw new Error("密钥已轮换");
      }),
    });

    const { list } = await service.listUsers();

    // ⚠️ **形态统一**：解不开也是 `-`（不是 `****`）——
    // 「有的 ****、有的 -」的混用会让运营以为有的号没打码
    expect(list[0].phone).toBe("-");
  });

  it("没有手机号时显示 `—`", async () => {
    const { service } = makeService({
      findMany: jest.fn().mockResolvedValue([
        {
          id: USER_ID,
          nickname: "没有手机号",
          phone: null,
          creditScore: 60,
          status: "ACTIVE",
          createdAt: new Date(),
        },
      ]),
    });

    const { list } = await service.listUsers();

    // ⚠️ **无手机号是 `-`**（统一形态，不是 `—`）
    expect(list[0].phone).toBe("-");
  });

  it("信用分用**有效值**（人工纠偏有效期内是调整值）", async () => {
    const { service } = makeService({
      effectiveScores: jest.fn().mockResolvedValue(new Map([[USER_ID, 85]])),
    });

    const { list } = await service.listUsers();

    expect(list[0].creditScore).toBe(85);
  });
});

describe("AdminService —— 用户列表：搜索", () => {
  it("关键词是**完整手机号**时按摘要精确匹配", async () => {
    const { service, findMany, hashPhone } = makeService();

    await service.listUsers("13800138000");

    expect(hashPhone).toHaveBeenCalledWith("13800138000");
    const where = findMany.mock.calls[0][0].where;
    expect(where.OR).toContainEqual({ phoneHash: "hash-abc" });
  });

  it("**不再**用 `phone contains` —— 密文每次加密都不同，contains 匹配不上", async () => {
    const { service, findMany } = makeService();

    await service.listUsers("13800138000");

    const where = findMany.mock.calls[0][0].where;
    // 昵称用 contains 是对的（明文）；**手机号**不能
    expect(where.OR).toContainEqual({
      nickname: { contains: "13800138000" },
    });
    expect(where.OR).not.toContainEqual({
      phone: { contains: "13800138000" },
    });
    expect(JSON.stringify(where)).not.toContain('"phone":{"contains"');
  });

  it("关键词**不是**完整手机号时只搜昵称", async () => {
    const { service, findMany, hashPhone } = makeService();

    await service.listUsers("小林");

    expect(hashPhone).not.toHaveBeenCalled();
    const where = findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([{ nickname: { contains: "小林" } }]);
  });

  it("没有关键词时不加任何条件", async () => {
    const { service, findMany } = makeService();

    await service.listUsers();

    expect(findMany.mock.calls[0][0].where).toEqual({});
  });
});

/**
 * 用户统计（0011）—— 用户页顶部那两张卡。
 *
 * ⚠️ **空库时平均分是 `null` 而不是 0** —— `null` = 「算不出平均分」，
 * `0` = 「平均分真的是 0」。定成 0 的话前端会把空态画成「平均 0 分」。
 */
describe("AdminService —— 用户统计", () => {
  it("总数与平均信用分都来自真实聚合", async () => {
    const { service } = makeService({
      count: jest.fn().mockResolvedValue(128),
      aggregate: jest.fn().mockResolvedValue({ _avg: { creditScore: 72.5 } }),
    });

    const stats = await service.userStats();

    expect(stats.totalUsers).toBe(128);
    expect(stats.averageCreditScore).toBe(72.5);
  });

  it("**空库 → 平均分是 null**（不是 0）", async () => {
    const { service } = makeService({
      count: jest.fn().mockResolvedValue(0),
      aggregate: jest.fn().mockResolvedValue({ _avg: { creditScore: null } }),
    });

    const stats = await service.userStats();

    expect(stats.totalUsers).toBe(0);
    expect(stats.averageCreditScore).toBeNull();
  });

  it("均值取的是 `users.credit_score` 列（**系统自动算分**）", async () => {
    const aggregate = jest
      .fn()
      .mockResolvedValue({ _avg: { creditScore: 60 } });
    const { service } = makeService({ aggregate });

    await service.userStats();

    expect(aggregate).toHaveBeenCalledWith({ _avg: { creditScore: true } });
  });
});

/**
 * 用户列表**分页**（0011 合并前验收修复）。
 *
 * ⚠️ **列表页必须分页** —— 此前 `take: 100` 截断，
 * 运营看不到第 101 条以后的人，也拿不到「总共有多少人」。
 */
describe("AdminService —— 用户列表：分页", () => {
  it("返回的是 `{ list, total }`，**不是裸数组**", async () => {
    const { service } = makeService({
      count: jest.fn().mockResolvedValue(128),
    });

    const result = await service.listUsers();

    expect(Array.isArray(result)).toBe(false);
    expect(result.total).toBe(128);
    expect(result.list).toHaveLength(1);
  });

  it("**total 用同一份过滤条件**（过滤后的总数，不是全表条数）", async () => {
    const count = jest.fn().mockResolvedValue(3);
    const { service } = makeService({ count });

    await service.listUsers("小林");

    expect(count).toHaveBeenCalledWith({
      where: { OR: [{ nickname: { contains: "小林" } }] },
    });
  });

  it("默认第 1 页、每页 20 条", async () => {
    const { service, findMany } = makeService();

    await service.listUsers();

    expect(findMany.mock.calls[0][0]).toMatchObject({
      skip: 0,
      take: 20,
    });
  });

  it("第 3 页每页 50 条 → `skip = 100`", async () => {
    const { service, findMany } = makeService();

    await service.listUsers(undefined, 3, 50);

    expect(findMany.mock.calls[0][0]).toMatchObject({
      skip: 100,
      take: 50,
    });
  });

  it("**越界参数被夹回合法区间**（脏查询串不能让接口 500）", async () => {
    const { service, findMany } = makeService();

    await service.listUsers(undefined, -3, 9999);

    expect(findMany.mock.calls[0][0]).toMatchObject({
      skip: 0,
      take: 100,
    });
  });
});

/**
 * 解封 —— `BANNED` → `ACTIVE`（0011 合并前验收修复）。
 *
 * ⚠️ 此前**只有封禁没有解封**：运营封错一个人就永远回不来（只能改库）。
 */
describe("AdminService —— 解封", () => {
  it("解封后状态回到 `ACTIVE`，并且**清空 `bannedUntil`**", async () => {
    const update = jest.fn().mockResolvedValue({
      id: USER_ID,
      nickname: "想运动的小林",
      status: "ACTIVE",
      bannedUntil: null,
    });
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: USER_ID }),
        update,
      },
    } as unknown as PrismaService;
    const service = new AdminService(
      prisma,
      {} as unknown as EmergencyContactService,
      {} as unknown as CreditService,
      {} as unknown as SensitiveWordLibraryService,
      {} as unknown as SecretCryptoService,
      {} as unknown as ActivityService,
      {} as unknown as DiscoveryService,
      {} as unknown as AiServiceClient,
    );

    const result = await service.unbanUser(USER_ID);

    expect(update).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: { status: "ACTIVE", bannedUntil: null },
      // ⚠️ **不回整行** —— 整行里有 `passwordHash` / `phoneHash`
      select: { id: true, nickname: true, status: true, bannedUntil: true },
    });
    expect(result.status).toBe("ACTIVE");
  });

  it("用户不存在 → 404 `USER_NOT_FOUND`", async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn(),
      },
    } as unknown as PrismaService;
    const service = new AdminService(
      prisma,
      {} as unknown as EmergencyContactService,
      {} as unknown as CreditService,
      {} as unknown as SensitiveWordLibraryService,
      {} as unknown as SecretCryptoService,
      {} as unknown as ActivityService,
      {} as unknown as DiscoveryService,
      {} as unknown as AiServiceClient,
    );

    await expect(service.unbanUser(USER_ID)).rejects.toThrow(/用户不存在/);
  });
});

/**
 * 用户详情（B 端「详情」抽屉）—— 基础信息 + 信用纠偏记录。
 *
 * ⚠️ **事后追溯**是这一块存在的唯一理由：
 * 纠偏的原因只在弹窗里填一次，填完就「没地方找」了。
 * 记录一直在 `credit_adjustments` 里，缺的是**能查到的入口**。
 */
describe("AdminService —— 用户详情", () => {
  /** 一条纠偏记录（含操作人）。 */
  function adjustment(overrides: Record<string, unknown> = {}) {
    return {
      id: "adj-1",
      userId: USER_ID,
      score: 77,
      reason: "线下配合度高",
      operatorId: "op-1",
      expiresAt: new Date("2027-01-18T06:42:26.194Z"),
      revokedAt: null,
      createdAt: new Date("2026-12-19T06:42:26.199Z"),
      operator: { id: "op-1", nickname: "林浩" },
      ...overrides,
    };
  }

  function makeDetailService(options: {
    user?: unknown;
    adjustments?: unknown[];
    manualRecords?: unknown[];
    effectiveScore?: number;
    autoScore?: number;
  }) {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(options.user ?? null),
      },
      creditAdjustment: {
        findMany: jest.fn().mockResolvedValue(options.adjustments ?? []),
      },
      creditRecord: {
        findMany: jest.fn().mockResolvedValue(options.manualRecords ?? []),
      },
    } as unknown as PrismaService;
    const credit = {
      effectiveScore: jest.fn().mockResolvedValue(options.effectiveScore ?? 77),
      computeAutoScore: jest.fn().mockResolvedValue(options.autoScore ?? 88),
    } as unknown as CreditService;
    const service = new AdminService(
      prisma,
      {} as unknown as EmergencyContactService,
      credit,
      {} as unknown as SensitiveWordLibraryService,
      {
        decryptPhone: jest.fn().mockReturnValue("13800138000"),
        hashPhone: jest.fn(),
      } as unknown as SecretCryptoService,
      {} as unknown as ActivityService,
      {} as unknown as DiscoveryService,
      {} as unknown as AiServiceClient,
    );
    return { service };
  }

  const USER = {
    id: USER_ID,
    nickname: "想运动的小林",
    phone: "v1.iv.cipher.tag",
    status: "ACTIVE",
    createdAt: new Date("2026-11-01T09:00:00Z"),
  };

  it("手机号是**掩码**（不是密文、不是明文）", async () => {
    const { service } = makeDetailService({ user: USER });

    const detail = await service.userDetail(USER_ID);

    expect(detail.phone).toBe("138****8000");
    expect(detail.phone).not.toContain("13800138000");
  });

  it("基础信息齐了：昵称 / 状态 / 注册时间 / 当前分 / 系统算分", async () => {
    const { service } = makeDetailService({
      user: USER,
      effectiveScore: 77,
      autoScore: 88,
    });

    const detail = await service.userDetail(USER_ID);

    expect(detail.nickname).toBe("想运动的小林");
    expect(detail.status).toBe("ACTIVE");
    expect(detail.createdAt).toBe("2026-11-01T09:00:00.000Z");
    // 当前分 = 有效分（人工纠偏生效中）；系统算分单列（过期后回归的就是它）
    expect(detail.creditScore).toBe(77);
    expect(detail.autoCreditScore).toBe(88);
  });

  it("纠偏记录带齐：时间 / 绝对值 / 原因 / 有效期 / 状态 / 操作人", async () => {
    const { service } = makeDetailService({
      user: USER,
      adjustments: [adjustment()],
    });

    const detail = await service.userDetail(USER_ID);

    expect(detail.adjustments).toHaveLength(1);
    const item = detail.adjustments[0];
    expect(item.score).toBe(77);
    expect(item.reason).toBe("线下配合度高");
    expect(item.expiresAt).toBe("2027-01-18T06:42:26.194Z");
    expect(item.createdAt).toBe("2026-12-19T06:42:26.199Z");
    expect(item.operator).toEqual({ id: "op-1", nickname: "林浩" });
    expect(item.effective).toBe(true);
    expect(item.status).toBe("ACTIVE");
  });

  it("**过期的记录也留着**，并标成「已过期 · 已回归自动算分」", async () => {
    const { service } = makeDetailService({
      user: USER,
      adjustments: [
        adjustment({
          expiresAt: new Date("2026-12-01T00:00:00Z"),
          createdAt: new Date("2026-11-20T00:00:00Z"),
        }),
      ],
    });

    const detail = await service.userDetail(USER_ID);

    expect(detail.adjustments).toHaveLength(1);
    expect(detail.adjustments[0].status).toBe("EXPIRED");
    expect(detail.adjustments[0].effective).toBe(false);
  });

  it("**撤销的记录标成 REVOKED**", async () => {
    const { service } = makeDetailService({
      user: USER,
      adjustments: [
        adjustment({ revokedAt: new Date("2026-12-20T00:00:00Z") }),
      ],
    });

    const detail = await service.userDetail(USER_ID);

    expect(detail.adjustments[0].status).toBe("REVOKED");
    expect(detail.adjustments[0].revokedAt).toBe("2026-12-20T00:00:00.000Z");
  });

  it("「调整前分数」按**同一时刻的变动记录**对齐（对不上就是 null，不猜）", async () => {
    const { service } = makeDetailService({
      user: USER,
      adjustments: [adjustment()],
      manualRecords: [
        {
          scoreBefore: 88,
          createdAt: new Date("2026-12-19T06:42:26.199Z"),
        },
        {
          scoreBefore: 60,
          createdAt: new Date("2026-01-01T00:00:00Z"),
        },
      ],
    });

    const detail = await service.userDetail(USER_ID);

    expect(detail.adjustments[0].scoreBefore).toBe(88);
  });

  it("没有对应的变动记录 → `scoreBefore` 是 null（**不编数字**）", async () => {
    const { service } = makeDetailService({
      user: USER,
      adjustments: [adjustment()],
    });

    const detail = await service.userDetail(USER_ID);

    expect(detail.adjustments[0].scoreBefore).toBeNull();
  });

  it("用户不存在 → 404 `USER_NOT_FOUND`", async () => {
    const { service } = makeDetailService({ user: null });

    await expect(service.userDetail(USER_ID)).rejects.toThrow(/用户不存在/);
  });
});
