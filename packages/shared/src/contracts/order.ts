import { z } from 'zod';

/** 订单状态机。 */
export const OrderStatus = [
  'pending',
  'matched',
  'accepted',
  'in_progress',
  'completed',
  'cancelled',
] as const;
export type OrderStatus = (typeof OrderStatus)[number];

/** 允许的状态迁移（与 openspec/specs/order-lifecycle/spec.md 一致）。 */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['matched', 'cancelled'],
  matched: ['accepted', 'cancelled'],
  accepted: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export const OrderSchema = z.object({
  id: z.string().uuid(),
  requestId: z.string().uuid(),
  requesterId: z.string().uuid(),
  helperId: z.string().uuid(),
  status: z.enum(OrderStatus),
  amountCents: z.number().int().nullable().default(null),
  cancelReason: z.string().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Order = z.infer<typeof OrderSchema>;

export const OrderEventSchema = z.object({
  id: z.string().uuid(),
  type: z.enum([
    'created',
    'matched',
    'accepted',
    'started',
    'completed',
    'cancelled',
  ]),
  from: z.enum(OrderStatus).nullable(),
  to: z.enum(OrderStatus),
  note: z.string().nullable().default(null),
  createdAt: z.string(),
});
export type OrderEvent = z.infer<typeof OrderEventSchema>;
