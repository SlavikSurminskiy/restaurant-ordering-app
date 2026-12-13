import type { Consumer, Message, Producer } from '@platformatic/kafka';

/** The part of the Kafka consumer the service uses (a stub in tests). */
export type KitchenEventsKafkaConsumer = Pick<
  Consumer<string, string, string, string>,
  'consume' | 'close'
>;

/** The part of the Kafka producer that writes to the dead-letter topic. */
export type DeadLetterProducer = Pick<
  Producer<string, string, string, string>,
  'send' | 'close'
>;

/** The fields of a consumed message the service reads. */
export type KitchenEventsMessage = Pick<
  Message<string, string, string, string>,
  'topic' | 'partition' | 'offset' | 'key' | 'value' | 'headers' | 'commit'
>;
