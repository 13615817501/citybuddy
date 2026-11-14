/**
 * 手机号加密与摘要。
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

/** 主密钥 → 子密钥的用途标识。 */
const KEY_INFO_ENCRYPT = "phone-encrypt";
const KEY_INFO_HASH = "phone-hash";

/**
 * 从 base64 主密钥派生子密钥。
 *
 * 主密钥长度不足 32 字节直接抛错 —— **不返回半成品**。
 * 上层（envSchema）也会挡一道，这里是第二道。
 */
function deriveKey(masterKeyBase64: string, info: string): Buffer {
  const master = Buffer.from(masterKeyBase64, "base64");
  if (master.length < KEY_BYTES) {
    throw new Error(
      `主密钥长度不足：解码后 ${master.length} 字节，至少需要 ${KEY_BYTES} 字节`,
    );
  }
  return Buffer.from(hkdfSync("sha256", master, HKDF_SALT, info, KEY_BYTES));
}

/**
 * 加密手机号。
 *
 * 密文格式：`v1.<iv>.<ciphertext>.<authTag>`（各段 base64url）。
 * base64url 的字母表里没有 `.`，所以按 `.` 切分是安全的。
 */
export function encryptPhone(plain: string, masterKeyBase64: string): string {
  if (!plain) {
    throw new Error("待加密内容为空");
  }
  const key = deriveKey(masterKeyBase64, KEY_INFO_ENCRYPT);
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
 * 解密手机号。
 *
 * 认证标签对不上会抛错（GCM 自带的完整性校验）—— 不吞异常，
 * 也绝不返回半解出来的内容。
 */
export function decryptPhone(cipher: string, masterKeyBase64: string): string {
  const parts = cipher.split(".");
  if (parts.length !== 4 || parts[0] !== CIPHER_VERSION) {
    throw new Error("密文格式不正确");
  }
  const [, ivPart, ciphertextPart, tagPart] = parts;
  const key = deriveKey(masterKeyBase64, KEY_INFO_ENCRYPT);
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
 * 手机号的确定性摘要 —— 唯一索引与查用户都靠它。
 *
 * 同一个手机号 + 同一把主密钥 ⇒ 同一个摘要（这正是它能做唯一键的原因）。
 */
export function hashPhone(plain: string, masterKeyBase64: string): string {
  if (!plain) {
    throw new Error("待摘要内容为空");
  }
  const key = deriveKey(masterKeyBase64, KEY_INFO_HASH);
  return createHmac("sha256", key).update(plain, "utf8").digest("hex");
}

/** 判断一个值是不是本模块产出的密文（回填脚本据此做到幂等）。 */
export function isEncryptedPhone(value: string): boolean {
  return value.startsWith(`${CIPHER_VERSION}.`);
}
