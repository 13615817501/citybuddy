import {
  decryptPhone,
  encryptPhone,
  hashPhone,
  isEncryptedPhone,
} from "../src/common/crypto/phone-crypto";

/** 测试用的主密钥 —— 固定值，保证断言可复现（生产用环境变量，见 .env.example）。 */
const MASTER_KEY = Buffer.from(
  "0123456789abcdef0123456789abcdef",
  "utf8",
).toString("base64");
const OTHER_KEY = Buffer.from(
  "fedcba9876543210fedcba9876543210",
  "utf8",
).toString("base64");

describe("phone-crypto —— 加密往返", () => {
  it("加密后能解回原文", () => {
    const cipher = encryptPhone("13800138000", MASTER_KEY);
    expect(decryptPhone(cipher, MASTER_KEY)).toBe("13800138000");
  });

  it("密文带 v1. 前缀，且不是明文", () => {
    const cipher = encryptPhone("13800138000", MASTER_KEY);
    expect(cipher.startsWith("v1.")).toBe(true);
    expect(cipher).not.toContain("13800138000");
    expect(isEncryptedPhone(cipher)).toBe(true);
  });

  it("两次加密同一个手机号，密文不同（随机 IV）", () => {
    const a = encryptPhone("13800138000", MASTER_KEY);
    const b = encryptPhone("13800138000", MASTER_KEY);
    expect(a).not.toBe(b);
    // 但解出来是同一个
    expect(decryptPhone(a, MASTER_KEY)).toBe(decryptPhone(b, MASTER_KEY));
  });

  it("密文被篡改时解密报错（认证标签校验），不返回半成品", () => {
    const cipher = encryptPhone("13800138000", MASTER_KEY);
    const parts = cipher.split(".");
    // 改掉密文正文
    const tampered = [
      parts[0],
      parts[1],
      Buffer.from("x").toString("base64url"),
      parts[3],
    ].join(".");
    expect(() => decryptPhone(tampered, MASTER_KEY)).toThrow();
  });

  it("用别的密钥解不开", () => {
    const cipher = encryptPhone("13800138000", MASTER_KEY);
    expect(() => decryptPhone(cipher, OTHER_KEY)).toThrow();
  });

  it("密文格式不对时报错", () => {
    expect(() => decryptPhone("not-a-cipher", MASTER_KEY)).toThrow(
      "密文格式不正确",
    );
    expect(() => decryptPhone("v2.a.b.c", MASTER_KEY)).toThrow(
      "密文格式不正确",
    );
  });
});

describe("phone-crypto —— 确定性摘要", () => {
  it("同一个手机号两次摘要相同（这正是它能做唯一键的原因）", () => {
    expect(hashPhone("13800138000", MASTER_KEY)).toBe(
      hashPhone("13800138000", MASTER_KEY),
    );
  });

  it("不同手机号摘要不同", () => {
    expect(hashPhone("13800138000", MASTER_KEY)).not.toBe(
      hashPhone("13800138001", MASTER_KEY),
    );
  });

  it("换密钥后摘要不同 —— 摘要与密钥绑定，不可离线枚举", () => {
    expect(hashPhone("13800138000", MASTER_KEY)).not.toBe(
      hashPhone("13800138000", OTHER_KEY),
    );
  });

  it("摘要是 64 位十六进制", () => {
    expect(hashPhone("13800138000", MASTER_KEY)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("phone-crypto —— 非法输入", () => {
  it("空内容报错，不返回半成品", () => {
    expect(() => encryptPhone("", MASTER_KEY)).toThrow("待加密内容为空");
    expect(() => hashPhone("", MASTER_KEY)).toThrow("待摘要内容为空");
  });

  it("主密钥长度不足时报错", () => {
    const shortKey = Buffer.from("too-short", "utf8").toString("base64");
    expect(() => encryptPhone("13800138000", shortKey)).toThrow(
      "主密钥长度不足",
    );
    expect(() => hashPhone("13800138000", shortKey)).toThrow("主密钥长度不足");
  });

  it("空主密钥报错", () => {
    expect(() => encryptPhone("13800138000", "")).toThrow("主密钥长度不足");
  });
});

describe("phone-crypto —— 密文识别", () => {
  it("明文不是密文", () => {
    expect(isEncryptedPhone("13800138000")).toBe(false);
  });
});
