/**
 * B 端调用的后端路径 —— **唯一事实源**。
 *
 * ⚠️ 业务代码里**不许写裸路径**（裸路径 = 第二个事实源 = 改路由时漂）。
 * 各处只引用这里的名字。
 *
 * ⚠️ 为什么不复用 `packages/api-client` 的 `paths`：那个包是**生成物**
 * （`pnpm codegen` 从 openapi.json 生成，**禁止手改**），而 `apps/admin`
 * **不依赖** api-client。B 端要用的契约放在 `packages/shared`
 * （跨端契约的事实源），路径常量同理放在本应用内。
 */
export const adminPaths = {
  /** B 端运营登录（手机号 + 验证码；账号须具备运营角色，且不自动建号） */
  adminLogin: "/auth/login/admin",

  /** 看板：当日 DAU / 发布量 / AI 成功率 / 降级率 / 待处理举报数 */
  dashboard: "/admin/dashboard",

  /** 活动列表 */
  activities: "/admin/activities",
  /** 强制下架活动 */
  activityOffline: (id: string) => `/admin/activities/${id}/offline`,

  /** 用户列表 */
  users: "/admin/users",
  /** 封禁用户 */
  userBan: (id: string) => `/admin/users/${id}/ban`,
  /** 调整信用分（绝对值 + 原因 + 有效期） */
  userCreditScore: (id: string) => `/admin/users/${id}/credit-score`,

  /** 举报列表 */
  reports: "/admin/reports",
  /** 处理举报 */
  reportResolve: (id: string) => `/admin/reports/${id}/resolve`,

  /** 敏感词列表 */
  sensitiveWords: "/admin/sensitive-words",
  /** 停用 / 启用敏感词 */
  sensitiveWord: (id: string) => `/admin/sensitive-words/${id}`,
} as const;
