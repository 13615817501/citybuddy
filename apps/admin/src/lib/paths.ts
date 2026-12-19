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
  /** 恢复上架（0010a）—— 仅限被强制下架的活动 */
  activityRestore: (id: string) => `/admin/activities/${id}/restore`,

  /** 发布官方活动（0007c）—— `isOfficial` 由服务端强制，请求体不接受它 */
  officialActivities: "/admin/activities",
  /** 官方发布身份列表（身份选择器的数据源；可能为空数组） */
  officialHosts: "/admin/official-hosts",
  /** 草稿上线 */
  officialActivityPublish: (id: string) => `/admin/activities/${id}/publish`,
  /** 官方活动封面图直传地址（归属登记到当前运营账号） */
  officialActivityCoverUploadUrl: "/admin/activities/cover-upload-url",
  /** 官方活动 AI 帮写（失败时回显已填内容，靠 `degraded` 区分） */
  officialActivityCopywriting: "/admin/activities/copywriting",
  /** 官方种子池统计 —— 只有「进行中」与「今日新增」两项 */
  officialActivityStats: "/admin/official-activities/stats",

  /**
   * 行政区划列表（城市 + 区域，扁平）。
   *
   * ⚠️ **B 端也不许硬编码一份区划字典** —— 字典的唯一事实源在后端
   * （`apps/api/src/common/geo/districts.ts`），前端复制一份就会漂移。
   * 这个端点是 `@Public()` 的，B 端服务端取数不需要令牌。
   */
  geoDistricts: "/geo/districts",

  /** 用户列表 */
  users: "/admin/users",
  /** 用户统计：注册用户总数 + 平均信用分（空库平均分为 null） */
  userStats: "/admin/users/stats",
  /**
   * 用户详情（基础信息 + 信用纠偏记录）—— **只读**，按需取。
   *
   * ⚠️ 列表接口**不**返回纠偏历史（列表要分页，不能拖着几十条记录跑）。
   */
  userDetail: (id: string) => `/admin/users/${id}`,
  /** 封禁用户 */
  userBan: (id: string) => `/admin/users/${id}/ban`,
  /** 解封用户（BANNED → ACTIVE；封禁之后必须有的另一半） */
  userUnban: (id: string) => `/admin/users/${id}/unban`,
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

  /** AI 调试台：最近的匹配日志（最近 20 条） */
  aiDebugLogs: "/admin/ai-debug",
  /** AI 调试台：匹配记录（分页 + 搜索）—— 历史抽屉用 */
  aiDebugHistory: "/admin/ai-debug/history",
  /** AI 调试台：AI 微服务连通状态（真实探测 `/health`） */
  aiDebugAiStatus: "/admin/ai-debug/ai-status",
  /** AI 调试台：输入 Query 试跑（只读 —— 不写日志、不占限流、不带用户上下文） */
  aiDebugRun: "/admin/ai-debug/run",
  /** AI 调试台：最近的检索评测快照（读不到为 null） */
  aiDebugEval: "/admin/ai-debug/eval",
} as const;
