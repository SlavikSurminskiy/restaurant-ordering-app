import { Component, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';

import { KitchenOrderDomainModel } from '@restaurant/frontend/domain/kitchen';

import { KITCHEN_ACTIONS } from '../kitchen.constants';

@Component({
  selector: 'app-kitchen-card',
  imports: [DatePipe, MatButtonModule],
  templateUrl: './kitchen-card.html',
  styleUrl: './kitchen-card.scss',
})
export class KitchenCard {
  readonly order = input.required<KitchenOrderDomainModel>();
  /** Waiting for the order to move after the kitchen accepted the step. */
  readonly isPending = input(false);

  readonly advance = output<void>();

  protected readonly KITCHEN_ACTIONS = KITCHEN_ACTIONS;
}
