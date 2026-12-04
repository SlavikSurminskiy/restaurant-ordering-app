import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';

import {
  isPrismaError,
  PrismaErrorCode,
  PrismaService,
} from '@restaurant/database';
import {
  Dish,
  MenuEvent,
  MenuEventType,
  CreateDishRequest,
  UpdateDishRequest,
} from '@restaurant/shared-api-types';

import { menuOutboxEvent } from '../menu-events';
import { DISH_SELECT } from '../menu.constants';

@Injectable()
export class DishesService {
  constructor(private readonly prisma: PrismaService) {}

  create(request: CreateDishRequest): Promise<Dish> {
    return this.prisma.$transaction(async (tx) => {
      const dish = await tx.dish.create({
        data: request,
        select: DISH_SELECT,
      });
      await tx.menuOutboxEvent.create({
        data: menuOutboxEvent(upserted(dish)),
      });

      return dish;
    });
  }

  async update(id: string, patch: UpdateDishRequest): Promise<Dish> {
    const current = await this.prisma.dish.findUnique({
      where: { id },
      select: { price: true, isOpenPrice: true },
    });

    if (!current) {
      throw new NotFoundException('Dish not found.');
    }

    // A concurrent change can still break the rule; the CHECK constraint is the last guard.
    assertPriceMatchesOpenPrice({ ...current, ...patch });

    let dish: Dish;

    try {
      dish = await this.prisma.$transaction(async (tx) => {
        const dish = await tx.dish.update({
          where: { id },
          data: patch,
          select: DISH_SELECT,
        });
        await tx.menuOutboxEvent.create({
          data: menuOutboxEvent(upserted(dish)),
        });

        return dish;
      });
    } catch (error) {
      throw toHttpError(error);
    }

    return dish;
  }

  async delete(id: string): Promise<void> {
    const event: MenuEvent = { type: MenuEventType.DishDeleted, dishId: id };

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.dish.delete({ where: { id } });
        await tx.menuOutboxEvent.create({ data: menuOutboxEvent(event) });
      });
    } catch (error) {
      throw toHttpError(error);
    }
  }
}

function upserted(dish: Dish): MenuEvent {
  return { type: MenuEventType.DishUpserted, dish };
}

/** The rule behind the `dishes_price_open_price_check` constraint, with a clear 400 instead of a 500. */
function assertPriceMatchesOpenPrice(
  dish: Pick<Dish, 'price' | 'isOpenPrice'>,
): void {
  if (dish.isOpenPrice && dish.price !== null) {
    throw new BadRequestException('An open-price dish must have price null.');
  }

  if (!dish.isOpenPrice && dish.price === null) {
    throw new BadRequestException(
      'price is required unless isOpenPrice is true.',
    );
  }
}

function toHttpError(error: unknown): unknown {
  return isPrismaError(error, PrismaErrorCode.RecordNotFound)
    ? new NotFoundException('Dish not found.')
    : error;
}
