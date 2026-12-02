import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { vi } from 'vitest';

import { PrismaService } from '@restaurant/database';

import { OutboxRelay } from './outbox-relay';
import { OUTBOX_OPTIONS, OUTBOX_PRODUCER } from './outbox.constants';
import type { OutboxRow } from './outbox.types';

describe(OutboxRelay.name, () => {
  describe('relayBatch', () => {
    it('should send the unsent events in id order with key, value and headers', async () => {
      const rows = [Arrange.createRow(1n), Arrange.createRow(2n)];
      const spies = Arrange.createSpies({ rows });
      const relay = await Arrange.setup(spies);

      await expect(relay.relayBatch()).resolves.toBe(2);

      expect(spies.producerMock.send).toHaveBeenCalledWith({
        messages: rows.map((row) => ({
          topic: 'menu.events',
          key: row.key,
          value: JSON.stringify(row.payload),
          headers: {
            eventId: row.id.toString(),
            type: row.type,
            occurredAt: row.createdAt.toISOString(),
          },
        })),
      });
    });

    it('should mark the events sent only after Kafka confirmed them', async () => {
      const spies = Arrange.createSpies({ rows: [Arrange.createRow(7n)] });
      const relay = await Arrange.setup(spies);

      await relay.relayBatch();

      const [send] = spies.producerMock.send.mock.invocationCallOrder;
      const [update] = spies.tableMock.updateMany.mock.invocationCallOrder;
      expect(update).toBeGreaterThan(send);
      expect(spies.tableMock.updateMany).toHaveBeenCalledWith({
        where: { id: { in: [7n] } },
        data: { sentAt: expect.any(Date) },
      });
    });

    it('should leave the events unsent when Kafka does not confirm them', async () => {
      const error = new Error('Kafka is down');
      const spies = Arrange.createSpies({ rows: [Arrange.createRow(1n)] });
      spies.producerMock.send.mockRejectedValue(error);
      const relay = await Arrange.setup(spies);

      await expect(relay.relayBatch()).rejects.toBe(error);
      expect(spies.tableMock.updateMany).not.toHaveBeenCalled();
    });

    it('should do nothing while another replica holds the lock', async () => {
      const spies = Arrange.createSpies({ locked: false });
      const relay = await Arrange.setup(spies);

      await expect(relay.relayBatch()).resolves.toBe(0);
      expect(spies.tableMock.findMany).not.toHaveBeenCalled();
      expect(spies.producerMock.send).not.toHaveBeenCalled();
    });

    it('should send nothing when the outbox is empty', async () => {
      const spies = Arrange.createSpies({ rows: [] });
      const relay = await Arrange.setup(spies);

      await expect(relay.relayBatch()).resolves.toBe(0);
      expect(spies.tableMock.findMany).toHaveBeenCalledWith({
        where: { sentAt: null },
        orderBy: { id: 'asc' },
        take: 100,
      });
      expect(spies.producerMock.send).not.toHaveBeenCalled();
    });

    it('should do nothing without a producer (KAFKA_BROKERS not set)', async () => {
      const spies = Arrange.createSpies({ rows: [Arrange.createRow(1n)] });
      const relay = await Arrange.setup(spies, null);

      await expect(relay.relayBatch()).resolves.toBe(0);
      expect(spies.prismaMock.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('deleteSent', () => {
    it('should delete the events sent more than a day ago', async () => {
      const spies = Arrange.createSpies();
      const relay = await Arrange.setup(spies);

      await expect(
        relay.deleteSent(new Date('2026-11-29T12:00:00Z')),
      ).resolves.toBe(3);

      expect(spies.tableMock.deleteMany).toHaveBeenCalledWith({
        where: { sentAt: { lt: new Date('2026-11-28T12:00:00Z') } },
      });
    });
  });
});

interface Spies {
  tableMock: { findMany: Mock; updateMany: Mock; deleteMany: Mock };
  txMock: { $queryRaw: Mock; menuOutboxEvent: Spies['tableMock'] };
  prismaMock: { $transaction: Mock; menuOutboxEvent: Spies['tableMock'] };
  producerMock: { send: Mock; close: Mock };
}

const Arrange = {
  async setup(
    spies: Spies,
    producer: Spies['producerMock'] | null = spies.producerMock,
  ) {
    const moduleRef = await Test.createTestingModule({
      providers: [
        OutboxRelay,
        { provide: PrismaService, useValue: spies.prismaMock },
        {
          provide: OUTBOX_OPTIONS,
          useValue: {
            schema: 'menu',
            clientId: 'menu-service',
            table: (db: { menuOutboxEvent: unknown }) => db.menuOutboxEvent,
          },
        },
        { provide: OUTBOX_PRODUCER, useValue: producer },
      ],
    }).compile();

    return moduleRef.get(OutboxRelay);
  },

  createSpies({
    locked = true,
    rows = [] as OutboxRow[],
  }: { locked?: boolean; rows?: OutboxRow[] } = {}): Spies {
    // One table mock behind both the transaction client and the plain client.
    const tableMock = {
      findMany: vi.fn().mockResolvedValue(rows),
      updateMany: vi.fn().mockResolvedValue({ count: rows.length }),
      deleteMany: vi.fn().mockResolvedValue({ count: 3 }),
    };
    const txMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ locked }]),
      menuOutboxEvent: tableMock,
    };

    return {
      tableMock,
      txMock,
      prismaMock: {
        $transaction: vi.fn((callback: (tx: unknown) => unknown) =>
          callback(txMock),
        ),
        menuOutboxEvent: tableMock,
      },
      producerMock: {
        send: vi.fn().mockResolvedValue({}),
        close: vi.fn().mockResolvedValue(undefined),
      },
    };
  },

  createRow(id: bigint): OutboxRow {
    return {
      id,
      topic: 'menu.events',
      key: `dish-${id}`,
      type: 'menu.dish.deleted',
      payload: { type: 'menu.dish.deleted', dishId: `dish-${id}` },
      createdAt: new Date('2026-11-29T10:00:00Z'),
      sentAt: null,
    };
  },
};
