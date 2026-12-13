-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "kitchen";

-- CreateEnum
CREATE TYPE "kitchen"."KitchenOrderStatus" AS ENUM ('NEW', 'PREPARING', 'READY');

-- CreateTable
CREATE TABLE "kitchen"."outbox" (
    "id" BIGSERIAL NOT NULL,
    "topic" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kitchen"."orders" (
    "id" UUID NOT NULL,
    "status" "kitchen"."KitchenOrderStatus" NOT NULL,
    "userName" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "orderUpdatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "outbox_id_idx" ON "kitchen"."outbox"("id") WHERE ("sentAt" IS NULL);

-- CreateIndex
CREATE INDEX "orders_createdAt_idx" ON "kitchen"."orders"("createdAt");
