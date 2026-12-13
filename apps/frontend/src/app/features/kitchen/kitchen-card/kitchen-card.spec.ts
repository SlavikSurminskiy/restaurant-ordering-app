import { render } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import { vi } from 'vitest';

import { OrderStatus } from '@restaurant/shared-api-types';
import { KitchenOrderDomainModel } from '@restaurant/frontend/domain/kitchen';

import { KitchenCard } from './kitchen-card';

describe(KitchenCard.name, () => {
  it('should show the order with its customer and items', async () => {
    const { renderResult } = await Arrange.setup(Arrange.createOrder());

    const text = renderResult.container.textContent;

    expect(
      renderResult.getByRole('heading', { name: 'Order o-1234567-abcd' }),
    ).toBeTruthy();
    expect(text).toContain('Customer');
    expect(text).toContain('2 × Chicken Caesar');
  });

  it.each([
    [OrderStatus.New, 'Start preparing'],
    [OrderStatus.Preparing, 'Mark as ready'],
    [OrderStatus.Ready, 'Complete'],
  ])('should offer the step of a %s order: %s', async (status, label) => {
    const { renderResult } = await Arrange.setup(Arrange.createOrder(status));

    expect(renderResult.getByRole('button', { name: label })).toBeTruthy();
  });

  it('should report a click on the step', async () => {
    const user = Arrange.setupUser();
    const spies = Arrange.createSpies();
    const { renderResult } = await Arrange.setup(
      Arrange.createOrder(),
      {},
      spies,
    );

    await user.click(
      renderResult.getByRole('button', { name: 'Start preparing' }),
    );

    expect(spies.advance).toHaveBeenCalledOnce();
  });

  it('should block the step while the order is pending', async () => {
    const { renderResult } = await Arrange.setup(Arrange.createOrder(), {
      isPending: true,
    });

    expect(
      renderResult
        .getByRole('button', { name: 'Start preparing' })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it('should allow the step while the order is not pending', async () => {
    const { renderResult } = await Arrange.setup(Arrange.createOrder());

    expect(
      renderResult
        .getByRole('button', { name: 'Start preparing' })
        .hasAttribute('disabled'),
    ).toBe(false);
  });
});

interface Spies {
  advance: Mock;
}

const Arrange = {
  async setup(
    order: KitchenOrderDomainModel,
    inputs: { isPending?: boolean } = {},
    spies?: Spies,
  ) {
    const renderResult = await render(KitchenCard, {
      inputs: { order, ...inputs },
      on: spies ?? Arrange.createSpies(),
    });

    return { renderResult };
  },

  setupUser() {
    return userEvent.setup();
  },

  createSpies(): Spies {
    return { advance: vi.fn() };
  },

  createOrder(
    status: KitchenOrderDomainModel['status'] = OrderStatus.New,
  ): KitchenOrderDomainModel {
    return {
      id: 'o-1234567-abcd',
      status,
      userName: 'Customer',
      items: [{ name: 'Chicken Caesar', quantity: 2 }],
      createdAt: '2026-10-25T10:00:00.000Z',
      updatedAt: '2026-10-25T10:00:00.000Z',
    };
  },
};
