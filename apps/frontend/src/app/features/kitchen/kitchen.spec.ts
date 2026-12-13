import { HttpStatusCode } from '@angular/common/http';
import { computed, signal, WritableSignal } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { render } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { NEVER, of, throwError } from 'rxjs';
import type { Mock, Mocked } from 'vitest';
import { vi } from 'vitest';

import { OrderStatus } from '@restaurant/shared-api-types';
import {
  KitchenDomainService,
  KitchenOrderDomainModel,
} from '@restaurant/frontend/domain/kitchen';
import { ApiError } from '@restaurant/frontend/core/http';

import { LoadStatus } from '../menu/menu-store/menu-store.enums';

import { Kitchen } from './kitchen';
import { PENDING_TIMEOUT_MS } from './kitchen.constants';
import { KitchenStore } from './kitchen-store/kitchen.store';
import { KitchenStoreService } from './kitchen-store/kitchen-store.service';

describe(Kitchen.name, () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('should show a loading bar until the board is loaded', async () => {
    const spies = Arrange.createSpies();
    spies.kitchenStoreMock.status.set(LoadStatus.Loading);
    const { renderResult } = await Arrange.setup(spies);

    expect(
      renderResult.getByRole('progressbar', {
        name: 'Loading the kitchen board',
      }),
    ).toBeTruthy();
  });

  it('should explain a failed load', async () => {
    const spies = Arrange.createSpies();
    spies.kitchenStoreMock.status.set(LoadStatus.Error);
    spies.kitchenStoreMock.error.set('The server is having trouble.');
    const { renderResult } = await Arrange.setup(spies);

    expect(renderResult.getByRole('alert').textContent).toContain(
      'The server is having trouble.',
    );
  });

  it('should show the three columns of the board', async () => {
    const { renderResult } = await Arrange.setup();

    expect(renderResult.getByRole('heading', { name: /^New/ })).toBeTruthy();
    expect(
      renderResult.getByRole('heading', { name: /^Preparing/ }),
    ).toBeTruthy();
    expect(renderResult.getByRole('heading', { name: /^Ready/ })).toBeTruthy();
  });

  it('should say when a column has no orders', async () => {
    const spies = Arrange.createSpies();
    spies.kitchenStoreMock.kitchenOrderEntities.set([]);
    const { renderResult } = await Arrange.setup(spies);

    expect(renderResult.getAllByText('No orders')).toHaveLength(3);
  });

  it('should show an order in the column of its status', async () => {
    const spies = Arrange.createSpies();
    spies.kitchenStoreMock.kitchenOrderEntities.set([
      Arrange.createOrder({ status: OrderStatus.Preparing }),
    ]);
    const { renderResult } = await Arrange.setup(spies);

    expect(renderResult.getAllByText('No orders')).toHaveLength(2);
    expect(
      renderResult.getByRole('button', { name: 'Mark as ready' }),
    ).toBeTruthy();
  });

  it('should advance an order and block its button while it keeps its status', async () => {
    const user = Arrange.setupUser();
    const spies = Arrange.createSpies();
    const { renderResult } = await Arrange.setup(spies);
    const advance = renderResult.getByRole('button', {
      name: 'Start preparing',
    });

    await user.click(advance);

    expect(spies.kitchenDomainServiceMock.advanceOrder).toHaveBeenCalledWith(
      Arrange.createOrder(),
    );
    expect(advance.hasAttribute('disabled')).toBe(true);
  });

  it('should explain a step the server refused and enable the button again', async () => {
    const user = Arrange.setupUser();
    const spies = Arrange.createSpies();
    spies.kitchenDomainServiceMock.advanceOrder.mockReturnValue(
      throwError(() => new Error('Failed')),
    );
    const { renderResult } = await Arrange.setup(spies);
    const advance = renderResult.getByRole('button', {
      name: 'Start preparing',
    });

    await user.click(advance);

    expect(spies.snackBarMock.open).toHaveBeenCalledWith(
      'Something went wrong. Please try again.',
      'Close',
      { duration: 5000 },
    );
    expect(advance.hasAttribute('disabled')).toBe(false);
  });

  it('should reload the board when the step conflicts with the order', async () => {
    const user = Arrange.setupUser();
    const spies = Arrange.createSpies();
    spies.kitchenDomainServiceMock.advanceOrder.mockReturnValue(
      throwError(
        () =>
          new ApiError(
            HttpStatusCode.Conflict,
            'The data changed meanwhile. Please review and try again.',
          ),
      ),
    );
    const { renderResult } = await Arrange.setup(spies);

    await user.click(
      renderResult.getByRole('button', { name: 'Start preparing' }),
    );

    expect(spies.kitchenStoreMock.reloadBoard).toHaveBeenCalledOnce();
  });

  it('should not reload the board for another failed step', async () => {
    const user = Arrange.setupUser();
    const spies = Arrange.createSpies();
    spies.kitchenDomainServiceMock.advanceOrder.mockReturnValue(
      throwError(
        () =>
          new ApiError(
            HttpStatusCode.ServiceUnavailable,
            'The server is having trouble.',
          ),
      ),
    );
    const { renderResult } = await Arrange.setup(spies);

    await user.click(
      renderResult.getByRole('button', { name: 'Start preparing' }),
    );

    expect(spies.kitchenStoreMock.reloadBoard).not.toHaveBeenCalled();
  });

  it('should keep waiting while the step is still being sent', async () => {
    vi.useFakeTimers();
    const user = Arrange.setupUser({ advanceTimers: vi.advanceTimersByTime });
    const spies = Arrange.createSpies();
    spies.kitchenDomainServiceMock.advanceOrder.mockReturnValue(NEVER);
    const { renderResult } = await Arrange.setup(spies);

    await user.click(
      renderResult.getByRole('button', { name: 'Start preparing' }),
    );
    await vi.advanceTimersByTimeAsync(PENDING_TIMEOUT_MS);

    expect(spies.kitchenStoreMock.reloadBoard).not.toHaveBeenCalled();
  });

  it('should reload the board when the order does not move in time', async () => {
    vi.useFakeTimers();
    const user = Arrange.setupUser({ advanceTimers: vi.advanceTimersByTime });
    const spies = Arrange.createSpies();
    const { renderResult } = await Arrange.setup(spies);
    const advance = renderResult.getByRole('button', {
      name: 'Start preparing',
    });

    await user.click(advance);
    await vi.advanceTimersByTimeAsync(PENDING_TIMEOUT_MS);
    renderResult.detectChanges();

    expect(spies.kitchenStoreMock.reloadBoard).toHaveBeenCalledOnce();
    expect(advance.hasAttribute('disabled')).toBe(false);
  });

  it('should not reload the board when the order moved in time', async () => {
    vi.useFakeTimers();
    const user = Arrange.setupUser({ advanceTimers: vi.advanceTimersByTime });
    const spies = Arrange.createSpies();
    const { renderResult } = await Arrange.setup(spies);

    await user.click(
      renderResult.getByRole('button', { name: 'Start preparing' }),
    );
    spies.kitchenStoreMock.kitchenOrderEntities.set([
      Arrange.createOrder({ status: OrderStatus.Preparing }),
    ]);
    await vi.advanceTimersByTimeAsync(PENDING_TIMEOUT_MS);

    expect(spies.kitchenStoreMock.reloadBoard).not.toHaveBeenCalled();
  });
});

interface Spies {
  kitchenStoreMock: {
    status: WritableSignal<LoadStatus>;
    error: WritableSignal<string | null>;
    kitchenOrderEntities: WritableSignal<KitchenOrderDomainModel[]>;
    kitchenOrderEntityMap: ReturnType<
      typeof computed<Record<string, KitchenOrderDomainModel>>
    >;
    reloadBoard: Mock;
  };
  kitchenDomainServiceMock: Mocked<Pick<KitchenDomainService, 'advanceOrder'>>;
  snackBarMock: { open: Mock };
}

const Arrange = {
  async setup(spies?: Spies) {
    const { kitchenStoreMock, kitchenDomainServiceMock, snackBarMock } =
      spies ?? Arrange.createSpies();

    const renderResult = await render(Kitchen, {
      providers: [
        { provide: KitchenDomainService, useValue: kitchenDomainServiceMock },
        { provide: MatSnackBar, useValue: snackBarMock },
      ],
      componentProviders: [
        { provide: KitchenStore, useValue: kitchenStoreMock },
        { provide: KitchenStoreService, useValue: {} },
      ],
    });

    return { renderResult };
  },

  setupUser(options: Parameters<typeof userEvent.setup>[0] = {}) {
    return userEvent.setup(options);
  },

  createSpies(): Spies {
    const kitchenOrderEntities = signal([Arrange.createOrder()]);

    return {
      kitchenStoreMock: {
        status: signal<LoadStatus>(LoadStatus.Loaded),
        error: signal<string | null>(null),
        kitchenOrderEntities,
        kitchenOrderEntityMap: computed(() =>
          Object.fromEntries(
            kitchenOrderEntities().map((order) => [order.id, order]),
          ),
        ),
        reloadBoard: vi.fn(),
      },
      kitchenDomainServiceMock: {
        advanceOrder: vi.fn().mockReturnValue(of(undefined)),
      } satisfies Mocked<Pick<KitchenDomainService, 'advanceOrder'>>,
      snackBarMock: { open: vi.fn() },
    };
  },

  createOrder(
    order: Partial<KitchenOrderDomainModel> = {},
  ): KitchenOrderDomainModel {
    return {
      id: 'o-1234567-abcd',
      status: OrderStatus.New,
      userName: 'Customer',
      items: [{ name: 'Chicken Caesar', quantity: 2 }],
      createdAt: '2026-10-25T10:00:00.000Z',
      updatedAt: '2026-10-25T10:00:00.000Z',
      ...order,
    };
  },
};
