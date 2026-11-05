import { HelperSchema, type Helper } from '@citybuddy/shared';

/**
 * 请求封装：统一 baseURL、鉴权头、错误提示、请求取消。
 * 组件里不要直接写 uni.request —— 统一走这里。
 */
const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  data?: unknown;
  /** 覆盖默认的登录态 token */
  token?: string | null;
  timeout?: number;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', data, token, timeout = 15000 } = options;

  const res = await new Promise<UniApp.RequestSuccessCallbackResult>((resolve, reject) => {
    uni.request({
      url: `${BASE_URL}${path}`,
      method,
      data: data as UniApp.RequestOptions['data'],
      timeout,
      header: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      success: resolve,
      fail: reject,
    });
  });

  if (res.statusCode < 200 || res.statusCode >= 300) {
    const err = (res.data as { error?: { code?: string; message?: string } })?.error;
    throw new ApiError(
      err?.code ?? 'REQUEST_FAILED',
      err?.message ?? '网络异常，请稍后重试',
      res.statusCode,
    );
  }

  return res.data as T;
}

export const helpersApi = {
  /** 按技能 / 状态 / 距离搜索帮手 */
  search(params: {
    skills?: string;
    latitude?: number;
    longitude?: number;
    radiusM?: number;
    page?: number;
    pageSize?: number;
  }) {
    return request<{ items: Helper[]; page: number; pageSize: number }>('/helpers', {
      method: 'GET',
      data: params,
    });
  },
};

/** 运行时校验：外部数据先过 schema 再用。 */
export function parseHelper(raw: unknown): Helper {
  return HelperSchema.parse(raw);
}
