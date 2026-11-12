import { z } from "zod";

/** 活动（局）类别。 */
export const ActivityCategory = [
  "sports",
  "food",
  "outdoor",
  "culture",
  "boardgame",
  "study",
  "other",
] as const;
export type ActivityCategory = (typeof ActivityCategory)[number];

/** 活动状态。 */
export const ActivityStatus = [
  "draft",
  "open",
  "full",
  "ongoing",
  "completed",
  "cancelled",
  "offline",
] as const;
export type ActivityStatus = (typeof ActivityStatus)[number];

/** 费用模式。 */
export const FeeMode = ["free", "aa", "fixed"] as const;
export type FeeMode = (typeof FeeMode)[number];

/** 活动（局）。 */
export const ActivitySchema = z.object({
  id: z.string().uuid(),
  hostId: z.string().uuid(),
  hostNickname: z.string().min(1).max(50),
  hostCreditScore: z.number().min(0).max(100),
  /** 官方种子活动：冷启动期由 B 端发布 */
  isOfficial: z.boolean().default(false),
  title: z.string().min(1).max(60),
  coverUrl: z.string().url().nullable().default(null),
  description: z.string().max(2000).default(""),
  category: z.enum(ActivityCategory),
  tags: z.array(z.string()).default([]),
  city: z.string().max(50),
  district: z.string().max(50).nullable().default(null),
  /**
   * 行政区划代码（GB/T 2260）—— 结构过滤与排序用。
   * 中文名保留给展示与 AI 理由文案，编码用于「同城/同区」的可靠比对。
   */
  cityCode: z.string().max(12).nullable().default(null),
  districtCode: z.string().max(12).nullable().default(null),
  address: z.string().max(200).nullable().default(null),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  /** 开始时间 ISO8601 */
  scheduledAt: z.string(),
  durationMinutes: z.number().int().min(15).max(1440).default(120),
  capacity: z.number().int().min(2).max(500),
  enrolledCount: z.number().int().min(0).default(0),
  feeMode: z.enum(FeeMode).default("free"),
  feeCents: z.number().int().min(0).nullable().default(null),
  status: z.enum(ActivityStatus).default("open"),
  /** AI 生成的摘要文案 */
  aiSummary: z.string().max(500).nullable().default(null),
  createdAt: z.string(),
});
export type Activity = z.infer<typeof ActivitySchema>;

/** 广场列表查询。 */
export const ActivityQuerySchema = z.object({
  category: z.enum(ActivityCategory).optional(),
  city: z.string().max(50).optional(),
  /** 开始日期（YYYY-MM-DD） */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  keyword: z.string().max(50).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  radiusM: z.number().int().min(100).max(50_000).default(10_000),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});
export type ActivityQuery = z.infer<typeof ActivityQuerySchema>;

export const ActivityListSchema = z.object({
  items: z.array(ActivitySchema),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0).optional(),
});
export type ActivityList = z.infer<typeof ActivityListSchema>;

/** 发局请求。 */
export const CreateActivitySchema = z.object({
  title: z.string().min(1).max(60),
  coverUrl: z.string().url().nullable().default(null),
  description: z.string().max(2000).default(""),
  category: z.enum(ActivityCategory),
  tags: z.array(z.string().max(20)).max(10).default([]),
  city: z.string().min(1).max(50),
  district: z.string().max(50).nullable().default(null),
  address: z.string().max(200).nullable().default(null),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  scheduledAt: z.string(),
  durationMinutes: z.number().int().min(15).max(1440).default(120),
  capacity: z.number().int().min(2).max(500),
  feeMode: z.enum(FeeMode).default("free"),
  feeCents: z.number().int().min(0).nullable().default(null),
});
export type CreateActivity = z.infer<typeof CreateActivitySchema>;
