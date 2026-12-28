/**
 * @citybuddy/api-client
 *
 * ⚠️ **只有 `src/generated/**` 是生成物**（`pnpm codegen` 从 `openapi.json` 生成，
 * **禁止手工编辑**，手改会在下次 codegen 时丢失）。
 *
 * **本文件（`src/index.ts`）是手工维护的** ——
 * `codegen.mjs` 只写 `src/generated/types.ts`，**不碰本文件**，
 * 所以这里的路径常量与说明都是人写的、也需要人维护。
 *
 * 路径常量是**跨端路径的唯一事实源** ——
 * 各端**只引用这里的名字**，不许在业务代码里手写裸路径
 * （裸路径 = 第二个事实源 = 改路由时漂）。
 */

export const paths = {
  activities: "/activities",
  activityById: (id: string) => `/activities/${id}`,
  /**
   * 该活动的团长联系方式 —— **只有该活动的未取消报名者能取到**。
   *
   * ⚠️ **它是一个独立端点，不在活动详情里** ——
   * `GET /activities/{id}` 对**所有登录用户**开放，
   * 把手机号放进详情就等于发给未报名者（违反 `enrollment` 的可见性约束）。
   */
  hostContact: (id: string) => `/activities/${id}/host-contact`,
  discovery: "/discovery",
  /** AI 帮写活动文案 */
  activityCopywriting: "/activities/copywriting",
  /** 取封面图的预签名上传地址（文件直传对象存储，不经后端） */
  coverUploadUrl: "/activities/cover-upload-url",
  enrollments: "/enrollments",
  /**
   * 某活动上的报名 —— **同路径不同方法**：
   *
   * - `POST`   报名
   * - `GET`    该活动的报名人名单
   * - `DELETE` **取消**本人的报名（0020；活动开始前才允许）
   *
   * ⚠️ **取消不需要另开一条路径** —— 取消的对象就是「我对这个活动的报名」，
   * 自然键是 `(activityId, userId)`，与报名同路径不同方法最贴近 REST 直觉。
   */
  enrollmentByActivity: (activityId: string) =>
    `/enrollments/activities/${activityId}`,
  myEnrollments: "/enrollments/mine",
  /**
   * 提交举报 —— 被举报对象可以是活动或用户。
   *
   * ⚠️ 举报「团长滥用联系方式」时 `targetType` 是 `user`，
   * 那正是「联系方式被滥用 → 举报受理 → 可封禁」这条链路需要的。
   */
  reports: "/reports",
  health: "/health",
  /** 行政区划列表（公开接口）—— 选常住区用 */
  geoDistricts: "/geo/districts",
  /** 微信授权登录（公开接口） */
  loginWechat: "/auth/login/wechat",
  /** 更新我的偏好标签与常住区域（仅本人） */
  updatePreferences: "/users/me/preferences",
  /** 我的资料（个人中心） */
  me: "/users/me",
  /**
   * 本人的紧急联系人（仅本人可见）—— 报名时可复用。
   *
   * ⚠️ **404 是正常状态**，不是失败：账号上没存过时后端返回
   * `EMERGENCY_CONTACT_NOT_FOUND`（404），意思是「还没填过」，
   * **不是**「请求失败」（`0008a-1` 踩过「把失败显示成没有数据」的坑）。
   */
  emergencyContactsMe: "/emergency-contacts/me",
  /** 待评价活动列表（我作为团长、已结束、尚未评价全部参加者） */
  pendingReviews: "/users/me/pending-reviews",
  /** 我收到的评价 */
  myRatings: "/users/me/ratings",
  /** 我的信用分变动历史 */
  myCreditRecords: "/users/me/credit-records",
  /** 我发起的活动列表 */
  hostedByMe: "/activities/hosted-by-me",
  /**
   * 取消我发起的活动 —— 只有发起人能取消，且**活动开始后不可取消**。
   *
   * ⚠️ 后端的 `CancelActivityDto` 里 `reason` 是**可选**的，
   * 而 `packages/shared` 的契约里没有对应的 schema ⇒ 前端**不发 body**
   * （不扩共享契约，也不必为了一个可选字段跑 codegen）。
   */
  cancelActivity: (id: string) => `/activities/${id}/cancel`,
  /** 导出报名表 CSV */
  enrollmentExport: (activityId: string) =>
    `/enrollments/activities/${activityId}/export`,
  /** 提交评价 */
  submitReview: (activityId: string, revieweeId: string) =>
    `/activities/${activityId}/reviews/${revieweeId}`,
  /** 查看某活动团长已给出的评价 */
  reviewsByActivity: (activityId: string) =>
    `/activities/${activityId}/reviews`,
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
