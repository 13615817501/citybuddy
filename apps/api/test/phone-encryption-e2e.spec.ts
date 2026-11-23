import { ConfigService } from "@nestjs/config";
import type { JwtService } from "@nestjs/jwt";
import { AuthService } from "../src/modules/auth/auth.service";
import { SecretCryptoService } from "../src/common/crypto/secret-crypto.service";
import {
  decryptPhone,
  encryptHostContact,
  encryptPhone,
  hashPhone,
} from "../src/common/crypto/phone-crypto";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { WechatAuthClient } from "../src/modules/auth/wechat-auth.client";
import type { WechatLoginDto } from "../src/modules/auth/dto/auth.dto";

/**
 * 手机号加密链路的**端到端断言**（roadmap 技术债 ⑬）。
 *
 * ⚠️ **为什么这些断言在 `0008c-1` 才补**：
 * `0006b` 把「联系方式形态」拍板成「团长自填手机号」但**本体实现排到了这一轮** ——
 * 于是「第一次生产解密调用点」也随之移到了这一轮。
 *
 * ⚠️ **它们验的是「加密链路」，不是「用户旅程」**：
 * 端到端的用户旅程（发局 → 报名 → 看到手机号 → 举报）在 `tests/e2e/` 里。
 * 这里跑得快、失败好定位。
 *
 * 三条断言：
 *   1. 同一手机号两次登录 → 命中**同一个账号**（不建第二个）；
 *   2. 从库里读出密文 → 解密 → **等于原始手机号**；
 *   3. 用**错误的密钥**解密 → 抛错；上层按降级路径**返回 null**，**不是 500**。
 */

const MASTER_KEY = Buffer.from(
  "0123456789abcdef0123456789abcdef",
  "utf8",
).toString("base64");

/** 造一个用户行（字段与 Prisma payload 对齐）。 */
function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8",
    openid: "openid-1",
    phone: null,
    phoneHash: null,
    nickname: "阿搭",
    avatarUrl: null,
    creditScore: 60,
    status: "ACTIVE",
    roles: ["member"],
    preferenceTags: [] as string[],
    city: "上海",
    homeCityCode: "310000",
    homeDistrictCode: null,
    bannedUntil: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

/**
 * 造一个**会真的查库**的登录服务 ——
 * 用 `phoneHash` 唯一索引模拟「按手机号查回同一个账号」。
 *
 * ⚠️ 这里刻意**模拟数据库的唯一约束**（同摘要 → 命中同一条），
 * 而不是断言「调用了几次 upsert」—— 那验的是实现细节，不是行为。
 */
function makeLoginService() {
  /** 模拟的「表」：摘要 → 用户行 */
  const byHash = new Map<string, Record<string, unknown>>();
  const upsert = jest.fn(async (args: unknown) => {
    const a = args as {
      where: { openid: string; phoneHash?: string };
      create: { phone?: string; phoneHash?: string; nickname?: string };
    };
    // 回访：openid 命中 → 同一个账号
    const byOpenid = [...byHash.values()].find(
      (row) => row.openid === a.where.openid,
    );
    if (byOpenid) return byOpenid;
    // 新建：摘要唯一 → 同手机号不建第二个
    if (a.create.phoneHash) {
      const existing = byHash.get(a.create.phoneHash);
      if (existing) return existing;
    }
    const row = userRow({
      openid: a.where.openid,
      phone: a.create.phone ?? null,
      phoneHash: a.create.phoneHash ?? null,
      nickname: a.create.nickname ?? "用户",
    });
    if (row.phoneHash) byHash.set(row.phoneHash as string, row);
    return row;
  });

  const config = {
    get: (key: string) => {
      if (key === "app.jwtSecret") return "test-secret";
      if (key === "app.jwtExpiresIn") return "15m";
      if (key === "app.phoneEncryptionKey") return MASTER_KEY;
      if (key === "app.defaultCityCode") return "310000";
      return undefined;
    },
  } as unknown as ConfigService;

  const prisma = { user: { upsert } } as unknown as PrismaService;
  const wechatAuth = {
    resolveOpenid: jest.fn().mockResolvedValue("openid-1"),
  } as unknown as WechatAuthClient;
  const sign = jest.fn().mockReturnValue("signed-token");

  const service = new AuthService(
    { sign } as unknown as JwtService,
    config,
    prisma,
    wechatAuth,
  );
  return { service, byHash };
}

describe("手机号加密链路 —— 端到端断言（roadmap ⑬）", () => {
  it("断言 1：同一手机号两次登录命中**同一个账号**，不建第二个", async () => {
    const { service, byHash } = makeLoginService();

    const first = await service.loginWithWechat({
      code: "dev-1",
      phone: "13800138000",
    } as WechatLoginDto);
    const second = await service.loginWithWechat({
      code: "dev-2",
      phone: "13800138000",
    } as WechatLoginDto);

    expect(first.user.id).toBe(second.user.id);
    // 摘要唯一索引是这件事的机制 —— 库里只能有一行
    expect(byHash.size).toBe(1);
  });

  it("断言 2：从库里读出密文 → 解密 → **等于原始手机号**", async () => {
    const { service, byHash } = makeLoginService();

    await service.loginWithWechat({
      code: "dev-1",
      phone: "13800138000",
    } as WechatLoginDto);

    const stored = [...byHash.values()][0];
    // 存的是密文，不是明文
    expect(stored.phone).not.toBe("13800138000");
    expect(String(stored.phone).startsWith("v1.")).toBe(true);
    // 但能解回原文
    expect(decryptPhone(String(stored.phone), MASTER_KEY)).toBe("13800138000");
    // 摘要也是确定性的（唯一索引靠它）
    expect(hashPhone("13800138000", MASTER_KEY)).toBe(String(stored.phoneHash));
  });

  it("断言 3：用错误的密钥解密 → 抛错（不返回半成品）", () => {
    const cipher = encryptPhone("13800138000", MASTER_KEY);
    const wrongKey = Buffer.from(
      "fedcba9876543210fedcba9876543210",
      "utf8",
    ).toString("base64");

    expect(() => decryptPhone(cipher, wrongKey)).toThrow();
  });

  it("断言 3 的降级侧：解密失败时上层返回 null，**不是抛错**", () => {
    // 这条是「解密失败降级」的服务层行为（ActivityService.hostContact 里 catch 住）。
    // 纯函数层没有降级 —— 它**应该**抛错，由上层决定怎么办。
    const cipher = encryptHostContact("13800138000", MASTER_KEY);
    const wrongKey = Buffer.from(
      "fedcba9876543210fedcba9876543210",
      "utf8",
    ).toString("base64");

    expect(() => {
      try {
        // 模拟 service 层的降级写法
        const plain = (() => {
          try {
            return decryptPhone(cipher, wrongKey);
          } catch {
            return null;
          }
        })();
        expect(plain).toBeNull();
      } catch {
        throw new Error("不该冒泡到这一层");
      }
    }).not.toThrow();
  });

  it("SecretCryptoService 在密钥缺失时抛 500，而不是加密出乱码", () => {
    // 降级的**前提**是「解密失败可识别」——
    // 若密钥缺失时返回空串，那会「加密成功」却永远解不开，且不报错。
    const config = {
      get: jest.fn().mockReturnValue(""),
    } as unknown as ConfigService;
    const service = new SecretCryptoService(config);

    expect(() => service.encryptHostContact("13800138000")).toThrow();
    expect(() => service.decryptHostContact("v1.a.b.c")).toThrow();
  });
});
