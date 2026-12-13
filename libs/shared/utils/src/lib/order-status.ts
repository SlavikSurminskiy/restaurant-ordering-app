import { OrderStatus } from '@restaurant/shared-api-types';

/** The way an order goes when nobody cancels it. */
export const ORDER_STATUS_SEQUENCE: readonly OrderStatus[] = [
  OrderStatus.New,
  OrderStatus.Preparing,
  OrderStatus.Ready,
  OrderStatus.Completed,
];

/** The step after `status`; `null` for a final status (Completed, Cancelled). */
export function nextOrderStatus(status: OrderStatus): OrderStatus | null {
  const index = ORDER_STATUS_SEQUENCE.indexOf(status);

  return index >= 0 ? (ORDER_STATUS_SEQUENCE[index + 1] ?? null) : null;
}
