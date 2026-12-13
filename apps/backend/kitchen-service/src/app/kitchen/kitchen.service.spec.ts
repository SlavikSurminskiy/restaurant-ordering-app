import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { vi } from 'vitest';

import { PrismaService } from '@restaurant/database';
import {
  KafkaTopic,
  KitchenEventType,
  OrderStatus,
} from '@restaurant/shared-api-types';

import { KITCHEN_ORDER_SELECT, KitchenOrderRecord } from './kitchen.constants';
import { KitchenService } from './kitchen.service';

describe(KitchenService.name, () => {
  describe('list', () => {
    it('should list the open orders oldest first as KitchenOrder', async () => {
      const spies = Arrange.createSpies();
      spies.prismaMock.kitchenOrder.findMany.mockResolvedValue([
        Arrange.createRecord(),
      ]);
      const service = await Arrange.setup(spies);

      await expect(service.list()).resolves.toEqual([
        {
          id: Arrange.orderId,
          status: OrderStatus.New,
          userName: 'Customer',
          items: [{ name: 'Caesar', quantity: 2 }],
          createdAt: '2026-12-09T10:00:00.000Z',
          updatedAt: '2026-12-09T10:01:00.000Z',
        },
      ]);
      expect(spies.prismaMock.kitchenOrder.findMany).toHaveBeenCalledWith({
        select: KITCHEN_ORDER_SELECT,
        orderBy: { createdAt: 'asc' },
      });
    });
  });

  describe('advance', () => {
    it('should write the next step into the outbox, keyed by the order id', async () => {
      const spies = Arrange.createSpies();
      spies.prismaMock.kitchenOrder.findUnique.mockResolvedValue({
        status: OrderStatus.Preparing,
      });
      const service = await Arrange.setup(spies);

      await service.advance(Arrange.orderId, OrderStatus.Preparing);

      expect(spies.prismaMock.kitchenOrder.findUnique).toHaveBeenCalledWith({
        where: { id: Arrange.orderId },
        select: { status: true },
      });
      expect(spies.outboxEventMock.create).toHaveBeenCalledWith({
        data: {
          topic: KafkaTopic.KitchenEvents,
          key: Arrange.orderId,
          type: KitchenEventType.OrderAdvanced,
          payload: {
            type: KitchenEventType.OrderAdvanced,
            orderId: Arrange.orderId,
            from: OrderStatus.Preparing,
            to: OrderStatus.Ready,
          },
        },
      });
    });

    it('should answer 404 for an order that is not on the board and write no event', async () => {
      const spies = Arrange.createSpies();
      spies.prismaMock.kitchenOrder.findUnique.mockResolvedValue(null);
      const service = await Arrange.setup(spies);

      await expect(
        service.advance(Arrange.orderId, OrderStatus.New),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(spies.outboxEventMock.create).not.toHaveBeenCalled();
    });

    it('should answer 409 for an order that is no longer in `from` and write no event', async () => {
      const spies = Arrange.createSpies();
      spies.prismaMock.kitchenOrder.findUnique.mockResolvedValue({
        status: OrderStatus.Preparing,
      });
      const service = await Arrange.setup(spies);

      await expect(
        service.advance(Arrange.orderId, OrderStatus.New),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(spies.outboxEventMock.create).not.toHaveBeenCalled();
    });
  });
});

interface Spies {
  prismaMock: {
    $transaction: Mock;
    kitchenOrder: { findMany: Mock; findUnique: Mock };
  };
  outboxEventMock: { create: Mock };
}

const Arrange = {
  orderId: '7d1c1f0e-3c1a-4b8e-9a57-5f3a3c1f2b10',

  async setup(spies: Spies) {
    const moduleRef = await Test.createTestingModule({
      providers: [
        KitchenService,
        { provide: PrismaService, useValue: spies.prismaMock },
      ],
    }).compile();

    return moduleRef.get(KitchenService);
  },

  createSpies(): Spies {
    const prismaMock: Spies['prismaMock'] = {
      $transaction: vi.fn(),
      kitchenOrder: { findMany: vi.fn(), findUnique: vi.fn() },
    };

    const outboxEventMock = { create: vi.fn().mockResolvedValue({}) };

    const txMock = {
      kitchenOrder: prismaMock.kitchenOrder,
      kitchenOutboxEvent: outboxEventMock,
    };

    prismaMock.$transaction.mockImplementation(
      (callback: (tx: unknown) => unknown) => callback(txMock),
    );

    return { prismaMock, outboxEventMock };
  },

  createRecord(): KitchenOrderRecord {
    return {
      id: Arrange.orderId,
      status: OrderStatus.New,
      userName: 'Customer',
      items: [{ name: 'Caesar', quantity: 2 }],
      createdAt: new Date('2026-12-09T10:00:00.000Z'),
      orderUpdatedAt: new Date('2026-12-09T10:01:00.000Z'),
    };
  },
};
