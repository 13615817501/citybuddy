import { describe, expect, it } from "vitest";
import { ErrorCode } from "../src/contracts/common";
import { EnrollmentSchema } from "../src/contracts/enrollment";
import {
  EmergencyContactSchema,
  UpdateEmergencyContactSchema,
} from "../src/contracts/user";

describe("EmergencyContactSchema —— 紧急联系人契约（0004b）", () => {
  it("接受合法的姓名与电话", () => {
    const contact = EmergencyContactSchema.parse({
      name: "妈妈",
      phone: "13800138000",
    });
    expect(contact.name).toBe("妈妈");
    expect(contact.phone).toBe("13800138000");
  });

  it("拒绝空姓名", () => {
    expect(
      EmergencyContactSchema.safeParse({ name: "", phone: "13800138000" })
        .success,
    ).toBe(false);
  });

  it("拒绝过短的姓名（超过 30 字）", () => {
    expect(
      EmergencyContactSchema.safeParse({
        name: "妈".repeat(31),
        phone: "13800138000",
      }).success,
    ).toBe(false);
  });

  it("拒绝过短的电话（少于 6 位）", () => {
    expect(
      EmergencyContactSchema.safeParse({ name: "妈妈", phone: "12345" })
        .success,
    ).toBe(false);
  });

  it("请求体与响应体是同一组字段", () => {
    const payload = { name: "爸爸", phone: "13800138000" };
    expect(UpdateEmergencyContactSchema.parse(payload)).toEqual(payload);
  });
});

describe("EnrollmentSchema —— 紧急联系人字段的可见性（0004b）", () => {
  const base = {
    id: "3f1a2b4c-5d6e-4f70-8192-a3b4c5d6e7f8",
    activityId: "4f2b3c4d-5e6f-4071-8292-a3b4c5d6e7f8",
    userId: "5a3b4c5d-6e7f-4082-93a3-b4c5d6e7f8a3",
    userNickname: "阿搭",
    status: "pending",
    emergencyContactPhone: "******",
    agreementAcceptedAt: "2026-11-16T00:00:00.000Z",
    createdAt: "2026-11-16T00:00:00.000Z",
  };

  it("非本人视角的姓名缺省为 null", () => {
    const enrollment = EnrollmentSchema.parse(base);
    expect(enrollment.emergencyContactName).toBeNull();
  });

  it("本人视角可以带明文姓名", () => {
    const enrollment = EnrollmentSchema.parse({
      ...base,
      emergencyContactName: "妈妈",
    });
    expect(enrollment.emergencyContactName).toBe("妈妈");
  });

  it("电话恒为必填（掩码也要给）", () => {
    const { emergencyContactPhone: _phone, ...withoutPhone } = base;
    expect(EnrollmentSchema.safeParse(withoutPhone).success).toBe(false);
  });
});

describe("ErrorCode —— 紧急联系人", () => {
  it("未填写紧急联系人有独立的码", () => {
    expect(ErrorCode.EMERGENCY_CONTACT_NOT_FOUND).toBe(
      "EMERGENCY_CONTACT_NOT_FOUND",
    );
  });
});
