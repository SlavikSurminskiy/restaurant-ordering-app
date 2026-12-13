import { inject, Service } from '@angular/core';
import { filter, map, Observable, Subject } from 'rxjs';

import type {
  Order,
  OrderEvent,
  OrderStatus,
  ServerEvent,
} from '@restaurant/shared-api-types';
import { KitchenDataAccessService } from '@restaurant/frontend/data-access/kitchen';
import { SseDataAccessService } from '@restaurant/frontend/data-access/sse';
import { LiveResourceFactoryService } from '@restaurant/frontend/domain/sse';

import {
  ORDER_EVENT_TYPES,
  KITCHEN_ORDER_STATUSES,
} from './kitchen-domain.constants';
import {
  KitchenBoardEvent,
  KitchenBoardEventKind,
  KitchenOrderDomainModel,
  KitchenBoardStreamUpdate,
  KitchenOrderStatusDomainModel,
} from './kitchen-domain.models';

@Service()
export class KitchenDomainService {
  #kitchenDataAccess = inject(KitchenDataAccessService);
  #sseDataAccess = inject(SseDataAccessService);
  #liveResourceFactory = inject(LiveResourceFactoryService);
  #reloadRequests = new Subject<void>();

  streamBoard(): Observable<KitchenBoardStreamUpdate> {
    return this.#liveResourceFactory.create({
      loadSnapshot: () => this.#kitchenDataAccess.getOrders(),
      events$: this.#sseDataAccess.serverEvents().pipe(
        filter((event) => this.#isOrderEvent(event)),
        map(({ order }) => this.#toBoardEvent(order)),
      ),
      reload$: this.#reloadRequests,
    });
  }

  reloadBoard(): void {
    this.#reloadRequests.next();
  }

  advanceOrder(order: KitchenOrderDomainModel): Observable<void> {
    return this.#kitchenDataAccess.advanceOrder(order.id, {
      from: order.status,
    });
  }

  #toBoardEvent(order: Order): KitchenBoardEvent {
    if (!this.#isOnBoard(order.status)) {
      return {
        kind: KitchenBoardEventKind.Remove,
        id: order.id,
        updatedAt: order.updatedAt,
      };
    }

    return {
      kind: KitchenBoardEventKind.Upsert,
      order: {
        id: order.id,
        status: order.status,
        userName: order.userName,
        items: order.items.map(({ name, quantity }) => ({ name, quantity })),
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
      },
    };
  }

  #isOnBoard(status: OrderStatus): status is KitchenOrderStatusDomainModel {
    return (KITCHEN_ORDER_STATUSES as readonly OrderStatus[]).includes(status);
  }

  #isOrderEvent(event: ServerEvent): event is OrderEvent {
    return ORDER_EVENT_TYPES.includes(event.type);
  }
}
