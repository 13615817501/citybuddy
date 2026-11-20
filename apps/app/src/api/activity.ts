/**
 * 活动详情。
 *
 * ⚠️ **列表端点不在这里** —— `GET /activities` 已经由 `discoveryApi.listActivities`
 * 封装（找局页的「转为筛选」在用），**同一个端点不写第二份封装**
 * （两份实现迟早漂 —— `0006c` 的「别把报名数写成报名条数」是同一类教训）。
 */
import { paths } from "@citybuddy/api-client";
import type { ActivityDto } from "@citybuddy/api-client";
import { request } from "./client";

export const activityApi = {
  /**
   * 活动详情。
   *
   * ⚠️ **后端不按状态过滤** —— `activity.repository.ts` 的 `findById` 直接查，
   * 已取消 / 已下架 / 已结束的活动**照样查得到**（状态由 `deriveActivityStatus`
   * 在读取时算出来）。
   * → **页面必须自己判断状态**（`activityJoinability`），
   * 别指望「查不到就是没有」。
   */
  get(id: string) {
    return request<ActivityDto>(paths.activityById(id), { method: "GET" });
  },
};
