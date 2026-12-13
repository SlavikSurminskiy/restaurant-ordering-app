import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '@restaurant/database';
import {
  KitchenEventType,
  KitchenOrder,
  KitchenOrderStatus,
} from '@restaurant/shared-api-types';
import { nextOrderStatus } from '@restaurant/shared-utils';

import { kitchenOutboxEvent } from './kitchen-events';
import { KITCHEN_ORDER_SELECT } from './kitchen.constants';
import { toKitchenOrder } from './kitchen.mapper';

@Injectable()
export class KitchenService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<KitchenOrder[]> {
    const records = await this.prisma.kitchenOrder.findMany({
      select: KITCHEN_ORDER_SELECT,
      orderBy: { createdAt: 'asc' },
    });

    return records.map(toKitchenOrder);
  }

  advance(id: string, from: KitchenOrderStatus): Promise<void> {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.kitchenOrder.findUnique({
        where: { id },
        select: { status: true },
      });

      if (!order) {
        throw new NotFoundException('Order not found.');
      }

      // `to` is null only after a final status, which a copy never has.
      const to = nextOrderStatus(from);

      if (order.status !== from || !to) {
        throw new ConflictException(`The order is no longer ${from}.`);
      }

      await tx.kitchenOutboxEvent.create({
        data: kitchenOutboxEvent({
          type: KitchenEventType.OrderAdvanced,
          orderId: id,
          from,
          to,
        }),
      });
    });
  }
}
