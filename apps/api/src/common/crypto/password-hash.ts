import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

/**
 * B 端运营密码的哈希。
 *
 * ## 为什么用 scrypt 而不是 bcrypt/argon2
 *
 * **不引新依赖** —— Node 内置 `crypto.scrypt` 就是**内存硬**的密码哈希
 * （自带 salt + 调参成本），argon2/bcrypt 的核心价值是「可调成本 + 防 GPU 并行」，
 * scrypt 的内存硬性质已经拿到了后者的大部分收益。
 * 项目的依赖表里没有 bcrypt/argon2，为一个登录入口加一个原生依赖不划算。
 *
 * ## 存储格式
 *
 * `scrypt$N$r$p$<salt-base64url>$<hash-base64url>`
 *
 * ⚠️ **参数写进哈希串里** —— 以后调成本（`N` 调大）时，
 * 老哈希仍然能被验证（按它自己记录的参数验），新哈希用新参数。
 * 不写进去的话，一改参数全平台都得重新设密码。
 *
 * ## 校验为什么用 `timingSafeEqual`
 *
 * 逐字节比较会**提前返回** —— 攻击者能靠响应时间差逐位猜出哈希。
 * `timingSafeEqual` 的耗时与内容无关。
 */

const scrypt = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/** scrypt 的成本参数（与 Node 默认一致，够用且不拖慢登录）。 */
const PARAMS = { N: 16384, r: 8, p: 1 } as const;

/** 派生密钥长度（字节）。 */
const KEY_LENGTH = 64;

/** salt 长度（字节）。 */
const SALT_LENGTH = 16;

/**
 * scrypt 的 `maxmem` 必须够大 —— 默认 32MB 时，`N=16384, r=8` 需要 16MB，
 * 加上内部开销会**偶发**报「内存不足」。给 64MB 留足余量。
 */
const MAX_MEM = 64 * 1024 * 1024;

/** 生成密码哈希。 */
export async function hashPassword(plain: string): Promise<string> {
  if (!plain) throw new Error("待哈希密码为空");
  const salt = randomBytes(SALT_LENGTH);
  const derived = await scrypt(plain, salt, KEY_LENGTH, {
    ...PARAMS,
    maxmem: MAX_MEM,
  });
  return [
    "scrypt",
    PARAMS.N,
    PARAMS.r,
    PARAMS.p,
    salt.toString("base64url"),
    derived.toString("base64url"),
  ].join("$");
}

/**
 * 校验密码。
 *
 * ⚠️ **哈希串格式不对时返回 `false`，不抛异常** ——
 * 格式不对意味着「这条记录没法用」，对登录来说就是「密码不对」。
 * 抛异常会把一个普通的登录失败变成 500。
 */
export async function verifyPassword(
  plain: string,
  stored: string | null | undefined,
): Promise<boolean> {
  if (!plain || !stored) return false;

  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) {
    return false;
  }

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[4], "base64url");
    expected = Buffer.from(parts[5], "base64url");
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length === 0) return false;

  let derived: Buffer;
  try {
    derived = await scrypt(plain, salt, expected.length, {
      N,
      r,
      p,
      maxmem: MAX_MEM,
    });
  } catch {
    return false;
  }

  // 长度不等时 `timingSafeEqual` 会抛错 —— 先比长度
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}
