import type { NamedEntityState } from '@ngrx/signals/entities';

import { KitchenOrderDomainModel } from '@restaurant/frontend/domain/kitchen';

import { LoadStatus } from '../../menu/menu-store/menu-store.enums';

export interface KitchenState {
  status: LoadStatus;
  error: string | null;
}

export type KitchenEntitiesState = NamedEntityState<
  KitchenOrderDomainModel,
  'kitchenOrder'
>;

export type KitchenStoreState = KitchenState & KitchenEntitiesState;
