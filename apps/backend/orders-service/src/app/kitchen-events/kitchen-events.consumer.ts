import {
  BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';

import { KafkaTopic, KitchenEvent } from '@restaurant/shared-api-types';

import {
  COMMIT_ON_STOP_TIMEOUT_MS,
  DEAD_LETTER_PRODUCER,
  DEAD_LETTER_TOPIC,
  KITCHEN_EVENTS_CONSUMER,
  RECONNECT_DELAY_MS,
  RETRY_INITIAL_DELAY_MS,
  RETRY_MAX_DELAY_MS,
} from './kitchen-events.constants';
import { KitchenEventsHandler } from './kitchen-events.handler';
import type {
  DeadLetterProducer,
  KitchenEventsKafkaConsumer,
  KitchenEventsMessage,
} from './kitchen-events.types';

@Injectable()
export class KitchenEventsConsumer
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  readonly #logger = new Logger(KitchenEventsConsumer.name);
  #stream: { close(): Promise<void> } | undefined;
  #running: Promise<void> | undefined;
  #wake: (() => void) | undefined;
  #stopped = false;

  constructor(
    @Inject(KITCHEN_EVENTS_CONSUMER)
    private readonly consumer: KitchenEventsKafkaConsumer | null,
    @Inject(DEAD_LETTER_PRODUCER)
    private readonly deadLetters: DeadLetterProducer | null,
    private readonly handler: KitchenEventsHandler,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.consumer) {
      this.#logger.warn(
        'KAFKA_BROKERS is not set: the steps of the kitchen board are not applied.',
      );

      return;
    }

    this.#running = this.#run(this.consumer);
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.#stopped = true;
    this.#wake?.();
    await this.#stream?.close();
    // The message being handled finishes first; one that is still retried stays uncommitted.
    await this.#running;
    await this.consumer?.close();
    await this.deadLetters?.close();
  }

  async #run(consumer: KitchenEventsKafkaConsumer): Promise<void> {
    let failing = false;

    while (!this.#stopped) {
      try {
        const stream = await consumer.consume({
          topics: [KafkaTopic.KitchenEvents],
          mode: 'committed',
          fallbackMode: 'earliest',
          autocommit: false,
        });

        // The service stopped while consume() was waiting (a long rejoin): nobody else closes it.
        if (this.#stopped) {
          await stream.close();
          break;
        }

        this.#stream = stream;

        if (failing) {
          this.#logger.log('Kafka is reachable again.');
          failing = false;
        }

        for await (const message of stream) {
          if (!(await this.#process(message))) {
            break;
          }

          await this.#commit(message);
        }
      } catch (error) {
        // Logged once per outage, not on every attempt.
        if (!failing) {
          this.#logger.warn(
            `Could not consume ${KafkaTopic.KitchenEvents}, retrying every ${RECONNECT_DELAY_MS} ms: ${String(error)}`,
          );
          failing = true;
        }

        await this.#stream?.close().catch(() => undefined);
      }

      await this.#sleep(RECONNECT_DELAY_MS);
    }
  }

  /** Handles one message; false when the service stops before the message is handled. */
  async #process(message: KitchenEventsMessage): Promise<boolean> {
    if (this.#stopped) {
      return false;
    }

    let event: KitchenEvent;

    try {
      event = JSON.parse(message.value) as KitchenEvent;
    } catch {
      await this.#sendToDeadLetters(message, 'not JSON');

      return true;
    }

    for (let delay = RETRY_INITIAL_DELAY_MS; ;) {
      try {
        await this.handler.handle(event);

        return true;
      } catch (error) {
        this.#logger.warn(
          `Could not handle ${where(message)}, retrying in ${delay} ms: ${String(error)}`,
        );
      }

      await this.#sleep(delay);

      if (this.#stopped) {
        return false;
      }

      delay = Math.min(delay * 2, RETRY_MAX_DELAY_MS);
    }
  }

  async #commit(message: KitchenEventsMessage): Promise<void> {
    if (!this.#stopped) {
      await message.commit();

      return;
    }

    await Promise.race([
      Promise.resolve(message.commit()).catch(() => undefined),
      new Promise((resolve) =>
        setTimeout(resolve, COMMIT_ON_STOP_TIMEOUT_MS).unref(),
      ),
    ]);
  }

  async #sendToDeadLetters(
    message: KitchenEventsMessage,
    reason: string,
  ): Promise<void> {
    if (!this.deadLetters) {
      return;
    }

    this.#logger.warn(
      `Sent ${where(message)} to ${DEAD_LETTER_TOPIC}: ${reason}.`,
    );

    await this.deadLetters.send({
      messages: [
        {
          topic: DEAD_LETTER_TOPIC,
          key: message.key,
          value: message.value,
          headers: new Map([
            ...message.headers,
            ['dlqReason', reason],
            ['dlqSource', where(message)],
          ]),
        },
      ],
    });
  }

  /** Waits, unless the service stops: then it returns at once. */
  #sleep(ms: number): Promise<void> {
    if (this.#stopped) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      const timer = setTimeout(() => this.#wake?.(), ms);

      this.#wake = () => {
        clearTimeout(timer);
        this.#wake = undefined;
        resolve();
      };
    });
  }
}

function where({ topic, partition, offset }: KitchenEventsMessage): string {
  return `${topic}/${partition}@${offset}`;
}
