import { type } from '@ngrx/signals';
import { entityConfig } from '@ngrx/signals/entities';

import { KitchenOrderDomainModel } from '@restaurant/frontend/domain/kitchen';

export const kitchenOrderConfig = entityConfig({
  entity: type<KitchenOrderDomainModel>(),
  collection: 'kitchenOrder',
});
