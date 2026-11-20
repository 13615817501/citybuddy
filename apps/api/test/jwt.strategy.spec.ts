import { UnauthorizedException } from "@nestjs/common";
import { JwtStrategy } from "../src/modules/auth/jwt.strategy";

/**
 * JWT 策略的护栏。
 *
 * ⚠️ **这里守的是一个真踩过的坑**：
 * 令牌只验**签名与有效期**，**不验账号还在不在**。
 * → 一个指向**已删除账号**的 token（清演示数据、注销、运营删号）
 * 一路畅通到**写库时外键炸掉**（`enrollments_user_id_fkey`）→ **500**，
 * 用户只看到「服务异常」，前端也没法按 401 清登录态。
 *
 * → 策略必须查一次库：账号不在 → **401**；被封禁 → **401**。
 */
describe("JwtStrategy —— 签名对了不等于这个人还能用", () => {
  function makeStrategy(user: unknown) {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(user) },
    } as never;
    const strategy = new JwtStrategy(
      { get: jest.fn().mockReturnValue("secret") } as never,
      prisma,
    );
    return { strategy, prisma };
  }

  it("账号还在 → 放行，带上库里最新的角色", async () => {
    const { strategy } = makeStrategy({
      id: "u-1",
      roles: ["member"],
      status: "ACTIVE",
      bannedUntil: null,
    });
    await expect(strategy.validate({ sub: "u-1" })).resolves.toEqual({
      id: "u-1",
      roles: ["member"],
    });
  });

  it("**账号已经被删** → 401（不是让它一路走到写库炸外键）", async () => {
    const { strategy } = makeStrategy(null);
    await expect(strategy.validate({ sub: "u-1" })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("**账号被封禁**（永久）→ 401", async () => {
    const { strategy } = makeStrategy({
      id: "u-1",
      roles: ["member"],
      status: "BANNED",
      bannedUntil: null,
    });
    await expect(strategy.validate({ sub: "u-1" })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("封禁**已到期** → 放行", async () => {
    const { strategy } = makeStrategy({
      id: "u-1",
      roles: ["member"],
      status: "BANNED",
      bannedUntil: new Date(Date.now() - 1000),
    });
    await expect(strategy.validate({ sub: "u-1" })).resolves.toEqual({
      id: "u-1",
      roles: ["member"],
    });
  });

  it("载荷里没有 sub → 401", async () => {
    const { strategy } = makeStrategy({ id: "u-1" });
    await expect(strategy.validate({})).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
