import { TestBed } from '@angular/core/testing';

import { OrderStatus } from '@restaurant/shared-api-types';
import { KitchenOrderDomainModel } from '@restaurant/frontend/domain/kitchen';

import { KitchenService } from './kitchen.service';

describe(KitchenService.name, () => {
  it('should build the columns New, Preparing and Ready', () => {
    const service = Arrange.setup();

    const columns = service.buildColumns([]);

    expect(columns.map(({ status, title }) => ({ status, title }))).toEqual([
      { status: OrderStatus.New, title: 'New' },
      { status: OrderStatus.Preparing, title: 'Preparing' },
      { status: OrderStatus.Ready, title: 'Ready' },
    ]);
  });

  it('should keep a column without orders', () => {
    const service = Arrange.setup();

    const columns = service.buildColumns([]);

    expect(columns.map(({ orders }) => orders)).toEqual([[], [], []]);
  });

  it('should put an order into the column of its status', () => {
    const service = Arrange.setup();
    const created = Arrange.createOrder({ id: 'o-new' });
    const preparing = Arrange.createOrder({
      id: 'o-preparing',
      status: OrderStatus.Preparing,
    });
    const ready = Arrange.createOrder({
      id: 'o-ready',
      status: OrderStatus.Ready,
    });

    const columns = service.buildColumns([ready, created, preparing]);

    expect(columns.map(({ orders }) => orders)).toEqual([
      [created],
      [preparing],
      [ready],
    ]);
  });

  it('should show the oldest order of a column first', () => {
    const service = Arrange.setup();
    const older = Arrange.createOrder({
      id: 'o-1',
      createdAt: '2026-10-25T10:00:00.000Z',
    });
    const newer = Arrange.createOrder({
      id: 'o-2',
      createdAt: '2026-10-25T11:00:00.000Z',
    });

    const [newColumn] = service.buildColumns([newer, older]);

    expect(newColumn.orders).toEqual([older, newer]);
  });
});

const Arrange = {
  setup() {
    TestBed.configureTestingModule({ providers: [KitchenService] });

    return TestBed.inject(KitchenService);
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
