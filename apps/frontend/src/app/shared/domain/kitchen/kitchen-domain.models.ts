import type {
  KitchenOrder,
  KitchenOrderStatus,
} from '@restaurant/shared-api-types';
import { LiveResourceUpdate } from '@restaurant/frontend/domain/sse';

export type KitchenOrderDomainModel = KitchenOrder;

export type KitchenOrderStatusDomainModel = KitchenOrderStatus;

export const KitchenBoardEventKind = {
  /** The order is open: put it on the board or move it to its column. */
  Upsert: 'upsert',
  /** The order is completed or cancelled: take it off the board. */
  Remove: 'remove',
} as const;

export type KitchenBoardEventKind =
  (typeof KitchenBoardEventKind)[keyof typeof KitchenBoardEventKind];

export type KitchenBoardEvent =
  | {
      kind: typeof KitchenBoardEventKind.Upsert;
      order: KitchenOrderDomainModel;
    }
  | {
      kind: typeof KitchenBoardEventKind.Remove;
      id: string;
      updatedAt: string;
    };

export type KitchenBoardStreamUpdate = LiveResourceUpdate<
  KitchenOrderDomainModel[],
  KitchenBoardEvent
>;
