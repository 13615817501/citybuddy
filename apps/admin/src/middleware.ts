import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "./lib/session-cookie";

/**
 * B 端路由守卫 —— **没有会话 cookie 就不许进后台**。
 *
 * ⚠️ **这只是第一道门，不是全部**：
 * cookie 里有令牌 ≠ 令牌还有效 ≠ 令牌有运营角色。
 * 那两道由**后端**把关（`@Roles("operator","admin")`）——
 * 前端守卫只是**省掉一次无意义的往返**，不负责鉴权裁决。
 *
 * ⚠️ 真正「能不能进后台」的裁决在 `POST /auth/login/admin`：
 * 非运营账号在**登录那一刻**就被拒（403），根本拿不到令牌。
 */
export function middleware(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (token) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = "/login";
  // 记住原来想去哪 —— 登录完送回去
  url.search = "";
  url.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  /**
   * 拦下**除登录页与静态资源外**的所有路由。
   *
   * ⚠️ `api/` 是给未来 Route Handler 用的 —— 它们自己鉴权，不走这个守卫。
   */
  matcher: ["/((?!login|api|_next/static|_next/image|favicon.ico).*)"],
};
