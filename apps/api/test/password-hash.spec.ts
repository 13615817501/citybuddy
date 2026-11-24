import {
  hashPassword,
  verifyPassword,
} from "../src/common/crypto/password-hash";

/**
 * B 端密码哈希（0007 的 D1）。
 *
 * 覆盖：加盐、校验、参数写进哈希串、格式不对时的行为。
 */
describe("密码哈希", () => {
  it("同一个密码两次哈希**结果不同**（salt 随机）", async () => {
    const a = await hashPassword("CityBuddy#Enterprise");
    const b = await hashPassword("CityBuddy#Enterprise");

    expect(a).not.toBe(b);
    expect(a.startsWith("scrypt$")).toBe(true);
  });

  it("正确的密码能验过", async () => {
    const hash = await hashPassword("CityBuddy#Enterprise");

    await expect(verifyPassword("CityBuddy#Enterprise", hash)).resolves.toBe(
      true,
    );
  });

  it("错误的密码验不过", async () => {
    const hash = await hashPassword("CityBuddy#Enterprise");

    await expect(verifyPassword("错误的密码", hash)).resolves.toBe(false);
  });

  it("空密码或空哈希 → false（不抛异常）", async () => {
    const hash = await hashPassword("CityBuddy#Enterprise");

    await expect(verifyPassword("", hash)).resolves.toBe(false);
    await expect(verifyPassword("CityBuddy#Enterprise", "")).resolves.toBe(
      false,
    );
    await expect(verifyPassword("CityBuddy#Enterprise", null)).resolves.toBe(
      false,
    );
  });

  it("哈希串格式不对 → false（不抛异常）", async () => {
    // 格式不对意味着「这条记录没法用」，对登录来说就是「密码不对」
    await expect(verifyPassword("x", "not-a-hash")).resolves.toBe(false);
    await expect(verifyPassword("x", "bcrypt$1$2$3")).resolves.toBe(false);
    await expect(verifyPassword("x", "scrypt$a$b$c$d")).resolves.toBe(false);
  });

  it("参数写在哈希串里 —— 换成本也能验老哈希", async () => {
    const hash = await hashPassword("CityBuddy#Enterprise");
    const parts = hash.split("$");

    expect(parts[0]).toBe("scrypt");
    expect(parts[1]).toBe("16384");
    expect(parts[2]).toBe("8");
    expect(parts[3]).toBe("1");
  });

  it("不存明文 —— 哈希串里不含原密码", async () => {
    const hash = await hashPassword("CityBuddy#Enterprise");

    expect(hash).not.toContain("CityBuddy");
    expect(hash).not.toContain("Enterprise");
  });
});
