/**
 * 登录页的**字段校验规则**。
 *
 * ⚠️ **为什么单独一个文件**：Next.js 的路由类型约束规定 page 模块**只能导出**
 * `default` / `metadata` / `config` 等少数符号（导出别的会报
 * 「does not satisfy the constraint '{ [x: string]: never; }'」）。
 * 校验函数要能被单测直接引用，所以放到 `lib/` 下。
 */

import { EMAIL_RE, PHONE_RE } from "./phone";

/**
 * 管理员账号的格式校验。
 *
 * ⚠️ **账号可以是手机号或邮箱**（B 端账号开通时两种都发），
 * 所以校验是「非空 + 两者之一格式对」。
 *
 * @returns 错误文案；**通过时返回 `undefined`**（不是空串 —— 空串会被当成「有错」）。
 */
export function validateAccount(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return "请填写管理员账号";
  const isPhone = PHONE_RE.test(trimmed);
  const isEmail = EMAIL_RE.test(trimmed);
  if (!isPhone && !isEmail) return "请输入手机号或正确的邮箱";
  return undefined;
}

/** 密码校验 —— 只判非空（长度 / 强度规则由后端裁决，前端不猜）。 */
export function validatePassword(value: string): string | undefined {
  if (!value) return "请填写登录密码";
  return undefined;
}
