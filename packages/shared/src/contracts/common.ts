import { z } from 'zod';

/** 统一分页请求参数。 */
export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

/** 统一分页响应元信息。 */
export const PaginationMetaSchema = z.object({
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0).optional(),
});
export type PaginationMeta = z.infer<typeof PaginationMetaSchema>;

/** 统一错误响应体。 */
export const ErrorResponseSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

/** 业务错误码（跨端共享，前端按码决定文案）。 */
export const ErrorCode = {
  HELPER_NOT_FOUND: 'HELPER_NOT_FOUND',
  HELPER_UNAVAILABLE: 'HELPER_UNAVAILABLE',
  HELPER_CAPACITY_REACHED: 'HELPER_CAPACITY_REACHED',
  ORDER_NOT_FOUND: 'ORDER_NOT_FOUND',
  ORDER_INVALID_TRANSITION: 'ORDER_INVALID_TRANSITION',
  ORDER_ALREADY_ASSIGNED: 'ORDER_ALREADY_ASSIGNED',
  ROLE_REQUIRED: 'ROLE_REQUIRED',
  UNAUTHORIZED: 'UNAUTHORIZED',
  INVALID_SMS_CODE: 'INVALID_SMS_CODE',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
