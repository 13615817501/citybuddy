/**
 * AI 找局与普通条件筛选。
 *
 * ⚠️ **两个端点都要求登录态**（`POST /discovery` 的控制器没有 `@Public()`）。
 * 401 时由 `api/client.ts` 的 `isUnauthorized` 统一处理（清登录态 + 回授权页）。
 */
import { paths } from "@citybuddy/api-client";
import type {
  ActivityListDto,
  DiscoveryResultDto,
} from "@citybuddy/api-client";
import { request } from "./client";
import {
  activityFilterParams,
  type ActivityFilterInput,
} from "@/utils/discovery-view";

/** 自然语言找局的请求体（对应后端 `DiscoverDto`）。 */
export interface DiscoverRequest {
  /** 自然语言描述（后端限长 200） */
  query: string;
  /** 返回条数上限（后端默认 10） */
  limit?: number;
}

/**
 * 普通条件筛选的查询参数（对应后端 `ActivityQueryDto` 的**子集**）。
 *
 * ⚠️ **不传 `latitude` / `longitude` / `radiusM`** ——
 * 那三个参数虽然在后端 DTO 里，但 `activity.repository.ts` 的 `findMany`
 * **当前没有用它们**（`where` 里没有距离条件）→ 传了是**假参数**。
 * ⚠️ **也不传 `keyword`** —— 它是标题/描述/tags 的**子串匹配**，
 * 把一句自然语言整句丢进去会一条都匹配不到。
 */
export interface ActivityFilterQuery extends ActivityFilterInput {
  /** 活动类别（小写，如 `sports`） */
  category?: string;
  /** 城市中文名 */
  city?: string;
  /** 开始日期 YYYY-MM-DD */
  date?: string;
  page?: number;
  pageSize?: number;
}

/**
 * 匹配请求的客户端超时（毫秒）。
 *
 * ⚠️ **必须大于后端的请求级 AI 预算（5 秒）** ——
 * 否则是客户端先超时，用户看到的是「网络异常」而不是后端准备好的降级结果。
 */
const DISCOVER_TIMEOUT_MS = 10_000;

export const discoveryApi = {
  /** 自然语言找局：返回匹配的活动、理由、意图与降级标记。 */
  discover(payload: DiscoverRequest) {
    return request<DiscoveryResultDto>(paths.discovery, {
      method: "POST",
      data: payload,
      timeout: DISCOVER_TIMEOUT_MS,
    });
  },

  /** 普通条件筛选（不依赖 AI）：按类目 / 城市 / 日期列活动。 */
  listActivities(query: ActivityFilterQuery) {
    return request<ActivityListDto>(paths.activities, {
      method: "GET",
      // ⚠️ **空值要先剔掉** —— `uni.request` 会把 `undefined` 序列化成字符串
      // `"undefined"`，后端 `date` 的正则校验直接 422（见 activityFilterParams 的注释）。
      data: activityFilterParams(query),
    });
  },
};
