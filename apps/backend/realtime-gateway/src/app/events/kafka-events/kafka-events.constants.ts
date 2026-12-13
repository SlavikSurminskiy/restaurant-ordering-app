import { KafkaTopic } from '@restaurant/shared-api-types';

/** The Kafka consumer, or null when KAFKA_BROKERS is not set. */
export const KAFKA_CONSUMER = Symbol('KAFKA_CONSUMER');

/** How long to wait before consuming again after Kafka was unreachable or the stream failed. */
export const RECONNECT_DELAY_MS = 5_000;

/**
 * Event ids remembered per topic to drop repeats: the outbox relay sends at least once, so a
 * batch can come again after a crash between the send and its commit.
 */
export const SEEN_EVENTS_PER_TOPIC = 1_000;

/** The topics whose events reach SSE clients; `kitchen.events` holds commands for orders-service. */
export const SSE_TOPICS = [KafkaTopic.MenuEvents, KafkaTopic.OrderEvents];
