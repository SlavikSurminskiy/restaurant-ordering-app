import type { Prisma } from '@restaurant/database';
import {
  KafkaTopic,
  MenuEvent,
  MenuEventType,
} from '@restaurant/shared-api-types';

export function menuOutboxEvent(
  event: MenuEvent,
): Prisma.MenuOutboxEventCreateInput {
  return {
    topic: KafkaTopic.MenuEvents,
    key: menuEventKey(event),
    type: event.type,
    payload: event as unknown as Prisma.InputJsonValue,
  };
}

function menuEventKey(event: MenuEvent): string {
  switch (event.type) {
    case MenuEventType.CategoryUpserted:
      return event.category.id;
    case MenuEventType.CategoryDeleted:
      return event.categoryId;
    case MenuEventType.DishUpserted:
      return event.dish.id;
    case MenuEventType.DishDeleted:
      return event.dishId;
  }
}
