import { HttpStatus } from '@nestjs/common';
import { GUARDS_METADATA, HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { Mocked } from 'vitest';
import { vi } from 'vitest';

import { JwtAuthGuard, Roles, RolesGuard } from '@restaurant/backend-auth';
import { OrderStatus, UserRole } from '@restaurant/shared-api-types';

import { KitchenController } from './kitchen.controller';
import { KitchenService } from './kitchen.service';

describe(KitchenController.name, () => {
  it('should be open to admins only', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, KitchenController)).toEqual([
      JwtAuthGuard,
      RolesGuard,
    ]);
    expect(new Reflector().get(Roles, KitchenController)).toEqual([
      UserRole.Admin,
    ]);
  });

  it('should list the orders on the board', async () => {
    const spies = Arrange.createSpies();
    const controller = await Arrange.setup(spies);

    await controller.list();

    expect(spies.kitchenServiceMock.list).toHaveBeenCalled();
  });

  it('should advance an order from the given status and answer 202', async () => {
    const spies = Arrange.createSpies();
    const controller = await Arrange.setup(spies);

    await controller.advance('o-1', { from: OrderStatus.New });

    expect(spies.kitchenServiceMock.advance).toHaveBeenCalledWith(
      'o-1',
      OrderStatus.New,
    );
    expect(
      Reflect.getMetadata(
        HTTP_CODE_METADATA,
        KitchenController.prototype.advance,
      ),
    ).toBe(HttpStatus.ACCEPTED);
  });
});

interface Spies {
  kitchenServiceMock: Mocked<Pick<KitchenService, 'list' | 'advance'>>;
}

const Arrange = {
  async setup(spies: Spies) {
    const moduleRef = await Test.createTestingModule({
      controllers: [KitchenController],
      providers: [
        { provide: KitchenService, useValue: spies.kitchenServiceMock },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    return moduleRef.get(KitchenController);
  },

  createSpies(): Spies {
    return {
      kitchenServiceMock: {
        list: vi.fn().mockResolvedValue([]),
        advance: vi.fn().mockResolvedValue(undefined),
      } satisfies Mocked<Pick<KitchenService, 'list' | 'advance'>>,
    };
  },
};
