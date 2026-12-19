import { describe, expect, it } from "vitest";
import {
  AdminCreditAdjustmentSchema,
  AdminUserDetailSchema,
} from "../src/contracts/admin";

/**
 * B 端**用户详情**契约（2026-12-19）。
 *
 * 重点守三条：
 *   1. **手机号仍然是掩码** —— 完整号码要单独权限 + 审计，契约里不许出现明文字段；
 *   2. **纠偏记录带齐审计要素** —— 时间 / 绝对值 / 原因 / 有效期 / 状态 / 操作人；
 *   3. **过期与撤销的记录也在列表里**（不删）—— 状态字段说清它是不是还在生效。
 */

const adjustment = {
  id: "859221ed-9e4f-4d5e-978d-d12bf757591d",
  createdAt: "2026-12-19T06:42:26.199Z",
  score: 77,
  scoreBefore: 88,
  scoreAfter: 77,
  reason: "线下配合度高，本次活动全程到场",
  expiresAt: "2027-01-18T06:42:26.194Z",
  revokedAt: null,
  effective: true,
  status: "ACTIVE",
  operator: { id: "op-1", nickname: "林浩" },
};

const detail = {
  id: "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8",
  nickname: "想运动的小林",
  phone: "138****8000",
  status: "ACTIVE",
  createdAt: "2026-11-01T09:00:00.000Z",
  creditScore: 77,
  autoCreditScore: 88,
  adjustments: [adjustment],
};

describe("AdminUserDetailSchema", () => {
  it("基础信息 + 纠偏记录，就这些字段", () => {
    expect(Object.keys(AdminUserDetailSchema.shape).sort()).toEqual([
      "adjustments",
      "autoCreditScore",
      "createdAt",
      "creditScore",
      "id",
      "nickname",
      "phone",
      "status",
    ]);
  });

  it("**手机号只有掩码与 `-` 两种形态**（不许出现明文）", () => {
    expect(AdminUserDetailSchema.parse(detail).phone).toBe("138****8000");
    expect(AdminUserDetailSchema.parse({ ...detail, phone: "-" }).phone).toBe(
      "-",
    );
  });

  it("当前分与系统算分**是两个字段**（过期后回归的是后者）", () => {
    const parsed = AdminUserDetailSchema.parse(detail);
    expect(parsed.creditScore).toBe(77);
    expect(parsed.autoCreditScore).toBe(88);
  });

  it("没有纠偏记录是合法的（`adjustments: []`）", () => {
    const parsed = AdminUserDetailSchema.parse({ ...detail, adjustments: [] });
    expect(parsed.adjustments).toEqual([]);
  });
});

describe("AdminCreditAdjustmentSchema", () => {
  it("审计要素齐了：时间 / 绝对值 / 原因 / 有效期 / 状态 / 操作人", () => {
    expect(Object.keys(AdminCreditAdjustmentSchema.shape).sort()).toEqual([
      "createdAt",
      "effective",
      "expiresAt",
      "id",
      "operator",
      "reason",
      "revokedAt",
      "score",
      "scoreAfter",
      "scoreBefore",
      "status",
    ]);
  });

  it("操作人只有 ID 与昵称", () => {
    expect(
      Object.keys(AdminCreditAdjustmentSchema.shape.operator.shape).sort(),
    ).toEqual(["id", "nickname"]);
  });

  it("**原因不能为空** —— 没有原因的纠偏记录等于没有审计", () => {
    expect(() =>
      AdminCreditAdjustmentSchema.parse({ ...adjustment, reason: "" }),
    ).toThrow();
  });

  it("状态只有三种：生效中 / 已过期 / 已撤销", () => {
    for (const status of ["ACTIVE", "EXPIRED", "REVOKED"]) {
      expect(
        AdminCreditAdjustmentSchema.parse({ ...adjustment, status }).status,
      ).toBe(status);
    }
    expect(() =>
      AdminCreditAdjustmentSchema.parse({ ...adjustment, status: "UNKNOWN" }),
    ).toThrow();
  });

  it("`scoreBefore` 可以是 null（对不上变动记录就 null，不编数字）", () => {
    const parsed = AdminCreditAdjustmentSchema.parse({
      ...adjustment,
      scoreBefore: null,
    });
    expect(parsed.scoreBefore).toBeNull();
  });
});
