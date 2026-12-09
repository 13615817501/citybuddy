import { redirect } from "next/navigation";
import { ApiError } from "./api";

/**
 * 运营操作的结果 —— 失败时带一句**能给运营看**的中文。
 *
 * ⚠️ 不直接透传后端的 message —— 后端的话术面向接口调用方，
 * 运营看到「没有访问该资源的权限」会一头雾水。这里翻成「人话」。
 */
export interface ActionResult {
  ok: boolean;
  message?: string;
}

/** 后端错误码 → 中文提示（认不出的回退到后端原文）。 */
const ERROR_MESSAGES: Record<string, string> = {
  ACTIVITY_NOT_FOUND: "活动不存在（可能已被删除）",
  USER_NOT_FOUND: "用户不存在",
  SENSITIVE_WORD_NOT_FOUND: "敏感词不存在",
  ACTIVITY_NOT_HOST: "只有活动发起人可以导出报名表",
  ACTIVITY_OFFLINE: "活动已下架",
  ACTIVITY_ALREADY_STARTED: "活动开始时间已过 —— 开始时间必须晚于当前时间",
  /// 与「已开始」分开：那是时间过了，这是状态不对（重复点击或页面已过期）
  ACTIVITY_NOT_DRAFT: "该活动不是草稿，不能再次发布上线",
  /// 发布身份不合法 —— 不是「你没权限」，是「你选的身份不对」
  HOST_NOT_OFFICIAL: "发布身份不是平台登记的官方账号，请重新选择",
  MODERATION_REJECTED: "内容包含不合规信息，请修改后再提交",
  ROLE_REQUIRED: "没有操作权限",
  VALIDATION_ERROR: "提交的内容不合法",
};

/**
 * 把后端异常翻成一句人话。
 *
 * ⚠️ **401 → 回登录页**（会话失效），其余错误就地显示在弹窗里。
 */
export function toActionResult(error: unknown): ActionResult {
  if (error instanceof ApiError) {
    if (error.status === 401) redirect("/login");
    return { ok: false, message: ERROR_MESSAGES[error.code] ?? error.message };
  }
  return { ok: false, message: "操作失败，请稍后重试" };
}
