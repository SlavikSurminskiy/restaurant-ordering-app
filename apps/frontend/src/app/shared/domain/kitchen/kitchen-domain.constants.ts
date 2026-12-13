import {
  OrderStatus,
  OrderEventType,
  KitchenOrderStatus,
} from '@restaurant/shared-api-types';

export const ORDER_EVENT_TYPES: readonly string[] =
  Object.values(OrderEventType);

/** The statuses an order has while it is on the kitchen board. */
export const KITCHEN_ORDER_STATUSES: readonly KitchenOrderStatus[] = [
  OrderStatus.New,
  OrderStatus.Preparing,
  OrderStatus.Ready,
];
