import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { JwtAuthModule } from '@restaurant/backend-auth';
import { OutboxModule } from '@restaurant/backend-outbox';
import { DatabaseModule } from '@restaurant/database';

import { HealthModule } from './health/health.module';
import { KitchenModule } from './kitchen/kitchen.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true }),
    DatabaseModule.forRoot('KITCHEN_SERVICE_DATABASE_URL'),
    JwtAuthModule,
    OutboxModule.forRoot({
      schema: 'kitchen',
      clientId: 'kitchen-service',
      table: (db) => db.kitchenOutboxEvent,
    }),
    HealthModule,
    KitchenModule,
  ],
})
export class AppModule {}
