import { DynamicModule, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Producer, stringSerializers } from '@platformatic/kafka';

import { OutboxRelay } from './outbox-relay';
import {
  OUTBOX_OPTIONS,
  OUTBOX_PRODUCER,
  PRODUCER_RETRIES,
  PRODUCER_RETRY_DELAY_MS,
  PRODUCER_TIMEOUT_MS,
} from './outbox.constants';
import type { OutboxOptions, OutboxProducer } from './outbox.types';

/**
 * Runs `OutboxRelay`, which sends the rows of the service's outbox table to the brokers in
 * KAFKA_BROKERS (comma-separated host:port). The service writes the rows itself, with its outbox
 * model on the transaction client of the change. Without KAFKA_BROKERS the relay does not start
 * and events wait in the table.
 */
@Module({})
export class OutboxModule {
  static forRoot(options: OutboxOptions): DynamicModule {
    return {
      module: OutboxModule,
      providers: [
        { provide: OUTBOX_OPTIONS, useValue: options },
        {
          provide: OUTBOX_PRODUCER,
          inject: [ConfigService],
          useFactory: (config: ConfigService) =>
            createProducer(config.get<string>('KAFKA_BROKERS'), options),
        },
        OutboxRelay,
      ],
    };
  }
}

function createProducer(
  brokers: string | undefined,
  { clientId }: OutboxOptions,
): OutboxProducer | null {
  const bootstrapBrokers = (brokers ?? '')
    .split(',')
    .map((broker) => broker.trim())
    .filter(Boolean);

  if (bootstrapBrokers.length === 0) {
    return null;
  }

  // Connects on the first send. Idempotent: the broker drops duplicates caused by the producer's
  // own retries, and acks are "all" (the write is confirmed by every in-sync replica).
  return new Producer({
    clientId,
    bootstrapBrokers,
    serializers: stringSerializers,
    idempotent: true,
    timeout: PRODUCER_TIMEOUT_MS,
    retries: PRODUCER_RETRIES,
    retryDelay: PRODUCER_RETRY_DELAY_MS,
  });
}
