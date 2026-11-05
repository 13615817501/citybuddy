import { z } from 'zod';

/** 帮手状态。用 as const 而不是 TS enum —— 便于 tree-shake 与跨端引用。 */
export const HelperStatus = ['available', 'busy', 'offline'] as const;
export type HelperStatus = (typeof HelperStatus)[number];

export const HelperSchema = z.object({
  id: z.string().uuid(),
  nickname: z.string().min(1).max(50),
  avatarUrl: z.string().url().nullable().default(null),
  status: z.enum(HelperStatus),
  skills: z.array(z.string()).default([]),
  rating: z.number().min(0).max(5).default(0),
  ratingCount: z.number().int().min(0).default(0),
  distanceM: z.number().int().min(0).nullable().default(null),
});
export type Helper = z.infer<typeof HelperSchema>;

/** 帮手搜索查询。 */
export const HelperSearchQuerySchema = z.object({
  skills: z.string().optional(),
  status: z.enum(HelperStatus).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  radiusM: z.number().int().min(100).max(50_000).default(5000),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});
export type HelperSearchQuery = z.infer<typeof HelperSearchQuerySchema>;

/** 帮手列表响应。 */
export const HelperListSchema = z.object({
  items: z.array(HelperSchema),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
});
export type HelperList = z.infer<typeof HelperListSchema>;
