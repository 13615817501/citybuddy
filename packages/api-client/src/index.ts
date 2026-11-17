/**
 * @citybuddy/api-client
 *
 * 本文件由 `pnpm codegen` 从 `openapi.json` 生成，**禁止手工编辑**。
 * 手改会在下次 codegen 时丢失。
 *
 * 生成内容：路径常量、请求/响应类型、调用函数。
 * 手工维护的部分放在 codegen.mjs 的配置里。
 */

export const paths = {
  activities: "/activities",
  activityById: (id: string) => `/activities/${id}`,
  discovery: "/discovery",
  enrollments: "/enrollments",
  enrollmentByActivity: (activityId: string) =>
    `/enrollments/activities/${activityId}`,
  myEnrollments: "/enrollments/mine",
  secretCode: (id: string) => `/enrollments/${id}/secret-code`,
  health: "/health",
  /** 行政区划列表（公开接口）—— 选常住区用 */
  geoDistricts: "/geo/districts",
  /** 微信授权登录（公开接口） */
  loginWechat: "/auth/login/wechat",
  /** 更新我的偏好标签与常住区域（仅本人） */
  updatePreferences: "/users/me/preferences",
  /** 我的资料（个人中心） */
  me: "/users/me",
} as const;

/**
 * **枚举去哪拿**：
 *
 * 类型现在由 OpenAPI 真正生成，枚举值是**内联联合类型** ——
 * 所以没有单独的 `ActivityCategory` / `ActivityStatus` / `FeeMode` 导出了。
 * 需要具名枚举时有两个选择：
 *
 * 1. 从 DTO 上取：`ActivityDto["category"]`（推荐，类型永远与接口一致）；
 * 2. 从 `@citybuddy/shared` 取 —— 那是跨端契约的唯一事实源，
 *    但 **`apps/app` 目前还没依赖它**（`apps/admin` 依赖了），
 *    C 端要用得先加依赖。
 */
export * from "./generated/types";
