import { Injectable, Logger } from '@nestjs/common';

import { KitchenEvent, KitchenEventType } from '@restaurant/shared-api-types';

import { OrdersService } from '../orders/orders.service';

@Injectable()
export class KitchenEventsHandler {
  readonly #logger = new Logger(KitchenEventsHandler.name);

  constructor(private readonly orders: OrdersService) {}

  async handle(event: KitchenEvent): Promise<void> {
    if (event.type !== KitchenEventType.OrderAdvanced) {
      return;
    }

    const { orderId, from, to } = event;
    const order = await this.orders.applyKitchenStep(orderId, { from, to });

    if (!order) {
      this.#logger.log(
        `Kitchen step ${from} -> ${to} of order ${orderId} not applied: not a single step, or the order is missing or no longer in ${from}.`,
      );
    }
  }
}
