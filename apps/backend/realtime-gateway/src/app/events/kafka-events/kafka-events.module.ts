import { hostname } from 'node:os';

import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Consumer, stringDeserializers } from '@platformatic/kafka';

import { KafkaEvents } from './kafka-events';
import { KAFKA_CONSUMER } from './kafka-events.constants';
import type { EventsConsumer } from './kafka-events.types';

/**
 * Runs `KafkaEvents`, which reads the brokers in KAFKA_BROKERS (comma-separated host:port).
 * Without KAFKA_BROKERS the gateway serves SSE without events.
 */
@Module({
  providers: [
    {
      provide: KAFKA_CONSUMER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        createConsumer(config.get<string>('KAFKA_BROKERS')),
    },
    KafkaEvents,
  ],
})
export class KafkaEventsModule {}

function createConsumer(brokers: string | undefined): EventsConsumer | null {
  const bootstrapBrokers = (brokers ?? '')
    .split(',')
    .map((broker) => broker.trim())
    .filter(Boolean);

  if (bootstrapBrokers.length === 0) {
    return null;
  }

  // A consumer group per replica (the host name is the pod name in Kubernetes): in one shared
  // group the replicas would split the partitions, and each would see only part of the events.
  return new Consumer({
    groupId: `realtime-gateway-${hostname()}`,
    clientId: 'realtime-gateway',
    bootstrapBrokers,
    deserializers: stringDeserializers,
  });
}
