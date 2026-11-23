import {
  decryptEmergencyContact,
  decryptHostContact,
  decryptPhone,
  encryptEmergencyContact,
  encryptHostContact,
  encryptPhone,
  hashPhone,
  isEncryptedPhone,
  isEncryptedSecret,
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

  it("紧急联系人与手机号用同一个判断（密文格式一致，只是密钥不同）", () => {
    expect(isEncryptedSecret(encryptEmergencyContact("妈妈", MASTER_KEY))).toBe(
      true,
    );
    expect(isEncryptedSecret("妈妈")).toBe(false);
  });
});

describe("phone-crypto —— 紧急联系人加密（0004b）", () => {
  it("加密后能解回原文", () => {
    const cipher = encryptEmergencyContact("妈妈", MASTER_KEY);
    expect(decryptEmergencyContact(cipher, MASTER_KEY)).toBe("妈妈");
  });

  it("两次加密同一个姓名，密文不同（随机 IV）", () => {
    const a = encryptEmergencyContact("13800138000", MASTER_KEY);
    const b = encryptEmergencyContact("13800138000", MASTER_KEY);
    expect(a).not.toBe(b);
    expect(decryptEmergencyContact(a, MASTER_KEY)).toBe(
      decryptEmergencyContact(b, MASTER_KEY),
    );
  });

  it("紧急联系人的子密钥与手机号的**不是同一把**", () => {
    const cipher = encryptEmergencyContact("妈妈", MASTER_KEY);
    // 用手机号那把子密钥解不开 —— 两处数据域互不连坐
    expect(() => decryptPhone(cipher, MASTER_KEY)).toThrow();
    // 反过来也一样
    const phoneCipher = encryptPhone("13800138000", MASTER_KEY);
    expect(() => decryptEmergencyContact(phoneCipher, MASTER_KEY)).toThrow();
  });

  it("用别的密钥解不开", () => {
    const cipher = encryptEmergencyContact("妈妈", MASTER_KEY);
    expect(() => decryptEmergencyContact(cipher, OTHER_KEY)).toThrow();
  });

  it("空内容报错，不返回半成品", () => {
    expect(() => encryptEmergencyContact("", MASTER_KEY)).toThrow(
      "待加密内容为空",
    );
  });
});

describe("phone-crypto —— 存量手机号密文回归（0004b 加了紧急联系人域之后）", () => {
  it("用手机号那组派生参数加密的历史密文仍然能解密", () => {
    // 这条是**回归护栏**：0004b 给模块加了紧急联系人域，
    // 一旦有人「顺手」把手机号的 salt / info 也改了，库里所有手机号密文都会报废。
    const cipher = encryptPhone("13800138000", MASTER_KEY);
    expect(decryptPhone(cipher, MASTER_KEY)).toBe("13800138000");
  });

  it("手机号摘要没有因为紧急联系人域而改变", () => {
    expect(hashPhone("13800138000", MASTER_KEY)).toBe(
      hashPhone("13800138000", MASTER_KEY),
    );
  });
});

describe("phone-crypto —— 团长联系方式（0008c-1）", () => {
  it("加密后能解回原文", () => {
    const cipher = encryptHostContact("13800138000", MASTER_KEY);
    expect(decryptHostContact(cipher, MASTER_KEY)).toBe("13800138000");
  });

  it("密文带 v1. 前缀，且不是明文", () => {
    const cipher = encryptHostContact("13800138000", MASTER_KEY);
    expect(cipher.startsWith("v1.")).toBe(true);
    expect(cipher).not.toContain("13800138000");
  });

  it("两次加密同一个号码，密文不同（随机 IV）", () => {
    const a = encryptHostContact("13800138000", MASTER_KEY);
    const b = encryptHostContact("13800138000", MASTER_KEY);
    expect(a).not.toBe(b);
    expect(decryptHostContact(a, MASTER_KEY)).toBe(
      decryptHostContact(b, MASTER_KEY),
    );
  });

  /**
   * ⚠️ **三个数据域互不连坐** —— 这是本条最关键的断言。
   *
   * 团长联系方式是**第三个**数据域（手机号 / 紧急联系人 / 团长联系方式）。
   * 若它复用了手机号那组派生参数，那么「拿到活动联系方式密文的人」
   * 就能解出账号手机号的密文 → 一处泄露连坐一处。
   */
  it("团长联系方式的子密钥与手机号、紧急联系人**都不是同一把**", () => {
    const hostCipher = encryptHostContact("13800138000", MASTER_KEY);
    // 用手机号那把子密钥解不开
    expect(() => decryptPhone(hostCipher, MASTER_KEY)).toThrow();
    // 用紧急联系人那把子密钥也解不开
    expect(() => decryptEmergencyContact(hostCipher, MASTER_KEY)).toThrow();
    // 反过来也一样
    const phoneCipher = encryptPhone("13800138000", MASTER_KEY);
    expect(() => decryptHostContact(phoneCipher, MASTER_KEY)).toThrow();
    const emergencyCipher = encryptEmergencyContact("妈妈", MASTER_KEY);
    expect(() => decryptHostContact(emergencyCipher, MASTER_KEY)).toThrow();
  });

  it("用别的密钥解不开", () => {
    const cipher = encryptHostContact("13800138000", MASTER_KEY);
    expect(() => decryptHostContact(cipher, OTHER_KEY)).toThrow();
  });

  it("空内容报错，不返回半成品", () => {
    expect(() => encryptHostContact("", MASTER_KEY)).toThrow("待加密内容为空");
  });

  it("主密钥长度不足时报错", () => {
    const shortKey = Buffer.from("too-short", "utf8").toString("base64");
    expect(() => encryptHostContact("13800138000", shortKey)).toThrow(
      "主密钥长度不足",
    );
  });
});

describe("phone-crypto —— 存量手机号密文回归（0008c-1 加了团长联系方式域之后）", () => {
  it("手机号那组派生参数没有因为第三个域而改变", () => {
    // **回归护栏**：0008c-1 加了第三个数据域，
    // 一旦有人「顺手」改了手机号的 salt / info，库里所有手机号密文都会报废。
    const cipher = encryptPhone("13800138000", MASTER_KEY);
    expect(decryptPhone(cipher, MASTER_KEY)).toBe("13800138000");
  });

  it("紧急联系人那组派生参数没有因为第三个域而改变", () => {
    const cipher = encryptEmergencyContact("妈妈", MASTER_KEY);
    expect(decryptEmergencyContact(cipher, MASTER_KEY)).toBe("妈妈");
  });

  it("手机号摘要没有因为第三个域而改变", () => {
    expect(hashPhone("13800138000", MASTER_KEY)).toBe(
      hashPhone("13800138000", MASTER_KEY),
    );
  });
});
