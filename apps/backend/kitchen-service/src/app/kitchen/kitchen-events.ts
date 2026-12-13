import type { Prisma } from '@restaurant/database';
import { KafkaTopic, KitchenEvent } from '@restaurant/shared-api-types';

export function kitchenOutboxEvent(
  event: KitchenEvent,
): Prisma.KitchenOutboxEventCreateInput {
  return {
    topic: KafkaTopic.KitchenEvents,
    key: event.orderId,
    type: event.type,
    // The events are plain JSON, but their interfaces have no index signature, which
    // InputJsonValue requires, so TypeScript needs the cast through unknown.
    payload: event as unknown as Prisma.InputJsonValue,
  };
}
