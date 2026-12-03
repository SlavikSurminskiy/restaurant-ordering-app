import type { Prisma } from '@restaurant/database';
import { KafkaTopic, OrderEvent } from '@restaurant/shared-api-types';

/** The outbox row of an order event: keyed by the order id, so one order's events stay in order. */
export function orderOutboxEvent(
  event: OrderEvent,
): Prisma.OrderOutboxEventCreateInput {
  return {
    topic: KafkaTopic.OrderEvents,
    key: event.order.id,
    type: event.type,
    // The events are plain JSON, but their interfaces have no index signature, which
    // InputJsonValue requires, so TypeScript needs the cast through unknown.
    payload: event as unknown as Prisma.InputJsonValue,
  };
}
