import { inject, Service } from '@angular/core';
import { HttpClient } from '@angular/common/http';

import {
  KitchenOrder,
  AdvanceKitchenOrderRequest,
} from './kitchen-data-access.models';

@Service()
export class KitchenDataAccessService {
  #http = inject(HttpClient);

  getOrders() {
    return this.#http.get<KitchenOrder[]>('/api/kitchen/orders');
  }

  advanceOrder(id: string, request: AdvanceKitchenOrderRequest) {
    return this.#http.post<void>(`/api/kitchen/orders/${id}/advance`, request);
  }
}
