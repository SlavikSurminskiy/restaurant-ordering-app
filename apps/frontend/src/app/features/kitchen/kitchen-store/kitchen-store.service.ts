import { Service } from '@angular/core';
import type { PartialStateUpdater } from '@ngrx/signals';
import {
  setEntity,
  removeEntity,
  setAllEntities,
} from '@ngrx/signals/entities';

import {
  KitchenBoardEvent,
  KitchenBoardEventKind,
  KitchenOrderDomainModel,
  KitchenBoardStreamUpdate,
} from '@restaurant/frontend/domain/kitchen';
import { LiveResourceUpdateKind } from '@restaurant/frontend/domain/sse';
import { errorMessage } from '@restaurant/frontend/core/http';

import { LoadStatus } from '../../menu/menu-store/menu-store.enums';

import { kitchenOrderConfig } from './kitchen-store.constants';
import {
  KitchenEntitiesState,
  KitchenStoreState,
} from './kitchen-store.models';

@Service()
export class KitchenStoreService {
  boardStreamUpdater(
    update: KitchenBoardStreamUpdate,
  ): PartialStateUpdater<KitchenStoreState> {
    switch (update.kind) {
      case LiveResourceUpdateKind.Snapshot:
        return (state) => ({
          ...setAllEntities(update.snapshot, kitchenOrderConfig)(state),
          status: LoadStatus.Loaded,
          error: null,
        });
      case LiveResourceUpdateKind.SnapshotFailed:
        // Shown orders stay on the board while the reload is retried.
        return (state) =>
          state.status === LoadStatus.Loaded
            ? {}
            : { status: LoadStatus.Error, error: errorMessage(update.error) };
      case LiveResourceUpdateKind.Event:
        return this.boardEventUpdater(update.event);
    }
  }

  boardEventUpdater(
    event: KitchenBoardEvent,
  ): PartialStateUpdater<KitchenEntitiesState> {
    return (state) => {
      const id =
        event.kind === KitchenBoardEventKind.Upsert ? event.order.id : event.id;
      const updatedAt =
        event.kind === KitchenBoardEventKind.Upsert
          ? event.order.updatedAt
          : event.updatedAt;
      const current: KitchenOrderDomainModel | undefined =
        state.kitchenOrderEntityMap[id];

      if (current && updatedAt < current.updatedAt) {
        return {};
      }

      return event.kind === KitchenBoardEventKind.Upsert
        ? setEntity(event.order, kitchenOrderConfig)(state)
        : removeEntity(id, kitchenOrderConfig)(state);
    };
  }
}
