/**
 * 会话 cookie 的名字 —— **单独一个文件**。
 *
 * ⚠️ 为什么不放在 `session.ts` 里：那个文件 import 了 `next/headers`，
 * 而 `middleware.ts` 跑在 Edge runtime 上，不能 import 服务端专用的模块。
 * 两边共用一个常量、但不共用一个模块 —— 这样 middleware 不会把
 * `next/headers` 拖进它的 bundle。
 */
export const SESSION_COOKIE = "cb_admin_token";
/** 运营资料（昵称 + 角色）—— 侧边栏用户卡展示用，非敏感。 */
export const PROFILE_COOKIE = "cb_admin_profile";
