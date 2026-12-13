import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';

import { OrderStatus } from '@restaurant/shared-api-types';

import { KitchenOrder } from './kitchen-data-access.models';
import { KitchenDataAccessService } from './kitchen-data-access.service';

describe(KitchenDataAccessService.name, () => {
  it('getOrders should get the orders on the board', () => {
    const { service, httpMock } = Arrange.setup();
    const next = vi.fn();

    service.getOrders().subscribe(next);

    const req = httpMock.expectOne('/api/kitchen/orders');
    req.flush([Arrange.createOrder()]);

    expect(req.request.method).toBe('GET');
    expect(next).toHaveBeenCalledWith([Arrange.createOrder()]);
  });

  it('advanceOrder should post the status the order is moved from', () => {
    const { service, httpMock } = Arrange.setup();
    const complete = vi.fn();

    service
      .advanceOrder('o-1', { from: OrderStatus.New })
      .subscribe({ complete });

    const req = httpMock.expectOne('/api/kitchen/orders/o-1/advance');
    req.flush(null, { status: 202, statusText: 'Accepted' });

    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ from: OrderStatus.New });
    expect(complete).toHaveBeenCalledOnce();
  });
});

const Arrange = {
  setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    return {
      service: TestBed.inject(KitchenDataAccessService),
      httpMock: TestBed.inject(HttpTestingController),
    };
  },

  createOrder(): KitchenOrder {
    return {
      id: 'o-1',
      status: OrderStatus.New,
      userName: 'Customer',
      items: [{ name: 'Chicken Caesar', quantity: 2 }],
      createdAt: '2026-12-14T10:00:00.000Z',
      updatedAt: '2026-12-14T10:00:00.000Z',
    };
  },
};
