import { describe, expect, it } from "vitest";
import { ErrorCode } from "../src/contracts/common";
import {
  ActivityParticipantSchema,
  CreateEnrollmentSchema,
} from "../src/contracts/enrollment";

describe("CreateEnrollmentSchema —— 报名请求契约（0006a）", () => {
  it("接受两个紧急联系人字段都填了", () => {
    const result = CreateEnrollmentSchema.safeParse({
      emergencyContactName: "妈妈",
      emergencyContactPhone: "13800138000",
      agreementAccepted: true,
    });
    expect(result.success).toBe(true);
  });

  it("**接受省略**紧急联系人字段 —— 服务端复用账号上已保存的", () => {
    const result = CreateEnrollmentSchema.safeParse({
      agreementAccepted: true,
    });
    expect(result.success).toBe(true);
  });

  it("仍拒绝空字符串与过短的姓名（省略 ≠ 乱填）", () => {
    expect(
      CreateEnrollmentSchema.safeParse({
        emergencyContactName: "",
        emergencyContactPhone: "13800138000",
        agreementAccepted: true,
      }).success,
    ).toBe(false);
    expect(
      CreateEnrollmentSchema.safeParse({
        emergencyContactName: "妈".repeat(31),
        emergencyContactPhone: "13800138000",
        agreementAccepted: true,
      }).success,
    ).toBe(false);
  });

  it("仍拒绝未勾选免责协议", () => {
    expect(
      CreateEnrollmentSchema.safeParse({
        emergencyContactName: "妈妈",
        emergencyContactPhone: "13800138000",
        agreementAccepted: false,
      }).success,
    ).toBe(false);
  });
});

describe("ActivityParticipantSchema —— 报名人名单契约（0006a）", () => {
  const participant = {
    userId: "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8",
    userNickname: "搭子",
    userAvatarUrl: null,
    creditScore: 94,
    preferenceSubTags: ["新手友好"],
    status: "confirmed",
    createdAt: "2026-11-01T09:00:00.000Z",
  };

  it("字段集合恰好是这七项", () => {
    const parsed = ActivityParticipantSchema.parse(participant);
    expect(Object.keys(parsed).sort()).toEqual([
      "createdAt",
      // 信用分与偏好细分标签 —— 界面上显示成「信用94 · 新手友好」那一类。
      // ⚠️ **它们不是联系方式类字段**，下面的护栏照旧盯着紧急联系人。
      "creditScore",
      "preferenceSubTags",
      "status",
      "userAvatarUrl",
      "userId",
      "userNickname",
    ]);
  });

  it("**装不下**紧急联系人姓名 / 电话", () => {
    const parsed = ActivityParticipantSchema.parse({
      ...participant,
      emergencyContactName: "张三",
      emergencyContactPhone: "13800000000",
    });
    expect(parsed).not.toHaveProperty("emergencyContactName");
    expect(parsed).not.toHaveProperty("emergencyContactPhone");
  });

  it("没有头像时是 null（不是 undefined、也不是空串）", () => {
    const parsed = ActivityParticipantSchema.parse(participant);
    expect(parsed.userAvatarUrl).toBeNull();
  });
});

describe("ErrorCode —— 报名相关的码都在", () => {
  it("报名截止、协议未同意、缺紧急联系人都有码", () => {
    expect(ErrorCode.ENROLLMENT_CLOSED).toBe("ENROLLMENT_CLOSED");
    expect(ErrorCode.AGREEMENT_REQUIRED).toBe("AGREEMENT_REQUIRED");
    expect(ErrorCode.EMERGENCY_CONTACT_REQUIRED).toBe(
      "EMERGENCY_CONTACT_REQUIRED",
    );
  });

  it("取消报名的三个码都在（幂等已取消 / 开始后不可取消 / 并发说不清）", () => {
    expect(ErrorCode.ENROLLMENT_CANCELLED).toBe("ENROLLMENT_CANCELLED");
    expect(ErrorCode.ENROLLMENT_CANCEL_CLOSED).toBe("ENROLLMENT_CANCEL_CLOSED");
    expect(ErrorCode.ENROLLMENT_CANCEL_CONFLICT).toBe(
      "ENROLLMENT_CANCEL_CONFLICT",
    );
  });
});
