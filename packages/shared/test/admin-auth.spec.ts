import { describe, expect, it } from "vitest";
import {
  AdminLoginRequestSchema,
  AdminLoginResponseSchema,
} from "../src/contracts/auth";

describe("AdminLoginRequestSchema", () => {
  it("接受账号 + 密码", () => {
    const parsed = AdminLoginRequestSchema.parse({
      account: "haolin.lin@citybuddy.internal",
      password: "CityBuddy#Enterprise",
    });
    expect(parsed.account).toBe("haolin.lin@citybuddy.internal");
    expect(parsed.password).toBe("CityBuddy#Enterprise");
  });

  it("拒绝空账号", () => {
    expect(() =>
      AdminLoginRequestSchema.parse({ account: "", password: "x" }),
    ).toThrow();
  });

  it("拒绝空密码", () => {
    expect(() =>
      AdminLoginRequestSchema.parse({ account: "a@b.c", password: "" }),
    ).toThrow();
  });
});

describe("AdminLoginResponseSchema", () => {
  const base = {
    accessToken: "a".repeat(32),
    refreshToken: "b".repeat(32),
    expiresIn: 3600,
  };

  it("接受令牌 + 运营角色", () => {
    const parsed = AdminLoginResponseSchema.parse({
      ...base,
      user: {
        id: "11111111-1111-4111-8111-111111111111",
        nickname: "运营小助手",
        roles: ["member", "operator"],
      },
    });
    expect(parsed.user.roles).toEqual(["member", "operator"]);
  });

  it("roles 缺省时回落成 member", () => {
    const parsed = AdminLoginResponseSchema.parse({
      ...base,
      user: {
        id: "11111111-1111-4111-8111-111111111111",
        nickname: "运营小助手",
      },
    });
    expect(parsed.user.roles).toEqual(["member"]);
  });

  it("拒绝未知角色", () => {
    expect(() =>
      AdminLoginResponseSchema.parse({
        ...base,
        user: {
          id: "11111111-1111-4111-8111-111111111111",
          nickname: "运营小助手",
          roles: ["superuser"],
        },
      }),
    ).toThrow();
  });

  it("拒绝非 uuid 的用户 id", () => {
    expect(() =>
      AdminLoginResponseSchema.parse({
        ...base,
        user: { id: "not-a-uuid", nickname: "运营小助手", roles: [] },
      }),
    ).toThrow();
  });
});
