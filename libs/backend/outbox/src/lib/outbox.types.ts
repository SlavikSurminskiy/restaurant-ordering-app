import type { Producer } from '@platformatic/kafka';

import type { Prisma } from '@restaurant/database';

export interface OutboxOptions {
  /** Postgres schema of the service: names the relay's advisory lock and its log lines. */
  schema: string;
  /** Kafka client id, shown in broker logs and kafka-ui: the service name. */
  clientId: string;
  /**
   * The service's outbox model on a Prisma client or a transaction client,
   * e.g. `(db) => db.menuOutboxEvent`.
   */
  table: (db: Prisma.TransactionClient) => OutboxTable;
}

/** The part of the Kafka producer the relay uses (a stub in tests). */
export type OutboxProducer = Pick<
  Producer<string, string, string, string>,
  'send' | 'close'
>;

export interface OutboxRow {
  id: bigint;
  topic: string;
  key: string;
  type: string;
  payload: Prisma.JsonValue;
  createdAt: Date;
  sentAt: Date | null;
}

/**
 * The Prisma model operations the relay uses. Every service's outbox model (same columns in its
 * own schema, e.g. `MenuOutboxEvent`) has them, so one relay serves all services.
 */
export interface OutboxTable {
  findMany(args: {
    where: { sentAt: null };
    orderBy: { id: 'asc' };
    take: number;
  }): PromiseLike<OutboxRow[]>;
  updateMany(args: {
    where: { id: { in: bigint[] } };
    data: { sentAt: Date };
  }): PromiseLike<unknown>;
  deleteMany(args: {
    where: { sentAt: { lt: Date } };
  }): PromiseLike<{ count: number }>;
}
