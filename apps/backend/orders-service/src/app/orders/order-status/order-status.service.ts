import { Injectable } from '@nestjs/common';

import { OrderStatus } from '@restaurant/shared-api-types';
import {
  nextOrderStatus,
  ORDER_STATUS_SEQUENCE,
} from '@restaurant/shared-utils';

export interface StatusChange {
  from: OrderStatus;
  to: OrderStatus;
}

@Injectable()
export class OrderStatusService {
  next(status: OrderStatus): OrderStatus | null {
    return nextOrderStatus(status);
  }

  /** An admin may move an order forward (skipping steps) or cancel it, until it is final. */
  canChange({ from, to }: StatusChange): boolean {
    if (this.next(from) === null) {
      return false;
    }

    return (
      to === OrderStatus.Cancelled ||
      ORDER_STATUS_SEQUENCE.indexOf(to) > ORDER_STATUS_SEQUENCE.indexOf(from)
    );
  }
}
