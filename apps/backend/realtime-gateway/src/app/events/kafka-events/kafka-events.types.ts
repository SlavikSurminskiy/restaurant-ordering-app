import type { Consumer, Message } from '@platformatic/kafka';

/** The part of the Kafka consumer the gateway uses (a stub in tests). */
export type EventsConsumer = Pick<
  Consumer<string, string, string, string>,
  'consume' | 'close'
>;

/** The fields of a consumed message the gateway reads. */
export type EventMessage = Pick<
  Message<string, string, string, string>,
  'topic' | 'value' | 'headers'
>;
