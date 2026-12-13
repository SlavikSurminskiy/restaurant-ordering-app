import { PrismaPg } from '@prisma/adapter-pg';

import type {
  KafkaTopic,
  Order,
  OrderUpdatedEvent,
} from '@restaurant/shared-api-types';

import { Prisma, PrismaClient } from '../generated/prisma/client';

import { menu } from './menu';
import { orders } from './orders';
import { users } from './users';
import { hashPassword } from '../lib/password';

// Run via `pnpm db:seed`: Nx loads .env and `prisma db seed` passes it on.
const connectionString = process.env['DATABASE_URL'];
if (!connectionString) {
  throw new Error('DATABASE_URL is not set (run via `pnpm db:seed`)');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

async function seedUsers(): Promise<void> {
  for (const { email, name, password, role } of users) {
    const passwordHash = await hashPassword(password);
    await prisma.user.upsert({
      where: { email },
      update: { name, passwordHash, role },
      create: { email, name, passwordHash, role },
    });
  }
}

async function seedMenu(): Promise<boolean> {
  if ((await prisma.category.count()) > 0) {
    return false;
  }

  // The menu is ordered by createdAt, and now() is the same for the whole
  // transaction, so each row gets its own millisecond in seed order.
  const startedAt = Date.now();
  let position = 0;
  const nextCreatedAt = () => new Date(startedAt + position++);

  await prisma.$transaction(async (tx) => {
    for (const category of menu) {
      const { id: categoryId } = await tx.category.create({
        data: { name: category.name, createdAt: nextCreatedAt() },
      });
      await tx.dish.createMany({
        data: category.dishes.map((dish) => ({
          categoryId,
          name: dish.name,
          description: dish.description,
          photoUrl: dish.photo
            ? `/dishes/${category.slug}/${dish.photo}.jpg`
            : null,
          price: dish.price,
          isOpenPrice: dish.price === null,
          available: dish.available ?? true,
          createdAt: nextCreatedAt(),
        })),
      });
    }
  });

  return true;
}

function orderDiscount(): number {
  const discount = Number(process.env['ORDER_DISCOUNT'] ?? 0);

  return Number.isInteger(discount) && discount > 0 ? discount : 0;
}

/** The topic orders-service's outbox relay sends the seed's events to. */
const ORDER_EVENTS_TOPIC = 'orders.events' satisfies KafkaTopic;

/**
 * Like `ORDER_INCLUDE` and `toOrder` in orders-service (orders.constants.ts,
 * orders.mapper.ts): a change to the `Order` event there belongs here too.
 */
const ORDER_ITEMS = { items: { orderBy: { name: 'asc' } } } as const;

type SeedOrderRecord = Prisma.OrderGetPayload<{ include: typeof ORDER_ITEMS }>;

function toOrder(record: SeedOrderRecord): Order {
  return {
    id: record.id,
    userId: record.userId,
    userName: record.userName,
    status: record.status,
    items: record.items.map(({ id, dishId, name, unitPrice, quantity }) => ({
      id,
      dishId,
      name,
      unitPrice,
      quantity,
    })),
    subtotal: record.subtotal,
    discount: record.discount,
    total: record.total,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/**
 * Puts the demo orders back to their seeded status and time on every run, so
 * the orders page starts with every status. Each reset also writes an
 * `order.updated` event into orders-service's outbox, in the same transaction,
 * so kitchen-service puts the open ones on its board (and drops the others)
 * as it does for real orders.
 */
async function seedOrders(): Promise<void> {
  const now = Date.now();
  const discount = orderDiscount();

  for (const order of orders) {
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: order.userEmail },
    });
    const items = await Promise.all(
      order.items.map(async ({ dish: name, quantity }) => {
        const dish = await prisma.dish.findFirstOrThrow({ where: { name } });

        if (dish.price === null) {
          throw new Error(`Seed order dish ${name} has no fixed price`);
        }

        return { dishId: dish.id, name, unitPrice: dish.price, quantity };
      }),
    );
    const subtotal = items.reduce(
      (sum, { unitPrice, quantity }) => sum + unitPrice * quantity,
      0,
    );
    const applied = Math.min(discount, subtotal);
    const data = {
      status: order.status,
      subtotal,
      discount: applied,
      total: subtotal - applied,
      createdAt: new Date(now - order.minutesAgo * 60_000),
    };

    await prisma.$transaction(async (tx) => {
      const record = await tx.order.upsert({
        where: {
          userId_idempotencyKey: {
            userId: user.id,
            idempotencyKey: order.idempotencyKey,
          },
        },
        update: { ...data, items: { deleteMany: {}, create: items } },
        create: {
          ...data,
          userId: user.id,
          userName: user.name,
          idempotencyKey: order.idempotencyKey,
          items: { create: items },
        },
        include: ORDER_ITEMS,
      });
      const event: OrderUpdatedEvent = {
        type: 'order.updated',
        order: toOrder(record),
      };

      await tx.orderOutboxEvent.create({
        data: {
          topic: ORDER_EVENTS_TOPIC,
          key: record.id,
          type: event.type,
          // Plain JSON; the interfaces have no index signature, hence the cast.
          payload: event as unknown as Prisma.InputJsonValue,
        },
      });
    });
  }
}

async function main(): Promise<void> {
  await seedUsers();

  const menuSeeded = await seedMenu();
  await seedOrders();

  console.log(
    `Seed finished: ${users.length} users, menu ${menuSeeded ? 'created' : 'already present, left unchanged'}, ${orders.length} demo orders reset.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
