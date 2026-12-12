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
