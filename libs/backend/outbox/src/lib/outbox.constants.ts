/** `OutboxOptions` given to `OutboxModule.forRoot`. */
export const OUTBOX_OPTIONS = Symbol('OUTBOX_OPTIONS');

/** The Kafka producer, or null when KAFKA_BROKERS is not set. */
export const OUTBOX_PRODUCER = Symbol('OUTBOX_PRODUCER');

/**
 * How often the relay looks for unsent events when the outbox was empty: the delay before an event
 * reaches SSE clients. An empty run is one short transaction (advisory lock + an index lookup).
 */
export const RELAY_INTERVAL_MS = 1_000;

/** Events sent per transaction; a full batch is followed by the next one right away. */
export const RELAY_BATCH_SIZE = 100;

/** Upper bound of one relay transaction, Kafka retries included. */
export const RELAY_TRANSACTION_TIMEOUT_MS = 30_000;

/** Sent events are kept this long (to look at them), then deleted. */
export const KEEP_SENT_MS = 24 * 60 * 60 * 1_000;

export const CLEANUP_INTERVAL_MS = 60 * 60 * 1_000;

/** One Kafka request; with the retries below the relay gives up on a batch in a few seconds. */
export const PRODUCER_TIMEOUT_MS = 5_000;
export const PRODUCER_RETRIES = 2;
export const PRODUCER_RETRY_DELAY_MS = 500;
