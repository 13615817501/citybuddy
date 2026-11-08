/**
 * 请求封装：统一 baseURL、鉴权头、错误提示、请求取消。
 *
 * 当前为**空骨架**：只有通用请求能力，没有具体业务接口。
 * 接入业务时在这里按领域加 `xxxApi`（参考 apps/api 的路由），不要在组件里直接写 uni.request。
 */
const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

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

interface RequestOptions {
  // 注意：uni.request 的 method 类型里没有 PATCH，需要时用 POST + _method 约定
  method?: "GET" | "POST" | "PUT" | "DELETE";
  data?: unknown;
  /** 覆盖默认的登录态 token */
  token?: string | null;
  timeout?: number;
}

export async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { method = "GET", data, token, timeout = 15000 } = options;

  const res = await new Promise<UniApp.RequestSuccessCallbackResult>(
    (resolve, reject) => {
      uni.request({
        url: `${BASE_URL}${path}`,
        method,
        data: data as UniApp.RequestOptions["data"],
        timeout,
        header: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        success: resolve,
        fail: reject,
      });
    },
  );

  if (res.statusCode < 200 || res.statusCode >= 300) {
    const err = (res.data as { error?: { code?: string; message?: string } })
      ?.error;
    throw new ApiError(
      err?.code ?? "REQUEST_FAILED",
      err?.message ?? "网络异常，请稍后重试",
      res.statusCode,
    );
  }

  return res.data as T;
}
