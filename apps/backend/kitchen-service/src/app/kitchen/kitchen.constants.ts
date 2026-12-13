import { Prisma } from '@restaurant/database';
import { KitchenOrderStatus, OrderStatus } from '@restaurant/shared-api-types';

export const KITCHEN_ORDER_STATUSES: readonly KitchenOrderStatus[] = [
  OrderStatus.New,
  OrderStatus.Preparing,
  OrderStatus.Ready,
];

export const KITCHEN_ORDER_SELECT = {
  id: true,
  status: true,
  userName: true,
  items: true,
  createdAt: true,
  orderUpdatedAt: true,
} satisfies Prisma.KitchenOrderSelect;

export type KitchenOrderRecord = Prisma.KitchenOrderGetPayload<{
  select: typeof KITCHEN_ORDER_SELECT;
}>;
