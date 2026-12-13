// Service-to-service contracts. These paths are outside the public `/api` prefix, so neither
// the Ingress nor the frontend's proxies route them from the browser.
import { Dish } from './menu';
import { Money } from './money';
import { OrderStatus } from './orders';

/**
 * Kafka topics (created by kafka-init in docker-compose.yml and as KafkaTopic resources in
 * deploy/k8s/11-kafka.yaml). The value of a message is an event as JSON: a `ServerEvent` on
 * `menu.events` and `orders.events`, a `KitchenEvent` on `kitchen.events`. The key is `menu` for
 * every menu event (one partition, so they stay in order) or the order id; the headers are
 * `eventId`, `type` and `occurredAt`.
 */
export const KafkaTopic = {
  MenuEvents: 'menu.events',
  OrderEvents: 'orders.events',
  KitchenEvents: 'kitchen.events',
} as const;

export type KafkaTopic = (typeof KafkaTopic)[keyof typeof KafkaTopic];

export const KitchenEventType = {
  OrderAdvanced: 'kitchen.order.advanced',
} as const;

export type KitchenEventType =
  (typeof KitchenEventType)[keyof typeof KitchenEventType];

export interface KitchenOrderAdvancedEvent {
  type: typeof KitchenEventType.OrderAdvanced;
  orderId: string;
  from: OrderStatus;
  to: OrderStatus;
}

/** On `kitchen.events`; internal, never sent to SSE clients. */
export type KitchenEvent = KitchenOrderAdvancedEvent;

/** `POST` on menu-service: prices, availability and the discount for an order being placed. */
export const INTERNAL_ORDER_PRICING_PATH = 'internal/order-pricing';

export interface OrderPricingRequest {
  dishIds: string[];
}

/** What orders needs from a dish: the price to check and the name to copy into the order. */
export type PricedDish = Pick<
  Dish,
  'id' | 'name' | 'price' | 'isOpenPrice' | 'available'
>;

export interface OrderPricingResponse {
  /** Only dishes that exist; a missing id means the dish was removed. */
  dishes: PricedDish[];
  discount: Money;
}
