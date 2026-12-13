import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Consumer,
  Producer,
  stringDeserializers,
  stringSerializers,
} from '@platformatic/kafka';

import {
  CONSUMER_GROUP,
  DEAD_LETTER_PRODUCER,
  ORDER_EVENTS_CONSUMER,
} from './order-events.constants';
import { OrderEventsConsumer } from './order-events.consumer';
import { OrderEventsHandler } from './order-events.handler';
import type {
  DeadLetterProducer,
  OrderEventsKafkaConsumer,
} from './order-events.types';

/**
 * Runs `OrderEventsConsumer` against the brokers in KAFKA_BROKERS (comma-separated host:port).
 * Without KAFKA_BROKERS nothing is consumed and the board stays as it is.
 */
@Module({
  providers: [
    {
      provide: ORDER_EVENTS_CONSUMER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): OrderEventsKafkaConsumer | null => {
        const bootstrapBrokers = parseBrokers(config);

        return bootstrapBrokers.length === 0
          ? null
          : new Consumer({
              groupId: CONSUMER_GROUP,
              clientId: CONSUMER_GROUP,
              bootstrapBrokers,
              deserializers: stringDeserializers,
            });
      },
    },
    {
      provide: DEAD_LETTER_PRODUCER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): DeadLetterProducer | null => {
        const bootstrapBrokers = parseBrokers(config);

        // Connects on the first send.
        return bootstrapBrokers.length === 0
          ? null
          : new Producer({
              clientId: CONSUMER_GROUP,
              bootstrapBrokers,
              serializers: stringSerializers,
            });
      },
    },
    OrderEventsHandler,
    OrderEventsConsumer,
  ],
})
export class OrderEventsModule {}

function parseBrokers(config: ConfigService): string[] {
  return (config.get<string>('KAFKA_BROKERS') ?? '')
    .split(',')
    .map((broker) => broker.trim())
    .filter(Boolean);
}
