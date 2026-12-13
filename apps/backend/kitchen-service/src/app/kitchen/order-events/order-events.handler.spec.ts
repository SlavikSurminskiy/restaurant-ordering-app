import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { vi } from 'vitest';

import { PrismaService } from '@restaurant/database';
import {
  Order,
  OrderEvent,
  OrderEventType,
  OrderStatus,
} from '@restaurant/shared-api-types';

import { OrderEventsHandler } from './order-events.handler';

describe(OrderEventsHandler.name, () => {
  it('should update the copy of an open order unless the stored one is newer', async () => {
    const order = Arrange.createOrder(OrderStatus.Preparing);
    const spies = Arrange.createSpies();
    const handler = await Arrange.setup(spies);

    await handler.handle({ type: OrderEventType.Updated, order });

    expect(spies.kitchenOrderMock.updateMany).toHaveBeenCalledWith({
      where: { id: order.id, orderUpdatedAt: { lte: order.updatedAt } },
      data: {
        status: OrderStatus.Preparing,
        userName: 'Customer',
        items: [{ name: 'Caesar', quantity: 2 }],
        createdAt: order.createdAt,
        orderUpdatedAt: order.updatedAt,
      },
    });
    expect(spies.kitchenOrderMock.createMany).not.toHaveBeenCalled();
  });

  it('should create the copy of a new order that is not stored yet', async () => {
    const order = Arrange.createOrder(OrderStatus.New);
    const spies = Arrange.createSpies();
    spies.kitchenOrderMock.updateMany.mockResolvedValue({ count: 0 });
    const handler = await Arrange.setup(spies);

    await handler.handle({ type: OrderEventType.Created, order });

    expect(spies.kitchenOrderMock.createMany).toHaveBeenCalledWith({
      data: [
        {
          id: order.id,
          status: OrderStatus.New,
          userName: 'Customer',
          items: [{ name: 'Caesar', quantity: 2 }],
          createdAt: order.createdAt,
          orderUpdatedAt: order.updatedAt,
        },
      ],
      // A stored copy is newer than the event (the update did not match it): keep it.
      skipDuplicates: true,
    });
  });

  it.each([OrderStatus.Completed, OrderStatus.Cancelled])(
    'should delete the copy of a %s order unless the stored one is newer',
    async (status) => {
      const order = Arrange.createOrder(status);
      const spies = Arrange.createSpies();
      const handler = await Arrange.setup(spies);

      await handler.handle({ type: OrderEventType.Updated, order });

      expect(spies.kitchenOrderMock.deleteMany).toHaveBeenCalledWith({
        where: { id: order.id, orderUpdatedAt: { lte: order.updatedAt } },
      });
      expect(spies.kitchenOrderMock.updateMany).not.toHaveBeenCalled();
      expect(spies.kitchenOrderMock.createMany).not.toHaveBeenCalled();
    },
  );

  it('should ignore other events', async () => {
    const spies = Arrange.createSpies();
    const handler = await Arrange.setup(spies);

    await handler.handle({
      type: 'order.archived',
      order: Arrange.createOrder(OrderStatus.New),
    } as unknown as OrderEvent);

    expect(spies.kitchenOrderMock.updateMany).not.toHaveBeenCalled();
    expect(spies.kitchenOrderMock.createMany).not.toHaveBeenCalled();
    expect(spies.kitchenOrderMock.deleteMany).not.toHaveBeenCalled();
  });
});

interface Spies {
  kitchenOrderMock: { updateMany: Mock; createMany: Mock; deleteMany: Mock };
}

const Arrange = {
  async setup(spies: Spies) {
    const moduleRef = await Test.createTestingModule({
      providers: [
        OrderEventsHandler,
        {
          provide: PrismaService,
          useValue: { kitchenOrder: spies.kitchenOrderMock },
        },
      ],
    }).compile();

    return moduleRef.get(OrderEventsHandler);
  },

  createSpies(): Spies {
    return {
      kitchenOrderMock: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
  },

  createOrder(status: OrderStatus): Order {
    return {
      id: '7d1c1f0e-3c1a-4b8e-9a57-5f3a3c1f2b10',
      userId: 'u-customer',
      userName: 'Customer',
      status,
      items: [
        {
          id: 'i-1',
          dishId: 'd-caesar',
          name: 'Caesar',
          unitPrice: 1250,
          quantity: 2,
        },
      ],
      subtotal: 2500,
      discount: 0,
      total: 2500,
      createdAt: '2026-12-09T10:00:00.000Z',
      updatedAt: '2026-12-09T10:05:00.000Z',
    };
  },
};
