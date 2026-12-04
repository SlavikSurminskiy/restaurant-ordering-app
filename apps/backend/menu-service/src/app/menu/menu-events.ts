import type { Prisma } from '@restaurant/database';
import { KafkaTopic, MenuEvent } from '@restaurant/shared-api-types';

/**
 * The Kafka key of every menu event. Kafka keeps order only within a partition, and one key
 * means one partition: so a category's event still comes before its dishes', and a dish's
 * deletion before its category's (docs/architecture.md, real-time events). Menu changes are
 * rare admin edits, so one partition is enough.
 */
export const MENU_EVENTS_KEY = 'menu';

export function menuOutboxEvent(
  event: MenuEvent,
): Prisma.MenuOutboxEventCreateInput {
  return {
    topic: KafkaTopic.MenuEvents,
    key: MENU_EVENTS_KEY,
    type: event.type,
    // The events are plain JSON, but their interfaces have no index signature, which
    // InputJsonValue requires, so TypeScript needs the cast through unknown.
    payload: event as unknown as Prisma.InputJsonValue,
  };
}
