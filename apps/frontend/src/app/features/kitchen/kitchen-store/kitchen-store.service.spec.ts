import { TestBed } from '@angular/core/testing';
import type { PartialStateUpdater } from '@ngrx/signals';

import { OrderStatus } from '@restaurant/shared-api-types';
import {
  KitchenBoardEventKind,
  KitchenOrderDomainModel,
} from '@restaurant/frontend/domain/kitchen';
import { LiveResourceUpdateKind } from '@restaurant/frontend/domain/sse';

import { LoadStatus } from '../../menu/menu-store/menu-store.enums';

import { KitchenStoreState } from './kitchen-store.models';
import { KitchenStoreService } from './kitchen-store.service';

describe(KitchenStoreService.name, () => {
  describe('boardStreamUpdater', () => {
    it('should show the orders of a snapshot', () => {
      const service = Arrange.setup();
      const order = Arrange.createOrder();

      const state = Arrange.apply(
        service.boardStreamUpdater({
          kind: LiveResourceUpdateKind.Snapshot,
          snapshot: [order],
        }),
        Arrange.createState([], LoadStatus.Loading),
      );

      expect(state).toEqual(Arrange.createState([order], LoadStatus.Loaded));
    });

    it('should show a readable error while there are no orders', () => {
      const service = Arrange.setup();

      const state = Arrange.apply(
        service.boardStreamUpdater({
          kind: LiveResourceUpdateKind.SnapshotFailed,
          error: new Error('Failed'),
        }),
        Arrange.createState([], LoadStatus.Loading),
      );

      expect(state.status).toBe(LoadStatus.Error);
      expect(state.error).toBe('Something went wrong. Please try again.');
    });

    it('should keep shown orders when a reload fails', () => {
      const service = Arrange.setup();
      const shown = Arrange.createState(
        [Arrange.createOrder()],
        LoadStatus.Loaded,
      );

      const state = Arrange.apply(
        service.boardStreamUpdater({
          kind: LiveResourceUpdateKind.SnapshotFailed,
          error: new Error('Failed'),
        }),
        shown,
      );

      expect(state).toEqual(shown);
    });

    it('should apply the event of a board change', () => {
      const service = Arrange.setup();
      const preparing = Arrange.createOrder({
        status: OrderStatus.Preparing,
        updatedAt: '2026-10-25T10:00:20.000Z',
      });

      const state = Arrange.apply(
        service.boardStreamUpdater({
          kind: LiveResourceUpdateKind.Event,
          event: { kind: KitchenBoardEventKind.Upsert, order: preparing },
        }),
        Arrange.createState([Arrange.createOrder()], LoadStatus.Loaded),
      );

      expect(state.kitchenOrderEntityMap['o-1']).toEqual(preparing);
    });
  });

  describe('boardEventUpdater', () => {
    it('should add an order it does not have yet', () => {
      const service = Arrange.setup();
      const order = Arrange.createOrder();

      const state = Arrange.apply(
        service.boardEventUpdater({
          kind: KitchenBoardEventKind.Upsert,
          order,
        }),
        Arrange.createState([], LoadStatus.Loaded),
      );

      expect(state.kitchenOrderIds).toEqual(['o-1']);
    });

    it('should move an order to its later status', () => {
      const service = Arrange.setup();
      const preparing = Arrange.createOrder({
        status: OrderStatus.Preparing,
        updatedAt: '2026-10-25T10:00:20.000Z',
      });

      const state = Arrange.apply(
        service.boardEventUpdater({
          kind: KitchenBoardEventKind.Upsert,
          order: preparing,
        }),
        Arrange.createState([Arrange.createOrder()], LoadStatus.Loaded),
      );

      expect(state.kitchenOrderEntityMap['o-1']).toEqual(preparing);
    });

    it('should ignore an older state of an order', () => {
      const service = Arrange.setup();
      const later = Arrange.createOrder({
        status: OrderStatus.Preparing,
        updatedAt: '2026-10-25T10:00:20.000Z',
      });

      const state = Arrange.apply(
        service.boardEventUpdater({
          kind: KitchenBoardEventKind.Upsert,
          order: Arrange.createOrder(),
        }),
        Arrange.createState([later], LoadStatus.Loaded),
      );

      expect(state.kitchenOrderEntityMap['o-1']).toEqual(later);
    });

    it('should take an order off the board', () => {
      const service = Arrange.setup();

      const state = Arrange.apply(
        service.boardEventUpdater({
          kind: KitchenBoardEventKind.Remove,
          id: 'o-1',
          updatedAt: '2026-10-25T10:00:20.000Z',
        }),
        Arrange.createState([Arrange.createOrder()], LoadStatus.Loaded),
      );

      expect(state.kitchenOrderIds).toEqual([]);
      expect(state.kitchenOrderEntityMap).toEqual({});
    });

    it('should keep an order when the removal is older than its state', () => {
      const service = Arrange.setup();
      const later = Arrange.createOrder({
        updatedAt: '2026-10-25T10:00:20.000Z',
      });

      const state = Arrange.apply(
        service.boardEventUpdater({
          kind: KitchenBoardEventKind.Remove,
          id: 'o-1',
          updatedAt: '2026-10-25T10:00:10.000Z',
        }),
        Arrange.createState([later], LoadStatus.Loaded),
      );

      expect(state.kitchenOrderEntityMap['o-1']).toEqual(later);
    });

    it('should not fail to remove an order it does not have', () => {
      const service = Arrange.setup();
      const shown = Arrange.createState(
        [Arrange.createOrder()],
        LoadStatus.Loaded,
      );

      const state = Arrange.apply(
        service.boardEventUpdater({
          kind: KitchenBoardEventKind.Remove,
          id: 'o-unknown',
          updatedAt: '2026-10-25T10:00:20.000Z',
        }),
        shown,
      );

      expect(state).toEqual(shown);
    });
  });
});

const Arrange = {
  setup() {
    TestBed.configureTestingModule({ providers: [KitchenStoreService] });

    return TestBed.inject(KitchenStoreService);
  },

  apply(
    updater: PartialStateUpdater<KitchenStoreState>,
    state: KitchenStoreState,
  ): KitchenStoreState {
    return { ...state, ...updater(state) };
  },

  createState(
    orders: KitchenOrderDomainModel[],
    status: LoadStatus,
  ): KitchenStoreState {
    return {
      status,
      error: null,
      kitchenOrderIds: orders.map(({ id }) => id),
      kitchenOrderEntityMap: Object.fromEntries(
        orders.map((order) => [order.id, order]),
      ),
    };
  },

  createOrder(
    order: Partial<KitchenOrderDomainModel> = {},
  ): KitchenOrderDomainModel {
    return {
      id: 'o-1',
      status: OrderStatus.New,
      userName: 'Customer',
      items: [{ name: 'Chicken Caesar', quantity: 2 }],
      createdAt: '2026-10-25T10:00:00.000Z',
      updatedAt: '2026-10-25T10:00:00.000Z',
      ...order,
    };
  },
};
