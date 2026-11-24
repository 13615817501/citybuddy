import { z } from "zod";
import { getToken } from "./session";

/**
 * 服务端调用业务后端的封装。
 * 只在服务端使用（Server Component / Server Action）。
 */

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000/api/v1";

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const ErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

/**
 * 调后端接口。
 *
 * ⚠️ **令牌从会话 cookie 自动带上** —— 不需要每个调用点都传一遍，
 * 也**不会**把令牌漏在某个新写的调用里。
 *
 * ⚠️ **只在服务端调用** —— `cookies()` 在客户端组件里会抛错。
 */
export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const token = await getToken();

  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const parsed = ErrorBodySchema.safeParse(
      await res.json().catch(() => null),
    );
    throw new ApiError(
      parsed.success ? parsed.data.error.code : "REQUEST_FAILED",
      parsed.success ? parsed.data.error.message : `请求失败（${res.status}）`,
      res.status,
    );
  }

  return (await res.json()) as T;
}
