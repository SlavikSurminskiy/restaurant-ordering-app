import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtAuthModule } from '@restaurant/backend-auth';
import { OutboxModule } from '@restaurant/backend-outbox';
import { DatabaseModule } from '@restaurant/database';

import { HealthModule } from './health/health.module';
import { KitchenEventsModule } from './kitchen-events/kitchen-events.module';
import { OrdersModule } from './orders/orders.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true }),
    DatabaseModule.forRoot('ORDERS_SERVICE_DATABASE_URL'),
    JwtAuthModule,
    OutboxModule.forRoot({
      schema: 'orders',
      clientId: 'orders-service',
      table: (db) => db.orderOutboxEvent,
    }),
    HealthModule,
    OrdersModule,
    KitchenEventsModule,
  ],
})
export class AppModule {}
