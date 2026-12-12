import { describe, expect, it } from "vitest";
import { validateAccount, validatePassword } from "../lib/login-validation";

/**
 * 登录页的字段校验（`b-end-form-validation.md` §2 / §3）。
 *
 * ⚠️ **契约要点**：通过时返回 **`undefined`** 而不是空串 ——
 * 空串会被 `FieldError` 当成「有错」渲染出一段空白。
 */
describe("validateAccount", () => {
  it("空 → 提示填写", () => {
    expect(validateAccount("")).toBe("请填写管理员账号");
    expect(validateAccount("   ")).toBe("请填写管理员账号");
  });

  it("手机号格式正确 → 通过（返回 undefined）", () => {
    expect(validateAccount("13800138000")).toBeUndefined();
  });

  it("邮箱格式正确 → 通过", () => {
    expect(validateAccount("haolin.lin@citybuddy.internal")).toBeUndefined();
  });

  it("格式都不对 → 提示格式", () => {
    expect(validateAccount("abc")).toBe("请输入手机号或正确的邮箱");
    expect(validateAccount("1380013800")).toBe("请输入手机号或正确的邮箱");
    expect(validateAccount("138001380001")).toBe("请输入手机号或正确的邮箱");
    expect(validateAccount("a@b")).toBe("请输入手机号或正确的邮箱");
    expect(validateAccount("haolin.lin@")).toBe("请输入手机号或正确的邮箱");
  });

  it("前后空白不影响判定（先 trim 再验）", () => {
    expect(validateAccount("  13800138000  ")).toBeUndefined();
  });
});

describe("validatePassword", () => {
  it("空 → 提示填写；非空 → 通过", () => {
    expect(validatePassword("")).toBe("请填写登录密码");
    expect(validatePassword("x")).toBeUndefined();
    // 长度 / 强度由后端裁决，前端不猜
    expect(validatePassword("1")).toBeUndefined();
  });
});
