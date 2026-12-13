import { KitchenOrder, KitchenOrderItem } from '@restaurant/shared-api-types';

import { KitchenOrderRecord } from './kitchen.constants';

export function toKitchenOrder(record: KitchenOrderRecord): KitchenOrder {
  return {
    id: record.id,
    status: record.status,
    userName: record.userName,
    // A Json column: the handler writes it only as `{ name, quantity }[]`.
    items: record.items as unknown as KitchenOrderItem[],
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.orderUpdatedAt.toISOString(),
  };
}
