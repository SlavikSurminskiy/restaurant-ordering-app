import {
  KitchenOrderDomainModel,
  KitchenOrderStatusDomainModel,
} from '@restaurant/frontend/domain/kitchen';

export interface KitchenColumnModel {
  status: KitchenOrderStatusDomainModel;
  title: string;
  orders: KitchenOrderDomainModel[];
}
