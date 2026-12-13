/** The Kafka consumer of `orders.events`, or null when KAFKA_BROKERS is not set. */
export const ORDER_EVENTS_CONSUMER = Symbol('ORDER_EVENTS_CONSUMER');

/** The producer that writes unreadable messages to the dead-letter topic, or null without Kafka. */
export const DEAD_LETTER_PRODUCER = Symbol('DEAD_LETTER_PRODUCER');

/** The consumer group: the replicas share it, so each order event updates the copy once. */
export const CONSUMER_GROUP = 'kitchen-service';

/** Messages that are not JSON go here (the group's name + `.dlq`), so the partition goes on. */
export const DEAD_LETTER_TOPIC = `${CONSUMER_GROUP}.dlq`;

/** How long to wait before consuming again after Kafka was unreachable or the stream failed. */
export const RECONNECT_DELAY_MS = 5_000;

/**
 * How long a commit may take once the service stops: during a rejoin it waits for the group, which a
 * closed stream no longer follows. Uncommitted, the message only comes again.
 */
export const COMMIT_ON_STOP_TIMEOUT_MS = 5_000;

/**
 * A failed event is retried, without a limit, after 1 s, then each wait doubles up to 30 s: the
 * failures expected here (the database is down) pass, and skipping an event would lose it.
 */
export const RETRY_INITIAL_DELAY_MS = 1_000;
export const RETRY_MAX_DELAY_MS = 30_000;
