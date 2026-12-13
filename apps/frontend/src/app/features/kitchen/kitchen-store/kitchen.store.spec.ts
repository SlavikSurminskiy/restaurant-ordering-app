import { HttpStatusCode } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import type { Mocked } from 'vitest';
import { vi } from 'vitest';

import { OrderStatus } from '@restaurant/shared-api-types';
import {
  KitchenDomainService,
  KitchenOrderDomainModel,
  KitchenBoardStreamUpdate,
} from '@restaurant/frontend/domain/kitchen';
import { ApiError } from '@restaurant/frontend/core/http';
import { LiveResourceUpdateKind } from '@restaurant/frontend/domain/sse';

import { LoadStatus } from '../../menu/menu-store/menu-store.enums';

import { KitchenStoreService } from './kitchen-store.service';
import { KitchenStore } from './kitchen.store';

describe('KitchenStore', () => {
  it('should start streaming the board once it is created', () => {
    const spies = Arrange.createSpies();

    Arrange.setup(spies);

    expect(spies.kitchenDomainServiceMock.streamBoard).toHaveBeenCalledOnce();
  });

  it('should ask the domain for a fresh snapshot', () => {
    const spies = Arrange.createSpies();
    const store = Arrange.setup(spies);

    store.reloadBoard();

    expect(spies.kitchenDomainServiceMock.reloadBoard).toHaveBeenCalledOnce();
  });

  it('should be loading until the first snapshot', () => {
    const spies = Arrange.createSpies();
    const store = Arrange.setup(spies);

    expect(store.status()).toBe(LoadStatus.Loading);
    expect(store.kitchenOrderEntities()).toEqual([]);
  });

  it('should show the orders of a snapshot', () => {
    const order = Arrange.createOrder();
    const spies = Arrange.createSpies();
    const store = Arrange.setup(spies);

    spies.boardStream$.next({
      kind: LiveResourceUpdateKind.Snapshot,
      snapshot: [order],
    });

    expect(store.status()).toBe(LoadStatus.Loaded);
    expect(store.kitchenOrderEntities()).toEqual([order]);
  });

  it('should show a readable error while there are no orders', () => {
    const spies = Arrange.createSpies();
    const store = Arrange.setup(spies);

    spies.boardStream$.next({
      kind: LiveResourceUpdateKind.SnapshotFailed,
      error: new ApiError(
        HttpStatusCode.ServiceUnavailable,
        'The server is having trouble.',
      ),
    });

    expect(store.status()).toBe(LoadStatus.Error);
    expect(store.error()).toBe('The server is having trouble.');
  });
});

interface Spies {
  boardStream$: Subject<KitchenBoardStreamUpdate>;
  kitchenDomainServiceMock: Mocked<
    Pick<KitchenDomainService, 'streamBoard' | 'reloadBoard'>
  >;
}

const Arrange = {
  setup(spies: Spies) {
    TestBed.configureTestingModule({
      providers: [
        KitchenStore,
        KitchenStoreService,
        {
          provide: KitchenDomainService,
          useValue: spies.kitchenDomainServiceMock,
        },
      ],
    });

    return TestBed.inject(KitchenStore);
  },

  createSpies(): Spies {
    const boardStream$ = new Subject<KitchenBoardStreamUpdate>();

    return {
      boardStream$,
      kitchenDomainServiceMock: {
        streamBoard: vi.fn(() => boardStream$.asObservable()),
        reloadBoard: vi.fn(),
      } satisfies Mocked<
        Pick<KitchenDomainService, 'streamBoard' | 'reloadBoard'>
      >,
    };
  },

  createOrder(): KitchenOrderDomainModel {
    return {
      id: 'o-1',
      status: OrderStatus.New,
      userName: 'Customer',
      items: [{ name: 'Chicken Caesar', quantity: 2 }],
      createdAt: '2026-10-25T10:00:00.000Z',
      updatedAt: '2026-10-25T10:00:00.000Z',
    };
  },
};
