import { EventEmitter } from 'node:events';

import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { vi } from 'vitest';

import {
  KafkaTopic,
  MenuEventType,
  ServerEvent,
} from '@restaurant/shared-api-types';

import { EventBus } from '../event-bus/event-bus';
import { KafkaEvents } from './kafka-events';
import { KAFKA_CONSUMER, RECONNECT_DELAY_MS } from './kafka-events.constants';
import type { EventMessage } from './kafka-events.types';

describe(KafkaEvents.name, () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('handle', () => {
    it('should publish the event of a message to the bus', async () => {
      const { kafkaEvents, published } = await Arrange.setup();
      const event = Arrange.createEvent('d-1');

      kafkaEvents.handle(Arrange.createMessage(event, '1'));

      expect(published).toEqual([event]);
    });

    it('should drop a repeated event id on the same topic', async () => {
      const { kafkaEvents, published } = await Arrange.setup();
      const event = Arrange.createEvent('d-1');

      kafkaEvents.handle(Arrange.createMessage(event, '1'));
      kafkaEvents.handle(Arrange.createMessage(event, '1'));

      expect(published).toEqual([event]);
    });

    it('should keep the same event id on another topic: each service numbers its own events', async () => {
      const { kafkaEvents, published } = await Arrange.setup();
      const event = Arrange.createEvent('d-1');

      kafkaEvents.handle(Arrange.createMessage(event, '1'));
      kafkaEvents.handle({
        ...Arrange.createMessage(event, '1'),
        topic: KafkaTopic.OrderEvents,
      });

      expect(published).toHaveLength(2);
    });

    it('should drop a message that is not JSON', async () => {
      const { kafkaEvents, published } = await Arrange.setup();

      kafkaEvents.handle({
        ...Arrange.createMessage(Arrange.createEvent('d-1'), '1'),
        value: 'test',
      });

      expect(published).toEqual([]);
    });
  });

  describe('consuming', () => {
    it('should read both topics from their end, without committing offsets', async () => {
      const spies = Arrange.createSpies();
      await Arrange.setup(spies);

      expect(spies.consumerMock.consume).toHaveBeenCalledWith({
        topics: [KafkaTopic.MenuEvents, KafkaTopic.OrderEvents],
        mode: 'latest',
        autocommit: false,
      });
    });

    it('should publish the events that arrive on the stream', async () => {
      const spies = Arrange.createSpies();
      const { published } = await Arrange.setup(spies);
      const event = Arrange.createEvent('d-1');

      spies.stream.emit('data', Arrange.createMessage(event, '1'));

      expect(published).toEqual([event]);
    });

    it('should consume again after Kafka was unreachable', async () => {
      vi.useFakeTimers();
      const spies = Arrange.createSpies();
      spies.consumerMock.consume.mockRejectedValueOnce(new Error('down'));
      await Arrange.setup(spies);

      await vi.advanceTimersByTimeAsync(RECONNECT_DELAY_MS);

      expect(spies.consumerMock.consume).toHaveBeenCalledTimes(2);
    });

    it('should consume again after the stream failed', async () => {
      vi.useFakeTimers();
      const spies = Arrange.createSpies();
      await Arrange.setup(spies);

      spies.stream.emit('error', new Error('broker gone'));
      await vi.advanceTimersByTimeAsync(RECONNECT_DELAY_MS);

      expect(spies.stream.close).toHaveBeenCalled();
      expect(spies.consumerMock.consume).toHaveBeenCalledTimes(2);
    });

    it('should not consume without a consumer (KAFKA_BROKERS not set)', async () => {
      const spies = Arrange.createSpies();
      await Arrange.setup(spies, null);

      expect(spies.consumerMock.consume).not.toHaveBeenCalled();
    });

    it('should close the stream and the consumer on shutdown', async () => {
      const spies = Arrange.createSpies();
      const { kafkaEvents } = await Arrange.setup(spies);

      await kafkaEvents.beforeApplicationShutdown();

      expect(spies.stream.close).toHaveBeenCalled();
      expect(spies.consumerMock.close).toHaveBeenCalled();
    });
  });
});

interface Spies {
  stream: EventEmitter & { close: Mock };
  consumerMock: { consume: Mock; close: Mock };
}

const Arrange = {
  async setup(
    spies: Spies = Arrange.createSpies(),
    consumer: Spies['consumerMock'] | null = spies.consumerMock,
  ) {
    const moduleRef = await Test.createTestingModule({
      providers: [
        KafkaEvents,
        EventBus,
        { provide: KAFKA_CONSUMER, useValue: consumer },
      ],
    }).compile();

    const published: ServerEvent[] = [];
    moduleRef.get(EventBus).events$.subscribe((event) => published.push(event));

    const kafkaEvents = moduleRef.get(KafkaEvents);
    kafkaEvents.onApplicationBootstrap();
    // Lets the consume() promise settle and the stream listeners attach.
    await Promise.resolve();
    await Promise.resolve();

    return { kafkaEvents, published };
  },

  createSpies(): Spies {
    const stream = Object.assign(new EventEmitter(), {
      close: vi.fn().mockResolvedValue(undefined),
    });

    return {
      stream,
      consumerMock: {
        consume: vi.fn().mockResolvedValue(stream),
        close: vi.fn().mockResolvedValue(undefined),
      },
    };
  },

  createEvent(dishId: string): ServerEvent {
    return { type: MenuEventType.DishDeleted, dishId };
  },

  createMessage(event: ServerEvent, eventId: string): EventMessage {
    return {
      topic: KafkaTopic.MenuEvents,
      value: JSON.stringify(event),
      headers: new Map([
        ['eventId', eventId],
        ['type', event.type],
      ]),
    };
  },
};
