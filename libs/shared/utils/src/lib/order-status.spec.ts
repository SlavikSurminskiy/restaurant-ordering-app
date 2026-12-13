import { OrderStatus } from '@restaurant/shared-api-types';

import { nextOrderStatus } from './order-status';

describe(nextOrderStatus.name, () => {
  it.each([
    [OrderStatus.New, OrderStatus.Preparing],
    [OrderStatus.Preparing, OrderStatus.Ready],
    [OrderStatus.Ready, OrderStatus.Completed],
    [OrderStatus.Completed, null],
    [OrderStatus.Cancelled, null],
  ])('should move %s on to %s', (status, next) => {
    expect(nextOrderStatus(status)).toBe(next);
  });
});
