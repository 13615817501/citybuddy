import { z } from 'zod';

/** 服务需求状态。 */
export const RequestStatus = ['open', 'matched', 'closed', 'cancelled'] as const;
export type RequestStatus = (typeof RequestStatus)[number];

/** 服务类别。前端下拉与后端校验共用同一份。 */
export const SERVICE_CATEGORIES = [
  'moving',
  'cleaning',
  'errand',
  'pet_care',
  'assembly',
  'delivery',
] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

export const ServiceRequestSchema = z.object({
  id: z.string().uuid(),
  requesterId: z.string().uuid(),
  category: z.enum(SERVICE_CATEGORIES),
  title: z.string().min(1).max(120),
  description: z.string().max(4000),
  budgetCents: z.number().int().nullable().default(null),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  address: z.string().nullable().default(null),
  scheduledAt: z.string().nullable().default(null),
  status: z.enum(RequestStatus),
  aiSummary: z.string().nullable().default(null),
  createdAt: z.string(),
});
export type ServiceRequest = z.infer<typeof ServiceRequestSchema>;

export const CreateServiceRequestSchema = z.object({
  category: z.enum(SERVICE_CATEGORIES),
  title: z.string().min(1).max(120),
  description: z.string().max(4000).default(''),
  budgetCents: z.number().int().min(0).nullable().default(null),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  address: z.string().max(200).nullable().default(null),
  scheduledAt: z.string().nullable().default(null),
});
export type CreateServiceRequest = z.infer<typeof CreateServiceRequestSchema>;

/** 撮合结果（业务后端返回给前端）。 */
export const MatchReasonSchema = z.object({
  helperId: z.string().uuid(),
  score: z.number().int().min(0).max(100),
  reason: z.string().max(500),
});
export type MatchReason = z.infer<typeof MatchReasonSchema>;
