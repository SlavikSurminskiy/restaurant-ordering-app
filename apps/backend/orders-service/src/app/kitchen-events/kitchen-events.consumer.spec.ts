import type { Mock, Mocked } from 'vitest';
import { afterEach, vi } from 'vitest';

import {
  KafkaTopic,
  KitchenEvent,
  KitchenEventType,
  OrderStatus,
} from '@restaurant/shared-api-types';

import {
  DEAD_LETTER_TOPIC,
  RECONNECT_DELAY_MS,
  RETRY_INITIAL_DELAY_MS,
} from './kitchen-events.constants';
import { KitchenEventsConsumer } from './kitchen-events.consumer';
import type { KitchenEventsHandler } from './kitchen-events.handler';
import type {
  DeadLetterProducer,
  KitchenEventsKafkaConsumer,
  KitchenEventsMessage,
} from './kitchen-events.types';

describe(KitchenEventsConsumer.name, () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('should read kitchen.events from the committed offset without autocommit', async () => {
    const { kafka, service } = Arrange.start([]);

    await vi.waitFor(() =>
      expect(kafka.consume).toHaveBeenCalledWith({
        topics: [KafkaTopic.KitchenEvents],
        mode: 'committed',
        fallbackMode: 'earliest',
        autocommit: false,
      }),
    );

    await service.beforeApplicationShutdown();
  });

  it('should commit an event only after the handler is done', async () => {
    const message = Arrange.createMessage(JSON.stringify(Arrange.event));
    const { handler, service } = Arrange.start([message]);

    await vi.waitFor(() => expect(message.commit).toHaveBeenCalled());

    expect(handler.handle).toHaveBeenCalledWith(Arrange.event);
    expect(handler.handle.mock.invocationCallOrder[0]).toBeLessThan(
      message.commit.mock.invocationCallOrder[0],
    );

    await service.beforeApplicationShutdown();
  });

  it('should retry a failed event until it passes and commit it then', async () => {
    vi.useFakeTimers();
    const message = Arrange.createMessage(JSON.stringify(Arrange.event));
    const { handler, service } = Arrange.start([message]);
    handler.handle
      .mockRejectedValueOnce(new Error('database is down'))
      .mockResolvedValue(undefined);

    await vi.advanceTimersByTimeAsync(0);

    expect(handler.handle).toHaveBeenCalledTimes(1);
    expect(message.commit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(RETRY_INITIAL_DELAY_MS);

    expect(handler.handle).toHaveBeenCalledTimes(2);
    expect(message.commit).toHaveBeenCalled();

    await service.beforeApplicationShutdown();
  });

  it('should leave an event that is still retried uncommitted when the service stops', async () => {
    vi.useFakeTimers();
    const message = Arrange.createMessage(JSON.stringify(Arrange.event));
    const { handler, kafka, service } = Arrange.start([message]);
    handler.handle.mockRejectedValue(new Error('database is down'));

    await vi.advanceTimersByTimeAsync(0);
    await service.beforeApplicationShutdown();

    expect(handler.handle).toHaveBeenCalledTimes(1);
    expect(message.commit).not.toHaveBeenCalled();
    expect(kafka.close).toHaveBeenCalled();
  });

  it('should send a message that is not JSON to the dead-letter topic and commit it', async () => {
    const message = Arrange.createMessage('not json');
    const { deadLetters, handler, service } = Arrange.start([message]);

    await vi.waitFor(() => expect(message.commit).toHaveBeenCalled());

    expect(handler.handle).not.toHaveBeenCalled();
    expect(deadLetters.send).toHaveBeenCalledWith({
      messages: [
        {
          topic: DEAD_LETTER_TOPIC,
          key: 'order-1',
          value: 'not json',
          headers: new Map([
            ['eventId', '1'],
            ['dlqReason', 'not JSON'],
            ['dlqSource', `${KafkaTopic.KitchenEvents}/0@5`],
          ]),
        },
      ],
    });

    await service.beforeApplicationShutdown();
  });

  it('should close a stream that consume() returns after the service stopped', async () => {
    const message = Arrange.createMessage(JSON.stringify(Arrange.event));
    const stream = Arrange.createStream([message]);
    let resolveConsume: (value: typeof stream) => void = () => undefined;
    const { handler, kafka, service } = Arrange.start(
      [],
      () => new Promise((resolve) => (resolveConsume = resolve)),
    );

    const stopping = service.beforeApplicationShutdown();
    resolveConsume(stream);
    await stopping;

    expect(stream.close).toHaveBeenCalled();
    expect(handler.handle).not.toHaveBeenCalled();
    expect(kafka.close).toHaveBeenCalled();
  });

  it('should wait for the event being handled on shutdown and commit it', async () => {
    const message = Arrange.createMessage(JSON.stringify(Arrange.event));
    const { handler, service } = Arrange.start([message]);
    let finish = (): void => undefined;
    handler.handle.mockImplementationOnce(
      () =>
        new Promise<undefined>(
          (resolve) => (finish = () => resolve(undefined)),
        ),
    );

    await vi.waitFor(() => expect(handler.handle).toHaveBeenCalled());
    const stopping = service.beforeApplicationShutdown();
    finish();
    await stopping;

    expect(message.commit).toHaveBeenCalled();
  });

  it('should consume again after Kafka was unreachable', async () => {
    vi.useFakeTimers();
    const message = Arrange.createMessage(JSON.stringify(Arrange.event));
    let calls = 0;
    const { kafka, service } = Arrange.start([], async () => {
      calls += 1;

      if (calls === 1) {
        throw new Error('Kafka is down');
      }

      return Arrange.createStream([message]);
    });

    await vi.advanceTimersByTimeAsync(0);

    expect(kafka.consume).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(RECONNECT_DELAY_MS);

    expect(kafka.consume).toHaveBeenCalledTimes(2);
    expect(message.commit).toHaveBeenCalled();

    await service.beforeApplicationShutdown();
  });

  it('should not commit a message whose dead-letter send failed, and read it again', async () => {
    vi.useFakeTimers();
    const message = Arrange.createMessage('not json');
    const { deadLetters, kafka, service } = Arrange.start([message]);
    deadLetters.send.mockRejectedValueOnce(new Error('Kafka is down'));

    await vi.advanceTimersByTimeAsync(0);

    expect(message.commit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(RECONNECT_DELAY_MS);

    expect(kafka.consume).toHaveBeenCalledTimes(2);
    expect(deadLetters.send).toHaveBeenCalledTimes(2);
    expect(message.commit).toHaveBeenCalledTimes(1);

    await service.beforeApplicationShutdown();
  });

  it('should consume nothing without KAFKA_BROKERS', async () => {
    const handler = Arrange.createHandler();
    const service = new KitchenEventsConsumer(null, null, handler as never);

    service.onApplicationBootstrap();
    await service.beforeApplicationShutdown();

    expect(handler.handle).not.toHaveBeenCalled();
  });
});

const Arrange = {
  event: {
    type: KitchenEventType.OrderAdvanced,
    orderId: 'order-1',
    from: OrderStatus.New,
    to: OrderStatus.Preparing,
  } satisfies KitchenEvent,

  start(
    messages: KitchenEventsMessage[],
    consume: () => Promise<unknown> = async () =>
      Arrange.createStream(messages),
  ) {
    const kafka = {
      consume: vi.fn(consume),
      close: vi.fn(async () => undefined),
    } satisfies Mocked<KitchenEventsKafkaConsumer>;
    const deadLetters = {
      send: vi.fn(async () => ({})),
      close: vi.fn(async () => undefined),
    } satisfies Mocked<DeadLetterProducer>;
    const handler = Arrange.createHandler();
    const service = new KitchenEventsConsumer(
      kafka as never,
      deadLetters as never,
      handler as never,
    );

    service.onApplicationBootstrap();

    return { kafka, deadLetters, handler, service };
  },

  createHandler() {
    return {
      handle: vi.fn(async () => undefined),
    } satisfies Mocked<Pick<KitchenEventsHandler, 'handle'>>;
  },

  /** Yields the messages, then waits like a live topic until it is closed. */
  createStream(messages: KitchenEventsMessage[]) {
    let release = (): void => undefined;
    const closed = new Promise<void>((resolve) => (release = resolve));

    return {
      close: vi.fn(async () => release()),
      async *[Symbol.asyncIterator]() {
        yield* messages;
        await closed;
      },
    };
  },

  createMessage(value: string): KitchenEventsMessage & { commit: Mock } {
    return {
      topic: KafkaTopic.KitchenEvents,
      partition: 0,
      offset: 5n,
      key: 'order-1',
      value,
      headers: new Map([['eventId', '1']]),
      commit: vi.fn(async () => undefined),
    };
  },
};
