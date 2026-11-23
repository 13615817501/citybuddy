import { ConfigService } from "@nestjs/config";
import { InternalServerErrorException } from "@nestjs/common";
import { SecretCryptoService } from "../src/common/crypto/secret-crypto.service";

/** 测试用的主密钥 —— 固定值，保证断言可复现。 */
const MASTER_KEY = Buffer.from(
  "0123456789abcdef0123456789abcdef",
  "utf8",
).toString("base64");

function buildService(key: string): SecretCryptoService {
  const config = {
    get: jest.fn().mockReturnValue(key),
  } as unknown as ConfigService;
  return new SecretCryptoService(config);
}

describe("SecretCryptoService —— 主密钥缺失时抛错，不加密出乱码", () => {
  /**
   * ⚠️ **这条是最容易被「优化掉」的护栏**：
   * 密钥缺失时若返回空串，下游会拿着空密钥「加密成功」，
   * 写进去的是一串**永远解不开**的乱码，而且**不报任何错** ——
   * 那是最难查的一类数据损坏。
   */
  it("主密钥缺失时抛 500，而不是返回空串", () => {
    const service = buildService("");
    expect(() => service.encryptHostContact("13800138000")).toThrow(
      InternalServerErrorException,
    );
    expect(() => service.encryptEmergencyContact("妈妈")).toThrow(
      InternalServerErrorException,
    );
  });

  it("抛出的错误是 INTERNAL_ERROR（用户看到「服务暂时不可用」）", () => {
    const service = buildService("");
    try {
      service.encryptHostContact("13800138000");
      throw new Error("本该抛错");
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(InternalServerErrorException);
      const body = (error as InternalServerErrorException).getResponse() as {
        code?: string;
      };
      expect(body.code).toBe("INTERNAL_ERROR");
    }
  });

  it("主密钥缺失时解密同样抛错（不返回空串冒充解开了）", () => {
    const service = buildService("");
    expect(() => service.decryptHostContact("v1.a.b.c")).toThrow(
      InternalServerErrorException,
    );
  });
});

describe("SecretCryptoService —— 团长联系方式的加解密入口", () => {
  it("加密后能解回原文", () => {
    const service = buildService(MASTER_KEY);
    const cipher = service.encryptHostContact("13800138000");
    expect(service.decryptHostContact(cipher)).toBe("13800138000");
  });

  it("紧急联系人与团长联系方式互不可解（两个数据域）", () => {
    const service = buildService(MASTER_KEY);
    const hostCipher = service.encryptHostContact("13800138000");
    expect(() => service.decryptEmergencyContact(hostCipher)).toThrow();
    const emergencyCipher = service.encryptEmergencyContact("妈妈");
    expect(() => service.decryptHostContact(emergencyCipher)).toThrow();
  });
});
