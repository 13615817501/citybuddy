/**
 * 活动详情与**发局**。
 *
 * ⚠️ **列表端点不在这里** —— `GET /activities` 已经由 `discoveryApi.listActivities`
 * 封装（找局页的「转为筛选」在用），**同一个端点不写第二份封装**
 * （两份实现迟早漂 —— `0006c` 的「别把报名数写成报名条数」是同一类教训）。
 */
import { paths } from "@citybuddy/api-client";
import type {
  ActivityDto,
  ActivityListDto,
  CopywritingRequestDto,
  CopywritingResponseDto,
  CoverUploadUrlRequestDto,
  CoverUploadUrlResponseDto,
  CreateActivityDto,
  HostContactDto,
} from "@citybuddy/api-client";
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

  /**
   * 该活动的团长联系方式 —— **只有该活动的未取消报名者能取到**。
   *
   * ⚠️ **它不在活动详情里** —— 详情对所有登录用户开放，
   * 手机号放进去就等于发给未报名者。
   * ⚠️ **`phone` 为 `null` 有两种含义**：团长没填，或密文解不开。
   * 两种都按「尚未提供」处理 —— 页面说明当前无法通过平台联系团长。
   */
  hostContact(activityId: string) {
    return request<HostContactDto>(paths.hostContact(activityId), {
      method: "GET",
    });
  },

  /**
   * 发起活动。
   *
   * ⚠️ **空值不能进请求体** —— `uni.request` 会把值为 `undefined` 的字段
   * 序列化成字符串 `"undefined"`（D13 踩过的坑，同一条）。
   * → 这里显式挑出有值的字段。
   */
  create(payload: CreateActivityDto) {
    return request<ActivityDto>(paths.activities, {
      method: "POST",
      data: pruneUndefined(payload),
    });
  },

  /**
   * 取封面图的上传地址（**直传对象存储**，文件不经后端）。
   */
  coverUploadUrl(payload: CoverUploadUrlRequestDto) {
    return request<CoverUploadUrlResponseDto>(paths.coverUploadUrl, {
      method: "POST",
      data: payload,
    });
  },

  /**
   * AI 帮写文案。
   *
   * ⚠️ **帮写失败时后端返回的是用户自己的输入**（`engine: "fallback"`），
   * 前端据此提示「生成失败」而不是把内容当成生成结果。
   */
  copywriting(payload: CopywritingRequestDto) {
    return request<CopywritingResponseDto>(paths.activityCopywriting, {
      method: "POST",
      data: payload,
    });
  },

  /**
   * 我发起的活动列表 —— 不含已取消，按创建时间倒序。
   */
  hostedByMe() {
    return request<ActivityListDto>(paths.hostedByMe, { method: "GET" });
  },

  /**
   * 取消我发起的活动。
   *
   * ⚠️ **不发 body** —— 后端 `CancelActivityDto.reason` 是**可选**的，
   * 而 `packages/shared` 的契约里没有对应 schema ⇒ 前端**不扩共享契约**，
   * 也不必为了一个可选字段跑 `pnpm codegen`。
   *
   * ⚠️ **只有发起人能取消**，且**活动开始后不可取消**（后端 422
   * `ACTIVITY_ALREADY_STARTED`）—— 前端会先拦一道，但**后端那道才是准的**。
   */
  cancel(activityId: string) {
    return request<ActivityDto>(paths.cancelActivity(activityId), {
      method: "POST",
    });
  },
};

/**
 * 剔掉值为 `undefined` 的字段。
 *
 * ⚠️ **为什么必须剔** —— `uni.request` 会把 `undefined` 序列化成字符串
 * `"undefined"`，而 `title: "undefined"` 是一个**看起来合法的标题**
 * （长度 9，能过 `@MinLength(1)`）→ 用户会发布出一个叫 "undefined" 的活动。
 */
function pruneUndefined<T extends object>(payload: T): T {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value !== undefined) result[key] = value;
  }
  return result as T;
}
