/**
 * 手机号与紧急联系人的加密与摘要。
 *
 * **为什么要「密文 + 摘要」两列**（design.md D1）：
 * AES-GCM 每次加密的密文都不同 —— 同一个手机号两次加密得到两个不同密文。
 * 所以把密文挂到唯一索引上，唯一性会**静默失效**（同一手机号插出两行、查重失效）。
 * 于是拆成两列各司其职：
 *
 * - 密文（`users.phone`）：AES-256-GCM，只在真的要显示时解密；
 * - 摘要（`users.phone_hash`）：HMAC-SHA256，**确定性**，唯一索引与查用户都靠它。
 *
 * **为什么摘要用 HMAC 而不是裸 SHA-256**：手机号空间很小（11 位数字，约 10^11 种），
 * 裸 SHA-256 可以被彩虹表直接枚举出明文；HMAC 带密钥，攻击者拿到摘要也反推不出来。
 *
 * **为什么不用 bcrypt / argon2**：那些是为「口令不可逆」设计的。
 * 这里需要的是**确定性 + 可查回**（平台要按手机号找到人，也要在本人可见处回读真实号码），
 * 不可逆哈希恰好给不了「按手机号查」。
 *
 * **密钥怎么管**：一个主密钥（环境变量 `PHONE_ENCRYPTION_KEY`）经 HKDF-SHA256
 * 派生出两个子密钥（加密 / 摘要）—— 同一把密钥干两件事是要避免的。
 * 派生用 Node 内置的 `crypto.hkdfSync`，**零新依赖**。
 *
 * **紧急联系人（`0004b`）也用这里**：算法一样，但**用另一组派生参数**
 * （独立 salt + 独立 info）⇒ 紧急联系人的子密钥与手机号的**完全无关**。
 * 一处泄露不会连坐另一处（design.md D1）。
 *
 * ⚠️ **手机号那组的 salt 与 info 一个字都不能改** ——
 * 改了 salt，库里所有 `users.phone` 密文都解不开，`phone_hash` 也会全变
 * （唯一索引与「按手机号查人」一起报废）。新增用途就**新增一组参数**，
 * 不要把既有参数改成可配置的。
 */

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from "node:crypto";

/** 派生密钥长度（AES-256 / HMAC-SHA256）。 */
const KEY_BYTES = 32;
/** GCM 初始向量长度（12 字节是 GCM 的推荐值）。 */
const IV_BYTES = 12;
/** 密文格式版本 —— 留出换算法 / 轮换密钥的空间。 */
const CIPHER_VERSION = "v1";
/** HKDF 的盐 —— 可以公开（不是秘密），固定值保证同一主密钥派生出同样的子密钥。 */
const HKDF_SALT = "citybuddy.phone.v1";
/**
 * 紧急联系人域的盐 —— 与手机号域**分开**。
 *
 * salt 与 info 一起决定派生出的子密钥：两边都换 ⇒ 两把完全独立的密钥。
 */
const HKDF_SALT_EMERGENCY = "citybuddy.emergency.v1";
/**
 * 团长联系方式域的盐 —— 与手机号域、紧急联系人域**都分开**。
 *
 * ⚠️ **新增用途就新增一组参数**（文件头那条规矩）：
 * 团长联系方式是**第三个**数据域，它会用自己的子密钥。
 * 复用手机号那组会让「一处泄露连坐一处」—— 拿到活动联系方式密文的人
 * 就能解出账号手机号的密文。
 */
const HKDF_SALT_HOST_CONTACT = "citybuddy.host-contact.v1";

/** 主密钥 → 子密钥的用途标识。 */
const KEY_INFO_ENCRYPT = "phone-encrypt";
const KEY_INFO_HASH = "phone-hash";
/** 紧急联系人域的用途标识 —— 与手机号域分开。 */
const KEY_INFO_EMERGENCY_ENCRYPT = "emergency-contact-encrypt";
/** 团长联系方式域的用途标识 —— 与前两个域都分开。 */
const KEY_INFO_HOST_CONTACT_ENCRYPT = "host-contact-encrypt";

/**
 * 从 base64 主密钥派生子密钥。
 *
 * 主密钥长度不足 32 字节直接抛错 —— **不返回半成品**。
 * 上层（envSchema）也会挡一道，这里是第二道。
 */
function deriveKey(
  masterKeyBase64: string,
  salt: string,
  info: string,
): Buffer {
  const master = Buffer.from(masterKeyBase64, "base64");
  if (master.length < KEY_BYTES) {
    throw new Error(
      `主密钥长度不足：解码后 ${master.length} 字节，至少需要 ${KEY_BYTES} 字节`,
    );
  }
  return Buffer.from(hkdfSync("sha256", master, salt, info, KEY_BYTES));
}

/**
 * 加密的通用内核。
 *
 * 密文格式：`v1.<iv>.<ciphertext>.<authTag>`（各段 base64url）。
 * base64url 的字母表里没有 `.`，所以按 `.` 切分是安全的。
 */
function encryptWith(
  plain: string,
  masterKeyBase64: string,
  salt: string,
  info: string,
): string {
  if (!plain) {
    throw new Error("待加密内容为空");
  }
  const key = deriveKey(masterKeyBase64, salt, info);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  return [
    CIPHER_VERSION,
    iv.toString("base64url"),
    ciphertext.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
  ].join(".");
}

/**
 * 解密的通用内核。
 *
 * 认证标签对不上会抛错（GCM 自带的完整性校验）—— 不吞异常，
 * 也绝不返回半解出来的内容。
 */
function decryptWith(
  cipher: string,
  masterKeyBase64: string,
  salt: string,
  info: string,
): string {
  const parts = cipher.split(".");
  if (parts.length !== 4 || parts[0] !== CIPHER_VERSION) {
    throw new Error("密文格式不正确");
  }
  const [, ivPart, ciphertextPart, tagPart] = parts;
  const key = deriveKey(masterKeyBase64, salt, info);
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivPart, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextPart, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

/**
 * 加密手机号。
 *
 * 密文格式：`v1.<iv>.<ciphertext>.<authTag>`（各段 base64url）。
 */
export function encryptPhone(plain: string, masterKeyBase64: string): string {
  return encryptWith(plain, masterKeyBase64, HKDF_SALT, KEY_INFO_ENCRYPT);
}

/**
 * 解密手机号。
 *
 * 认证标签对不上会抛错（GCM 自带的完整性校验）—— 不吞异常，
 * 也绝不返回半解出来的内容。
 */
export function decryptPhone(cipher: string, masterKeyBase64: string): string {
  return decryptWith(cipher, masterKeyBase64, HKDF_SALT, KEY_INFO_ENCRYPT);
}

/**
 * 手机号的确定性摘要 —— 唯一索引与查用户都靠它。
 *
 * 同一个手机号 + 同一把主密钥 ⇒ 同一个摘要（这正是它能做唯一键的原因）。
 */
export function hashPhone(plain: string, masterKeyBase64: string): string {
  if (!plain) {
    throw new Error("待摘要内容为空");
  }
  const key = deriveKey(masterKeyBase64, HKDF_SALT, KEY_INFO_HASH);
  return createHmac("sha256", key).update(plain, "utf8").digest("hex");
}

/**
 * 手机号掩码 —— `13800138000` → `138****8000`。
 *
 * ⚠️ **给运营看的形态** —— 够用来认人（前三位 + 后四位），
 * 又不是完整号码。B 端的用户列表用这个，
 * **不是**密文（运营看到乱码没有意义）也不是明文（不必给全）。
 *
 * ⚠️ 不是所有环境都要掩码：紧急联系人那条链路是**平台可见明文**
 * （`GET /admin/users/:id/emergency-contact`），那是另一条线，不走这里。
 */
export function maskPhone(plain: string): string {
  if (!plain) return "—";
  if (plain.length < 7) return "****";
  return `${plain.slice(0, 3)}****${plain.slice(-4)}`;
}

/**
 * 加密紧急联系人（姓名或电话）。
 *
 * **与手机号用不同的子密钥** —— 派生参数（salt + info）都不同。
 * 密文格式与手机号一致（`v1.` 前缀），这样回填脚本能用同一套判断识别「已加密」。
 */
export function encryptEmergencyContact(
  plain: string,
  masterKeyBase64: string,
): string {
  return encryptWith(
    plain,
    masterKeyBase64,
    HKDF_SALT_EMERGENCY,
    KEY_INFO_EMERGENCY_ENCRYPT,
  );
}

/** 解密紧急联系人（姓名或电话）。 */
export function decryptEmergencyContact(
  cipher: string,
  masterKeyBase64: string,
): string {
  return decryptWith(
    cipher,
    masterKeyBase64,
    HKDF_SALT_EMERGENCY,
    KEY_INFO_EMERGENCY_ENCRYPT,
  );
}

/** 判断一个值是不是本模块产出的密文（回填脚本据此做到幂等）。 */
export function isEncryptedPhone(value: string): boolean {
  return value.startsWith(`${CIPHER_VERSION}.`);
}

/**
 * 判断一个值是不是密文 —— 手机号与紧急联系人**通用**。
 *
 * 两边用的是同一套密文格式（只是密钥不同），所以回填脚本用这一个判断就够。
 */
export function isEncryptedSecret(value: string): boolean {
  return isEncryptedPhone(value);
}

/**
 * 加密团长联系方式（手机号）。
 *
 * **用第三个数据域的子密钥** —— 与账号手机号、紧急联系人各一把。
 * 密文格式与前两者一致（`v1.` 前缀）。
 */
export function encryptHostContact(
  plain: string,
  masterKeyBase64: string,
): string {
  return encryptWith(
    plain,
    masterKeyBase64,
    HKDF_SALT_HOST_CONTACT,
    KEY_INFO_HOST_CONTACT_ENCRYPT,
  );
}

/**
 * 解密团长联系方式。
 *
 * ⚠️ **调用方必须自己 catch** —— 密钥轮换后旧密文解不开，
 * 那是**运维事件**不是用户事件：上层应当降级成「尚未提供联系方式」，
 * 而不是让接口 500（见 `activity.service.ts` 的读取路径）。
 */
export function decryptHostContact(
  cipher: string,
  masterKeyBase64: string,
): string {
  return decryptWith(
    cipher,
    masterKeyBase64,
    HKDF_SALT_HOST_CONTACT,
    KEY_INFO_HOST_CONTACT_ENCRYPT,
  );
}
