import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { EventPublisher } from '@restaurant/backend-events';
import {
  isPrismaError,
  PrismaErrorCode,
  PrismaService,
} from '@restaurant/database';
import {
  Category,
  MenuEvent,
  MenuEventType,
  CreateCategoryRequest,
  UpdateCategoryRequest,
} from '@restaurant/shared-api-types';

import { menuOutboxEvent } from '../menu-events';
import { CATEGORY_SELECT } from '../menu.constants';

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventPublisher,
  ) {}

  async create(request: CreateCategoryRequest): Promise<Category> {
    const category = await this.prisma.$transaction(async (tx) => {
      const category = await tx.category.create({
        data: request,
        select: CATEGORY_SELECT,
      });
      await tx.menuOutboxEvent.create({
        data: menuOutboxEvent(upserted(category)),
      });

      return category;
    });

    await this.events.publish(upserted(category));

    return category;
  }

  async update(id: string, patch: UpdateCategoryRequest): Promise<Category> {
    let category: Category;

    try {
      category = await this.prisma.$transaction(async (tx) => {
        const category = await tx.category.update({
          where: { id },
          data: patch,
          select: CATEGORY_SELECT,
        });
        await tx.menuOutboxEvent.create({
          data: menuOutboxEvent(upserted(category)),
        });

        return category;
      });
    } catch (error) {
      if (isPrismaError(error, PrismaErrorCode.RecordNotFound)) {
        throw new NotFoundException('Category not found.');
      }

      throw error;
    }

    await this.events.publish(upserted(category));

    return category;
  }

  async delete(id: string): Promise<void> {
    const event: MenuEvent = {
      type: MenuEventType.CategoryDeleted,
      categoryId: id,
    };

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.category.delete({ where: { id } });
        await tx.menuOutboxEvent.create({ data: menuOutboxEvent(event) });
      });
    } catch (error) {
      if (isPrismaError(error, PrismaErrorCode.RecordNotFound)) {
        throw new NotFoundException('Category not found.');
      }

      if (isPrismaError(error, PrismaErrorCode.ForeignKeyViolation)) {
        throw new ConflictException(
          'The category has dishes. Delete or move them first.',
        );
      }

      throw error;
    }

    await this.events.publish(event);
  }
}

function upserted(category: Category): MenuEvent {
  return { type: MenuEventType.CategoryUpserted, category };
}
