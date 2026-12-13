import { KitchenOrderStatus, OrderStatus } from '@restaurant/shared-api-types';

export const KITCHEN_COLUMNS: readonly {
  status: KitchenOrderStatus;
  title: string;
}[] = [
  { status: OrderStatus.New, title: 'New' },
  { status: OrderStatus.Preparing, title: 'Preparing' },
  { status: OrderStatus.Ready, title: 'Ready' },
];

export const KITCHEN_ACTIONS: Readonly<Record<KitchenOrderStatus, string>> = {
  [OrderStatus.New]: 'Start preparing',
  [OrderStatus.Preparing]: 'Mark as ready',
  [OrderStatus.Ready]: 'Complete',
};

/**
 * How long a card waits for its order to move after a 202. Then the button is
 * enabled again and the board reloads, in case the event got lost.
 */
export const PENDING_TIMEOUT_MS = 10_000;
