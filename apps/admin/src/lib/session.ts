import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, PROFILE_COOKIE } from "./session-cookie";

export { SESSION_COOKIE, PROFILE_COOKIE };

/**
 * B 端会话 —— **令牌存 httpOnly cookie**。
 *
 * ## 为什么是 cookie 而不是 localStorage
 *
 * B 端是 Next.js **Server Component** 架构 —— 列表页在**服务端**取数，
 * 令牌必须在服务端拿得到。localStorage 只有浏览器能读，服务端读不到
 * （除非额外做一个「把 token 传给服务端」的桥，那等于把令牌暴露给 JS）。
 * httpOnly cookie 由浏览器自动随请求带上，且 **JS 读不到**。
 *
 * ## 代价（明说，不藏）
 *
 * 令牌存在 cookie 里，服务端**没有吊销表** —— 「登出」只是删 cookie，
 * 令牌在有效期内仍然可用。JWT 有效期本身有限，
 * 这个代价 MVP 阶段可接受；要即时吊销得引服务端 session（后续迭代）。
 */

/** 会话有效期（秒）：默认 8 小时；勾「记住登录状态（30天）」则 30 天。 */
const SESSION_MAX_AGE = 60 * 60 * 8;
const REMEMBER_MAX_AGE = 60 * 60 * 24 * 30;

/** 侧边栏展示的运营资料（昵称 + 角色）—— 非敏感，单独一个 cookie。 */
export interface AdminProfile {
  nickname: string;
  roles: string[];
}

/** 取当前令牌；没有就是未登录。 */
export async function getToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE)?.value ?? null;
}

/** 写会话 cookie —— **只能在 Server Action / Route Handler 里调**。 */
export async function setSession(
  token: string,
  profile: AdminProfile,
  remember: boolean,
): Promise<void> {
  const store = await cookies();
  const maxAge = remember ? REMEMBER_MAX_AGE : SESSION_MAX_AGE;
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  });
  store.set(PROFILE_COOKIE, JSON.stringify(profile), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  });
}

/** 清会话（登出）。 */
export async function clearSession(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  store.delete(PROFILE_COOKIE);
}

/**
 * 取令牌，没有就**重定向到登录页**。
 *
 * ⚠️ 用 `redirect()` 而不是抛异常 —— 它在服务端渲染阶段直接把响应
 * 变成跳转，**不会**先把半截页面发出去。
 */
export async function requireToken(): Promise<string> {
  const token = await getToken();
  if (!token) redirect("/login");
  return token;
}

/** 取运营资料（侧边栏用户卡）；解析失败返回 null，页面降级显示。 */
export async function getProfile(): Promise<AdminProfile | null> {
  const store = await cookies();
  const raw = store.get(PROFILE_COOKIE)?.value;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AdminProfile;
    if (typeof parsed.nickname !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}
