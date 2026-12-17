import { z } from "zod";
import { getToken } from "./session";

/**
 * 服务端调用业务后端的封装。
 * 只在服务端使用（Server Component / Server Action）。
 */

/**
 * 业务后端地址。
 *
 * ⚠️ **优先读 `API_URL`（运行时），其次才是 `NEXT_PUBLIC_API_URL`（构建期）** ——
 * 与 `app/login/actions.ts` 同一个口径，别只留一个。
 *
 * 为什么必须分两个变量：`next.config.ts` 的 `env` 会把 `NEXT_PUBLIC_*`
 * **在构建期内联进产物**，容器里改环境变量是没用的。而这两个地址的**受众不同**：
 *
 * | 变量                 | 谁用                       | 该填什么                                       |
 * | -------------------- | -------------------------- | ---------------------------------------------- |
 * | `NEXT_PUBLIC_API_URL` | 浏览器（客户端组件）       | 浏览器能到的地址，如 `http://localhost:3000/api/v1` |
 * | `API_URL`            | 本文件 / Server Component  | **容器网络内**的地址，如 `http://api:3000/api/v1`   |
 *
 * 在 compose 里只给 `NEXT_PUBLIC_API_URL` 的话，服务端 fetch 会打到
 * `localhost:3000` —— 那是**容器自己**，不是业务后端，症状是 B 端页面能打开但
 * 所有列表都空/报错，而浏览器开发者工具里**看不到任何失败请求**（请求根本没出浏览器）。
 */
const API_URL =
  process.env.API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://localhost:3000/api/v1";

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
