import {
  Logger,
  Inject,
  Injectable,
  OnApplicationBootstrap,
  BeforeApplicationShutdown,
} from '@nestjs/common';

import { PrismaService } from '@restaurant/database';

import {
  KEEP_SENT_MS,
  OUTBOX_OPTIONS,
  OUTBOX_PRODUCER,
  RELAY_BATCH_SIZE,
  RELAY_INTERVAL_MS,
  CLEANUP_INTERVAL_MS,
  RELAY_TRANSACTION_TIMEOUT_MS,
} from './outbox.constants';
import type { OutboxOptions, OutboxProducer, OutboxRow } from './outbox.types';

@Injectable()
export class OutboxRelay
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  readonly #logger = new Logger(OutboxRelay.name);
  readonly #lockName: string;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running: Promise<void> | undefined;
  #stopped = false;
  #failing = false;
  #lastCleanupAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(OUTBOX_OPTIONS) private readonly options: OutboxOptions,
    @Inject(OUTBOX_PRODUCER) private readonly producer: OutboxProducer | null,
  ) {
    this.#lockName = `${options.schema}.outbox`;
  }

  onApplicationBootstrap(): void {
    if (!this.producer) {
      this.#logger.warn(
        `KAFKA_BROKERS is not set: events stay in ${this.#lockName} until it is.`,
      );

      return;
    }

    this.#schedule(0);
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.#stopped = true;
    clearTimeout(this.#timer);
    await this.#running;
    await this.producer?.close();
  }

  async relayBatch(): Promise<number> {
    const producer = this.producer;

    if (!producer) {
      return 0;
    }

    return this.prisma.$transaction(
      async (tx) => {
        // Released at commit or rollback; false while another replica holds it. Prisma has no
        // API for advisory locks, so this one query stays raw (with no table name in it).
        const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(hashtext(${this.#lockName})) AS "locked"`;

        if (!locked) {
          return 0;
        }

        const table = this.options.table(tx);
        const rows = await table.findMany({
          where: { sentAt: null },
          orderBy: { id: 'asc' },
          take: RELAY_BATCH_SIZE,
        });

        if (rows.length === 0) {
          return 0;
        }

        await producer.send({ messages: rows.map(toMessage) });

        await table.updateMany({
          where: { id: { in: rows.map((row) => row.id) } },
          data: { sentAt: new Date() },
        });

        return rows.length;
      },
      { timeout: RELAY_TRANSACTION_TIMEOUT_MS },
    );
  }

  async deleteSent(now: Date): Promise<number> {
    const { count } = await this.options.table(this.prisma).deleteMany({
      where: { sentAt: { lt: new Date(now.getTime() - KEEP_SENT_MS) } },
    });

    return count;
  }

  #schedule(delayMs: number): void {
    if (this.#stopped) {
      return;
    }

    this.#timer = setTimeout(() => {
      this.#running = this.#run();
    }, delayMs);
  }

  async #run(): Promise<void> {
    let fullBatch = false;

    try {
      fullBatch = (await this.relayBatch()) === RELAY_BATCH_SIZE;

      if (this.#failing) {
        this.#logger.log('Kafka is reachable again; outbox events are sent.');
        this.#failing = false;
      }

      if (Date.now() - this.#lastCleanupAt >= CLEANUP_INTERVAL_MS) {
        await this.deleteSent(new Date());
        this.#lastCleanupAt = Date.now();
      }
    } catch (error) {
      // Logged once per outage, not on every run.
      if (!this.#failing) {
        this.#logger.warn(
          `Could not relay ${this.#lockName}, retrying every ${RELAY_INTERVAL_MS} ms: ${String(error)}`,
        );
        this.#failing = true;
      }
    } finally {
      // A full batch means more may be waiting: the next one goes right away.
      this.#schedule(fullBatch ? 0 : RELAY_INTERVAL_MS);
    }
  }
}

function toMessage(row: OutboxRow) {
  return {
    topic: row.topic,
    key: row.key,
    value: JSON.stringify(row.payload),
    headers: {
      eventId: row.id.toString(),
      type: row.type,
      occurredAt: row.createdAt.toISOString(),
    },
  };
}
