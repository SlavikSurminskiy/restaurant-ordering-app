import { Service } from '@angular/core';

import { KitchenOrderDomainModel } from '@restaurant/frontend/domain/kitchen';

import { KITCHEN_COLUMNS } from './kitchen.constants';
import { KitchenColumnModel } from './kitchen.models';

@Service()
export class KitchenService {
  buildColumns(
    orders: readonly KitchenOrderDomainModel[],
  ): KitchenColumnModel[] {
    const oldestFirst = [...orders].sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt),
    );

    return KITCHEN_COLUMNS.map(({ status, title }) => ({
      status,
      title,
      orders: oldestFirst.filter((order) => order.status === status),
    }));
  }
}
