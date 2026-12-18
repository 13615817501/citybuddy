import { z } from "zod";

/**
 * B 端「活动审核列表」的**分页契约**（`0010a`）。
 *
 * ## 为什么进 `packages/shared`
 *
 * ⚠️ **此前两个 B 端页面各自手写了一份类型声明**
 * （`activities/page.tsx` 的 `ActivityRow` 与 `official-activities/page.tsx` 的
 * `OfficialActivityRow`），而后端只返回一份数据。
 *
 * 后果实测（2026-12-12）：后端把返回结构从裸数组改成 `{ list, total }`
 * （分页规范要求），两个页面**类型声明没跟着改** —— TypeScript 不报错
 * （类型是调用点自己写的「谎言」），运行时炸在 `rows.value.map is not a function`。
 *
 * 所以：**形状只在这里定义一次**，页面从这里取类型 —— 形状变了，两边同时编译失败。
 */
export const AdminActivityPageSchema = z.object({
  /** 当前页的活动 */
  list: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      coverUrl: z.string().nullable(),
      category: z.string(),
      status: z.string(),
      scheduledAt: z.string(),
      capacity: z.number().int().min(0),
      enrolledCount: z.number().int().min(0),
      feeMode: z.string(),
      feeCents: z.number().int().nullable(),
      offlineReason: z.string().nullable(),
      createdAt: z.string(),
      city: z.string().nullable(),
      district: z.string().nullable(),
      address: z.string().nullable(),
      isOfficial: z.boolean(),
      host: z.object({
        id: z.string(),
        nickname: z.string(),
        creditScore: z.number(),
        avatarUrl: z.string().nullable(),
        isOfficialHost: z.boolean(),
      }),
    }),
  ),
  /** **过滤后**的总条数（不是全表条数） */
  total: z.number().int().min(0),
});
export type AdminActivityPage = z.infer<typeof AdminActivityPageSchema>;

/**
 * B 端「匹配记录」的分页契约（`0010a` 历史抽屉）。
 *
 * ⚠️ **同一个 query 只保留最新一条** —— e2e 与 smoke 会反复打同一句话，
 * 库里于是堆着几十条一模一样的记录；抽屉里满屏重复没法看。
 */
export const AdminMatchLogPageSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      query: z.string(),
      degraded: z.boolean(),
      latencyMs: z.number().int().min(0),
      createdAt: z.string(),
    }),
  ),
  total: z.number().int().min(0),
});
export type AdminMatchLogPage = z.infer<typeof AdminMatchLogPageSchema>;

/**
 * B 端看板的**一天**（趋势图的一格）。
 *
 * ⚠️ **`date` 是东八区的日历日**（`YYYY-MM-DD`）—— 不是 ISO 时间戳。
 * 后端按东八区日界归并（与看板既有「今日」口径同一套日界），
 * 前端直接当横轴刻度用；带时刻会让两端各算一遍、差 8 小时。
 */
export const AdminTrendPointSchema = z.object({
  /** 东八区日历日，`YYYY-MM-DD` */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** 当天有匹配行为的**用户数**（匿名匹配不算一个人，与 DAU 同口径） */
  matchUsers: z.number().int().min(0),
  /** 当天新发布的活动数 */
  publishedActivities: z.number().int().min(0),
});
export type AdminTrendPoint = z.infer<typeof AdminTrendPointSchema>;

/** 品类分布里的一项（0011）。 */
export const AdminCategoryDistributionItemSchema = z.object({
  /** 活动品类（枚举名，如 `SPORTS`） */
  category: z.string().min(1),
  /** 该品类的活动数量（各项之和 = 活动总数） */
  count: z.number().int().min(0),
});
export type AdminCategoryDistributionItem = z.infer<
  typeof AdminCategoryDistributionItemSchema
>;

/**
 * B 端运营看板的完整响应（设计稿 B02）。
 *
 * ⚠️ **既有 11 个标量一个没改**（只加不改）—— 旧消费方不受影响。
 *
 * ⚠️ **`trend` 恒为 30 项**（近 30 天，含当日，按日升序）：
 * 无数据的日期**由后端补 0**，前端只管渲染 —— 日期口径只在一处实现，
 * 两端各补一遍迟早不一致。
 */
export const AdminDashboardSchema = z.object({
  /** 当日有匹配行为的用户数 */
  dau: z.number().int().min(0),
  /** 昨日同期（环比用） */
  dauYesterday: z.number().int().min(0),
  /** 今日发布活动数 */
  publishedToday: z.number().int().min(0),
  /** 本周发布活动数 */
  publishedThisWeek: z.number().int().min(0),
  /** 成局率（%） */
  formedRate: z.number().min(0).max(100),
  /** 官方种子局数（本周） */
  officialSeedCount: z.number().int().min(0),
  /** AI 匹配成功率（%） */
  aiMatchSuccessRate: z.number().min(0).max(100),
  /** AI 降级率（%） */
  aiDegradeRate: z.number().min(0).max(100),
  /** 平均延迟（毫秒） */
  avgLatencyMs: z.number().int().min(0),
  /** 待处理举报数 */
  pendingReports: z.number().int().min(0),
  /** 今日信用纠偏单数 */
  creditAdjustments: z.number().int().min(0),
  /** 近 30 天按日趋势 —— **恒 30 项**，无数据的日期为 0 */
  trend: z.array(AdminTrendPointSchema).length(30),
  /** 活动按品类的数量分布 —— 各品类数量之和 = 活动总数 */
  categoryDistribution: z.array(AdminCategoryDistributionItemSchema),
});
export type AdminDashboard = z.infer<typeof AdminDashboardSchema>;

/**
 * B 端用户页顶部的统计（设计稿 B05 的前两张卡）。
 *
 * ⚠️ **`averageCreditScore` 允许 `null`，且 `null` ≠ 0** ——
 * `null` 表示「库里还没有用户，算不出平均分」；`0` 表示「平均分真的是 0」。
 * 把它定成数字（0 兜底）的话，前端就会把空态画成「平均 0 分」—— 编数字。
 */
export const AdminUserStatsSchema = z.object({
  /** 注册用户总数 */
  totalUsers: z.number().int().min(0),
  /** 平均信用分；空库为 null（**不是 0**） */
  averageCreditScore: z.number().nullable(),
});
export type AdminUserStats = z.infer<typeof AdminUserStatsSchema>;

/**
 * B 端用户列表的**一行**（分页契约）。
 *
 * ⚠️ **`phone` 一定是掩码**（`138****8000`）；没有手机号（微信登录）是 `-`。
 * 两种形态各有一种、**不混用**（混用会让运营以为有的号被打了码、有的没打）。
 */
export const AdminUserSchema = z.object({
  id: z.string(),
  nickname: z.string(),
  /** 掩码后的手机号；无手机号时是 `-` */
  phone: z.string(),
  /** **有效**信用分（人工纠偏有效期内是调整值） */
  creditScore: z.number().int(),
  /** `ACTIVE` / `BANNED` */
  status: z.string(),
  createdAt: z.string(),
});
export type AdminUser = z.infer<typeof AdminUserSchema>;

/**
 * B 端用户列表的**分页响应**。
 *
 * ⚠️ **不是裸数组** —— 裸数组没法分页（前端只能自己切，那不是分页）。
 * 形状与 `AdminActivityPageSchema`（0010a）同款：`{ list, total }`。
 */
export const AdminUserPageSchema = z.object({
  /** 当前页的用户 */
  list: z.array(AdminUserSchema),
  /** **过滤后**的总条数（不是全表条数） */
  total: z.number().int().min(0),
});
export type AdminUserPage = z.infer<typeof AdminUserPageSchema>;
