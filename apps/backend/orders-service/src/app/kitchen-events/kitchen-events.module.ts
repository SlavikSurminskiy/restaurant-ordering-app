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
  KITCHEN_EVENTS_CONSUMER,
} from './kitchen-events.constants';
import { KitchenEventsConsumer } from './kitchen-events.consumer';
import { OrdersModule } from '../orders/orders.module';

import { KitchenEventsHandler } from './kitchen-events.handler';
import type {
  DeadLetterProducer,
  KitchenEventsKafkaConsumer,
} from './kitchen-events.types';

@Module({
  imports: [OrdersModule],
  providers: [
    {
      provide: KITCHEN_EVENTS_CONSUMER,
      inject: [ConfigService],
      useFactory: (
        config: ConfigService,
      ): KitchenEventsKafkaConsumer | null => {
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
    KitchenEventsHandler,
    KitchenEventsConsumer,
  ],
})
export class KitchenEventsModule {}

function parseBrokers(config: ConfigService): string[] {
  return (config.get<string>('KAFKA_BROKERS') ?? '')
    .split(',')
    .map((broker) => broker.trim())
    .filter(Boolean);
}
