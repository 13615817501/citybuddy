/**
 * 大陆手机号的正则 —— **B 端唯一一份**。
 *
 * ⚠️ **为什么单独一个文件**：`harness/conventions/b-end-form-validation.md` §3
 * 规定「手机号正则只允许一份，散落多处必然漂移」——
 * `scripts/check-b-end-form-validation.mjs` 会扫 `apps/admin/src` 并在
 * 出现第二份时报错（2026-12-12 实测：登录页校验加了一份后守卫立刻报红）。
 *
 * 取值与 `packages/shared` 的 `PhoneSchema` 一致（同一份口径，两端不漂）。
 */
export const PHONE_RE = /^1[3-9]\d{9}$/;

/** 邮箱的宽松格式校验（够用即可 —— 真伪由后端裁决）。 */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
