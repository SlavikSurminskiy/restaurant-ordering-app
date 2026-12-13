import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Observable, of, Subject } from 'rxjs';
import type { Mock, Mocked } from 'vitest';
import { vi } from 'vitest';

import {
  Order,
  ServerEvent,
  OrderStatus,
  MenuEventType,
  OrderEventType,
} from '@restaurant/shared-api-types';
import { KitchenDataAccessService } from '@restaurant/frontend/data-access/kitchen';
import { SseDataAccessService } from '@restaurant/frontend/data-access/sse';
import {
  LiveResourceOptions,
  LiveResourceFactoryService,
} from '@restaurant/frontend/domain/sse';

import {
  KitchenBoardEvent,
  KitchenBoardEventKind,
  KitchenOrderDomainModel,
} from './kitchen-domain.models';
import { KitchenDomainService } from './kitchen-domain.service';

describe(KitchenDomainService.name, () => {
  describe('streamBoard', () => {
    it('should load the snapshot from the kitchen', async () => {
      const spies = Arrange.createSpies();
      const service = Arrange.setup(spies);

      service.streamBoard().subscribe();
      const { loadSnapshot } = Arrange.lastOptions(spies);

      await expect(firstValueFrom(loadSnapshot())).resolves.toEqual([
        Arrange.createKitchenOrder(),
      ]);
    });

    it('should put an open order from an order event on the board', () => {
      const spies = Arrange.createSpies();
      const service = Arrange.setup(spies);
      const received = Arrange.receiveEvents(service, spies);

      spies.serverEvents$.next({
        type: OrderEventType.Updated,
        order: Arrange.createOrder({ status: OrderStatus.Preparing }),
      });

      expect(received).toEqual([
        {
          kind: KitchenBoardEventKind.Upsert,
          order: Arrange.createKitchenOrder({ status: OrderStatus.Preparing }),
        },
      ]);
    });

    it.each([[OrderStatus.Completed], [OrderStatus.Cancelled]])(
      'should take a %s order off the board',
      (status) => {
        const spies = Arrange.createSpies();
        const service = Arrange.setup(spies);
        const received = Arrange.receiveEvents(service, spies);

        spies.serverEvents$.next({
          type: OrderEventType.Updated,
          order: Arrange.createOrder({ status }),
        });

        expect(received).toEqual([
          {
            kind: KitchenBoardEventKind.Remove,
            id: 'o-1',
            updatedAt: '2026-12-14T10:01:00.000Z',
          },
        ]);
      },
    );

    it('should skip events that are not about orders', () => {
      const spies = Arrange.createSpies();
      const service = Arrange.setup(spies);
      const received = Arrange.receiveEvents(service, spies);

      spies.serverEvents$.next({
        type: MenuEventType.DishDeleted,
        dishId: 'd-caesar',
      });

      expect(received).toEqual([]);
    });

    it('should reload the snapshot on request', () => {
      const spies = Arrange.createSpies();
      const service = Arrange.setup(spies);
      const reloads = vi.fn();
      service.streamBoard().subscribe();
      Arrange.lastOptions(spies).reload$?.subscribe(reloads);

      service.reloadBoard();

      expect(reloads).toHaveBeenCalledOnce();
    });
  });

  it('should ask the kitchen to move an order on from its status', async () => {
    const spies = Arrange.createSpies();
    const service = Arrange.setup(spies);

    await firstValueFrom(
      service.advanceOrder(
        Arrange.createKitchenOrder({ status: OrderStatus.Ready }),
      ),
      { defaultValue: undefined },
    );

    expect(
      spies.kitchenDataAccessServiceMock.advanceOrder,
    ).toHaveBeenCalledWith('o-1', { from: OrderStatus.Ready });
  });
});

type BoardOptions = LiveResourceOptions<
  KitchenOrderDomainModel[],
  KitchenBoardEvent
>;

interface Spies {
  kitchenDataAccessServiceMock: { getOrders: Mock; advanceOrder: Mock };
  serverEvents$: Subject<ServerEvent>;
  sseDataAccessServiceMock: { serverEvents: Mock };
  liveResourceFactoryServiceMock: {
    create: Mock<(options: BoardOptions) => Observable<unknown>>;
  };
}

const Arrange = {
  setup(spies: Spies) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: KitchenDataAccessService,
          useValue: spies.kitchenDataAccessServiceMock,
        },
        {
          provide: SseDataAccessService,
          useValue: spies.sseDataAccessServiceMock,
        },
        {
          provide: LiveResourceFactoryService,
          useValue: spies.liveResourceFactoryServiceMock,
        },
      ],
    });

    return TestBed.inject(KitchenDomainService);
  },

  createSpies(): Spies {
    const serverEvents$ = new Subject<ServerEvent>();

    return {
      kitchenDataAccessServiceMock: {
        getOrders: vi.fn().mockReturnValue(of([Arrange.createKitchenOrder()])),
        advanceOrder: vi.fn().mockReturnValue(of(undefined)),
      } satisfies Mocked<
        Pick<KitchenDataAccessService, 'getOrders' | 'advanceOrder'>
      >,
      serverEvents$,
      sseDataAccessServiceMock: {
        serverEvents: vi.fn(() => serverEvents$.asObservable()),
      },
      liveResourceFactoryServiceMock: {
        create: vi.fn(() => new Subject<never>()),
      },
    };
  },

  /** The options the board stream was created with. */
  lastOptions(spies: Spies): BoardOptions {
    const options = spies.liveResourceFactoryServiceMock.create.mock.lastCall;

    if (!options) {
      throw new Error('The board stream was not created');
    }

    return options[0];
  },

  receiveEvents(service: KitchenDomainService, spies: Spies): unknown[] {
    const received: unknown[] = [];
    service.streamBoard().subscribe();
    Arrange.lastOptions(spies).events$.subscribe((event) =>
      received.push(event),
    );

    return received;
  },

  createOrder(order: Partial<Order> = {}): Order {
    return {
      id: 'o-1',
      userId: 'u-customer',
      userName: 'Customer',
      status: OrderStatus.New,
      items: [
        {
          id: 'i-1',
          dishId: 'd-caesar',
          name: 'Chicken Caesar',
          unitPrice: 1250,
          quantity: 2,
        },
      ],
      subtotal: 2500,
      discount: 500,
      total: 2000,
      createdAt: '2026-12-14T10:00:00.000Z',
      updatedAt: '2026-12-14T10:01:00.000Z',
      ...order,
    };
  },

  createKitchenOrder(
    order: Partial<KitchenOrderDomainModel> = {},
  ): KitchenOrderDomainModel {
    return {
      id: 'o-1',
      status: OrderStatus.New,
      userName: 'Customer',
      items: [{ name: 'Chicken Caesar', quantity: 2 }],
      createdAt: '2026-12-14T10:00:00.000Z',
      updatedAt: '2026-12-14T10:01:00.000Z',
      ...order,
    };
  },
};
