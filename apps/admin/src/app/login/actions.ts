"use server";

import { setSession } from "@/lib/session";
import { adminPaths } from "@/lib/paths";

/**
 * B 端登录的 Server Action（账号 + 密码，按设计稿 B01）。
 *
 * ⚠️ **令牌只写进 httpOnly cookie**，不返回给浏览器 ——
 * 返回了它就会出现在客户端的 JS 作用域里，等于把令牌交给前端。
 */

/** 登录结果 —— 失败时带一句**能给运营看**的中文。 */
export interface LoginResult {
  ok: boolean;
  message?: string;
}

/**
 * 后端错误码 → 中文提示。
 *
 * ⚠️ **后端刻意不区分「账号不存在」与「密码错」**（防枚举），
 * 这里也就只有一句统一话术 —— 不要「贴心地」区分，那会把
 * 服务端的防枚举设计在前端漏出去。
 */
const ERROR_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "账号或密码不正确",
  ROLE_REQUIRED: "该账号不是运营人员，无法进入后台",
  USER_BANNED: "账号已被封禁",
};

export async function loginAdmin(
  account: string,
  password: string,
  remember: boolean,
): Promise<LoginResult> {
  const apiUrl =
    process.env.API_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    "http://localhost:3000/api/v1";

  let payload: unknown;
  try {
    const res = await fetch(`${apiUrl}${adminPaths.adminLogin}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account: account.trim(), password }),
      cache: "no-store",
    });
    payload = await res.json().catch(() => null);

    if (!res.ok) {
      const errorCode =
        (payload as { error?: { code?: string } } | null)?.error?.code ?? "";
      return {
        ok: false,
        message:
          ERROR_MESSAGES[errorCode] ??
          (payload as { error?: { message?: string } } | null)?.error
            ?.message ??
          "登录失败，请稍后重试",
      };
    }
  } catch {
    // 网络不通 / 后端没起来 —— 不要把技术错误甩给运营
    return { ok: false, message: "连不上服务，请确认后端已启动" };
  }

  const body = payload as {
    accessToken?: string;
    user?: { nickname?: string; roles?: string[] };
  } | null;
  if (!body?.accessToken) {
    return { ok: false, message: "登录失败，请稍后重试" };
  }

  await setSession(
    body.accessToken,
    {
      nickname: body.user?.nickname ?? "运营人员",
      roles: body.user?.roles ?? [],
    },
    remember,
  );
  return { ok: true };
}
