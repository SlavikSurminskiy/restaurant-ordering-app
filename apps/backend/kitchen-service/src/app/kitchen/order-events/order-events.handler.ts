import { Injectable } from '@nestjs/common';

import { PrismaService } from '@restaurant/database';
import {
  KitchenOrderStatus,
  Order,
  OrderEvent,
  OrderEventType,
  OrderStatus,
} from '@restaurant/shared-api-types';

import { KITCHEN_ORDER_STATUSES } from '../kitchen.constants';

@Injectable()
export class OrderEventsHandler {
  constructor(private readonly prisma: PrismaService) {}

  async handle(event: OrderEvent): Promise<void> {
    if (
      event.type !== OrderEventType.Created &&
      event.type !== OrderEventType.Updated
    ) {
      return;
    }

    const { order } = event;

    if (isOnBoard(order.status)) {
      await this.save(order, order.status);
    } else {
      await this.prisma.kitchenOrder.deleteMany({
        where: { id: order.id, orderUpdatedAt: { lte: order.updatedAt } },
      });
    }
  }

  private async save(order: Order, status: KitchenOrderStatus): Promise<void> {
    const data = {
      status,
      userName: order.userName,
      items: order.items.map(({ name, quantity }) => ({ name, quantity })),
      createdAt: order.createdAt,
      orderUpdatedAt: order.updatedAt,
    };

    // Two conditional statements instead of read-then-upsert: a stored copy that is newer than
    // the event matches neither, even if another replica writes it meanwhile (a rebalance).
    const { count } = await this.prisma.kitchenOrder.updateMany({
      where: { id: order.id, orderUpdatedAt: { lte: order.updatedAt } },
      data,
    });

    if (count === 0) {
      await this.prisma.kitchenOrder.createMany({
        data: [{ id: order.id, ...data }],
        skipDuplicates: true,
      });
    }
  }
}

function isOnBoard(status: OrderStatus): status is KitchenOrderStatus {
  return (KITCHEN_ORDER_STATUSES as readonly OrderStatus[]).includes(status);
}
