import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { vi } from 'vitest';

import {
  KitchenEvent,
  KitchenEventType,
  OrderStatus,
} from '@restaurant/shared-api-types';

import { OrdersService } from '../orders/orders.service';

import { KitchenEventsHandler } from './kitchen-events.handler';

describe(KitchenEventsHandler.name, () => {
  it('should apply the step of an advanced event', async () => {
    const spies = Arrange.createSpies();
    const handler = await Arrange.setup(spies);

    await handler.handle(Arrange.createEvent());

    expect(spies.ordersServiceMock.applyKitchenStep).toHaveBeenCalledWith(
      'o-1',
      { from: OrderStatus.New, to: OrderStatus.Preparing },
    );
  });

  it('should not fail when the step was not applied', async () => {
    const spies = Arrange.createSpies();
    spies.ordersServiceMock.applyKitchenStep.mockResolvedValue(null);
    const handler = await Arrange.setup(spies);

    await expect(
      handler.handle(Arrange.createEvent()),
    ).resolves.toBeUndefined();
  });

  it('should ignore an unknown event type', async () => {
    const spies = Arrange.createSpies();
    const handler = await Arrange.setup(spies);

    await handler.handle({ type: 'kitchen.unknown' } as never);

    expect(spies.ordersServiceMock.applyKitchenStep).not.toHaveBeenCalled();
  });

  it('should rethrow an unexpected error so the message is retried', async () => {
    const spies = Arrange.createSpies();
    spies.ordersServiceMock.applyKitchenStep.mockRejectedValue(
      new Error('Connection lost'),
    );
    const handler = await Arrange.setup(spies);

    await expect(handler.handle(Arrange.createEvent())).rejects.toThrow(
      'Connection lost',
    );
  });
});

interface Spies {
  ordersServiceMock: { applyKitchenStep: Mock };
}

const Arrange = {
  async setup(spies: Spies) {
    const moduleRef = await Test.createTestingModule({
      providers: [
        KitchenEventsHandler,
        { provide: OrdersService, useValue: spies.ordersServiceMock },
      ],
    }).compile();

    return moduleRef.get(KitchenEventsHandler);
  },

  createSpies(): Spies {
    return {
      ordersServiceMock: { applyKitchenStep: vi.fn().mockResolvedValue({}) },
    };
  },

  createEvent(): KitchenEvent {
    return {
      type: KitchenEventType.OrderAdvanced,
      orderId: 'o-1',
      from: OrderStatus.New,
      to: OrderStatus.Preparing,
    };
  },
};
