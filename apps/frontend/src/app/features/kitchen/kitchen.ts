import { inject, signal, computed, Component, DestroyRef } from '@angular/core';
import { HttpStatusCode } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar } from '@angular/material/snack-bar';
import { timer } from 'rxjs';

import {
  KitchenDomainService,
  KitchenOrderDomainModel,
  KitchenOrderStatusDomainModel,
} from '@restaurant/frontend/domain/kitchen';
import { ApiError, errorMessage } from '@restaurant/frontend/core/http';

import { LoadStatus } from '../menu/menu-store/menu-store.enums';

import { KitchenCard } from './kitchen-card/kitchen-card';
import { PENDING_TIMEOUT_MS } from './kitchen.constants';
import { KitchenService } from './kitchen.service';
import { KitchenStore } from './kitchen-store/kitchen.store';
import { KitchenStoreService } from './kitchen-store/kitchen-store.service';

@Component({
  selector: 'app-kitchen',
  imports: [MatProgressBarModule, KitchenCard],
  templateUrl: './kitchen.html',
  styleUrl: './kitchen.scss',
  providers: [KitchenStore, KitchenStoreService, KitchenService],
})
export class Kitchen {
  readonly #snackBar = inject(MatSnackBar);
  readonly #destroyRef = inject(DestroyRef);
  readonly #kitchenService = inject(KitchenService);
  readonly #kitchenDomainService = inject(KitchenDomainService);

  protected readonly store = inject(KitchenStore);

  protected readonly LoadStatus = LoadStatus;

  protected readonly columns = computed(() =>
    this.#kitchenService.buildColumns(this.store.kitchenOrderEntities()),
  );

  /** Order id → the status it was moved from; pending while it still has it. */
  readonly #pending = signal<
    ReadonlyMap<string, KitchenOrderStatusDomainModel>
  >(new Map());

  protected isPending(order: KitchenOrderDomainModel): boolean {
    return this.#pending().get(order.id) === order.status;
  }

  protected advance(order: KitchenOrderDomainModel): void {
    this.#setPending(order.id, order.status);

    this.#kitchenDomainService.advanceOrder(order).subscribe({
      complete: () => this.#waitForMove(order),
      error: (error: unknown) => {
        this.#setPending(order.id, null);
        this.#snackBar.open(errorMessage(error), 'Close', { duration: 5000 });

        if (
          error instanceof ApiError &&
          error.status === HttpStatusCode.Conflict
        ) {
          this.store.reloadBoard();
        }
      },
    });
  }

  #waitForMove(order: KitchenOrderDomainModel): void {
    timer(PENDING_TIMEOUT_MS)
      .pipe(takeUntilDestroyed(this.#destroyRef))
      .subscribe(() => {
        const stillPending = this.#pending().get(order.id) === order.status;
        const current = this.store.kitchenOrderEntityMap()[order.id];

        this.#setPending(order.id, null);

        if (stillPending && current?.status === order.status) {
          this.store.reloadBoard();
        }
      });
  }

  #setPending(id: string, status: KitchenOrderStatusDomainModel | null): void {
    this.#pending.update((pending) => {
      const next = new Map(pending);

      if (status) {
        next.set(id, status);
      } else {
        next.delete(id);
      }

      return next;
    });
  }
}
