/**
 * 请求封装：统一 baseURL、鉴权头、错误提示、请求取消。
 *
 * 接入业务时在这里按领域加 `xxxApi`（参考 apps/api 的路由），不要在组件里直接写 uni.request。
 */
import { useUserStore } from "@/stores/user";

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    /**
     * 后端给的**错误详情**（`{ error: { code, message, details? } }` 里的 `details`）。
     *
     * ⚠️ **为什么带上它**：有些失败要**说清楚缺了什么**才可执行 ——
     * 报名的 `EMERGENCY_CONTACT_REQUIRED` 在 `details.missing` 里指明缺的是
     * 姓名还是电话（「只填一项」时，用户不知道自己漏了哪个）。
     * 丢了 `details` 就只能笼统地说「填写紧急联系人」→ 用户来回试。
     */
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * 是不是「登录态失效」—— 上层据此清理登录态并回授权页。
 *
 * **为什么要单独一个函数**：401 在这个系统里有两种含义
 * （令牌过期 / 微信授权凭证无效），但**对 C 端页面的动作是一样的**：
 * 清登录态 + 回授权页。别处自己判 `status === 401` 会漏。
 */
export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

interface RequestOptions {
  // 注意：uni.request 的 method 类型里没有 PATCH，需要时用 POST + _method 约定
  method?: "GET" | "POST" | "PUT" | "DELETE";
  data?: unknown;
  /** 覆盖默认的登录态 token */
  token?: string | null;
  /** 关闭鉴权（公开接口，如登录、区划列表） */
  auth?: boolean;
  timeout?: number;
}

export async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { method = "GET", data, token, auth = true, timeout = 15000 } = options;

  /**
   * 令牌从 store 取，**不在调用点手动传** ——
   * 每处都要手动带 token，漏一处就是一个「未登录」的诡异报错。
   */
  const resolvedToken = token ?? (auth ? useUserStore().token : null);

  const res = await new Promise<UniApp.RequestSuccessCallbackResult>(
    (resolve, reject) => {
      uni.request({
        url: `${BASE_URL}${path}`,
        method,
        data: data as UniApp.RequestOptions["data"],
        timeout,
        header: {
          "Content-Type": "application/json",
          ...(resolvedToken
            ? { Authorization: `Bearer ${resolvedToken}` }
            : {}),
        },
        success: resolve,
        fail: reject,
      });
    },
  );

  if (res.statusCode < 200 || res.statusCode >= 300) {
    const err = (
      res.data as {
        error?: { code?: string; message?: string; details?: unknown };
      }
    )?.error;
    throw new ApiError(
      err?.code ?? "REQUEST_FAILED",
      err?.message ?? "网络异常，请稍后重试",
      res.statusCode,
      err?.details,
    );
  }

  return res.data as T;
}
