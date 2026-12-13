import { inject } from '@angular/core';
import {
  withHooks,
  withState,
  withProps,
  patchState,
  signalStore,
  withMethods,
} from '@ngrx/signals';
import { withEntities } from '@ngrx/signals/entities';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tap } from 'rxjs';

import {
  KitchenDomainService,
  KitchenBoardStreamUpdate,
} from '@restaurant/frontend/domain/kitchen';

import { LoadStatus } from '../../menu/menu-store/menu-store.enums';

import { kitchenOrderConfig } from './kitchen-store.constants';
import { KitchenState } from './kitchen-store.models';
import { KitchenStoreService } from './kitchen-store.service';

const initialState: KitchenState = {
  status: LoadStatus.Loading,
  error: null,
};

export const KitchenStore = signalStore(
  withState(initialState),
  withEntities(kitchenOrderConfig),
  withProps(() => ({
    _kitchenStoreService: inject(KitchenStoreService),
    _kitchenDomainService: inject(KitchenDomainService),
  })),
  withMethods((store) => ({
    _processBoardStream: rxMethod<KitchenBoardStreamUpdate>(
      tap((update) =>
        patchState(
          store,
          store._kitchenStoreService.boardStreamUpdater(update),
        ),
      ),
    ),
    reloadBoard(): void {
      store._kitchenDomainService.reloadBoard();
    },
  })),
  withHooks({
    onInit(store) {
      store._processBoardStream(store._kitchenDomainService.streamBoard());
    },
  }),
);
