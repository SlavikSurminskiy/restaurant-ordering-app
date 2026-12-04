import {
  BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import type { MessagesStream } from '@platformatic/kafka';

import { KafkaTopic, ServerEvent } from '@restaurant/shared-api-types';

import { EventBus } from '../event-bus/event-bus';
import {
  KAFKA_CONSUMER,
  RECONNECT_DELAY_MS,
  SEEN_EVENTS_PER_TOPIC,
} from './kafka-events.constants';
import type { EventMessage, EventsConsumer } from './kafka-events.types';

/**
 * Reads the menu and order events from Kafka into the in-memory bus that feeds SSE. Every replica
 * reads every event: each one is its own consumer group (KafkaEventsModule), starts at the end of
 * the topics and commits nothing, because SSE clients load a fresh snapshot when they connect.
 */
@Injectable()
export class KafkaEvents
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  readonly #logger = new Logger(KafkaEvents.name);
  readonly #seen = new Map<string, Set<string>>();
  #stream: MessagesStream<string, string, string, string> | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #stopped = false;
  #failing = false;

  constructor(
    @Inject(KAFKA_CONSUMER) private readonly consumer: EventsConsumer | null,
    private readonly bus: EventBus,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.consumer) {
      this.#logger.warn(
        'KAFKA_BROKERS is not set: no events reach SSE clients.',
      );

      return;
    }

    void this.#consume();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.#stopped = true;
    clearTimeout(this.#timer);
    await this.#stream?.close();
    await this.consumer?.close();
  }

  /** Publishes one message to the bus, unless its event id was already seen on that topic. */
  handle({ topic, value, headers }: EventMessage): void {
    const eventId = headers.get('eventId');

    if (eventId !== undefined && this.#isRepeat(topic, eventId)) {
      return;
    }

    let event: ServerEvent;

    try {
      event = JSON.parse(value) as ServerEvent;
    } catch {
      this.#logger.warn(`Dropped a message that is not JSON from ${topic}.`);

      return;
    }

    this.bus.publish(event);
  }

  async #consume(): Promise<void> {
    if (!this.consumer || this.#stopped) {
      return;
    }

    try {
      const stream = await this.consumer.consume({
        topics: Object.values(KafkaTopic),
        mode: 'latest',
        autocommit: false,
      });

      this.#stream = stream;

      if (this.#failing) {
        this.#logger.log('Kafka is reachable again; events reach SSE clients.');
        this.#failing = false;
      }

      stream.on('data', (message) => this.handle(message));
      stream.on('error', (error) => {
        this.#retry(error);
        void stream.close();
      });
    } catch (error) {
      this.#retry(error);
    }
  }

  #retry(error: unknown): void {
    // Logged once per outage, not on every attempt.
    if (!this.#failing) {
      this.#logger.warn(
        `Could not consume events, retrying every ${RECONNECT_DELAY_MS} ms: ${String(error)}`,
      );
      this.#failing = true;
    }

    if (!this.#stopped) {
      this.#timer = setTimeout(() => void this.#consume(), RECONNECT_DELAY_MS);
    }
  }

  #isRepeat(topic: string, eventId: string): boolean {
    let seen = this.#seen.get(topic);

    if (!seen) {
      seen = new Set();
      this.#seen.set(topic, seen);
    }

    if (seen.has(eventId)) {
      return true;
    }

    seen.add(eventId);

    // A Set keeps insertion order: the first value is the oldest id.
    if (seen.size > SEEN_EVENTS_PER_TOPIC) {
      seen.delete(seen.values().next().value as string);
    }

    return false;
  }
}
