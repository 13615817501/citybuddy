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

    const rows = await service.listUsers();

    expect(rows[0].phone).toBe("138****8000");
    expect(rows[0].phone).not.toContain("13800138000");
    expect(rows[0].phone).not.toBe("v1.iv.cipher.tag");
  });

  it("解密失败时退化成 `****`，**不让整个列表挂掉**", async () => {
    const { service } = makeService({
      decryptPhone: jest.fn(() => {
        throw new Error("密钥已轮换");
      }),
    });

    const rows = await service.listUsers();

    expect(rows[0].phone).toBe("****");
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

    const rows = await service.listUsers();

    expect(rows[0].phone).toBe("—");
  });

  it("信用分用**有效值**（人工纠偏有效期内是调整值）", async () => {
    const { service } = makeService({
      effectiveScores: jest.fn().mockResolvedValue(new Map([[USER_ID, 85]])),
    });

    const rows = await service.listUsers();

    expect(rows[0].creditScore).toBe(85);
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
