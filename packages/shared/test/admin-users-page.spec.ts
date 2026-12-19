import { describe, expect, it } from "vitest";
import { AdminUserPageSchema, AdminUserSchema } from "../src/contracts/admin";

/**
 * B 端用户列表的分页契约（0011 合并前验收修复）。
 *
 * 重点守两条：
 *   1. **形状是 `{ list, total }`，不是裸数组** —— 裸数组没法分页；
 *   2. **`total` 是过滤后的总数** —— 与 `list` 同一批过滤条件。
 */

const user = {
  id: "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8",
  nickname: "想运动的小林",
  phone: "138****8000",
  creditScore: 65,
  status: "ACTIVE",
  createdAt: "2026-11-01T09:00:00.000Z",
};

describe("AdminUserSchema", () => {
  it("一行用户就是这 6 个字段", () => {
    expect(Object.keys(AdminUserSchema.shape).sort()).toEqual([
      "createdAt",
      "creditScore",
      "id",
      "nickname",
      "phone",
      "status",
    ]);
  });

  it("手机号是**掩码字符串**（有号与无号都接受）", () => {
    expect(AdminUserSchema.parse(user).phone).toBe("138****8000");
    expect(AdminUserSchema.parse({ ...user, phone: "-" }).phone).toBe("-");
  });

  it("信用分必须是整数", () => {
    expect(() =>
      AdminUserSchema.parse({ ...user, creditScore: 65.5 }),
    ).toThrow();
  });
});

describe("AdminUserPageSchema", () => {
  it("**不是裸数组** —— 必须是 `{ list, total }`", () => {
    expect(Object.keys(AdminUserPageSchema.shape).sort()).toEqual([
      "list",
      "total",
    ]);
    expect(() => AdminUserPageSchema.parse([user])).toThrow();
  });

  it("`total` 是过滤后的总数（≥ 0 的整数）", () => {
    expect(AdminUserPageSchema.parse({ list: [user], total: 128 }).total).toBe(
      128,
    );
    expect(() =>
      AdminUserPageSchema.parse({ list: [user], total: -1 }),
    ).toThrow();
  });

  it("空列表是合法的（`list: []` + `total: 0`）", () => {
    const parsed = AdminUserPageSchema.parse({ list: [], total: 0 });
    expect(parsed.list).toEqual([]);
    expect(parsed.total).toBe(0);
  });
});
