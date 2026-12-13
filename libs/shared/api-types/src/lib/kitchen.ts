import { OrderStatus } from './orders';

export type KitchenOrderStatus =
  | typeof OrderStatus.New
  | typeof OrderStatus.Preparing
  | typeof OrderStatus.Ready;

export interface KitchenOrderItem {
  name: string;
  quantity: number;
}

export interface KitchenOrder {
  id: string;
  status: KitchenOrderStatus;
  userName: string;
  items: KitchenOrderItem[];
  createdAt: string;
  updatedAt: string;
}

export interface AdvanceKitchenOrderRequest {
  from: KitchenOrderStatus;
}
