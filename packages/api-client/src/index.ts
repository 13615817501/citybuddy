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
} as const;

export * from "./generated/types";
