# Nx monorepo with shared contracts

Angular and the NestJS services live in one Nx repository with `libs/shared/api-types` (request, response and event types) and `libs/shared/utils` (logic both sides run, such as `calculateTotals` for the cart and the server). A change to a contract breaks both sides at compile time instead of at runtime.

## Consequences

- Nx and the integrated TS setup are extra tooling to learn.
- Module boundaries are enforced with `scope:*` tags, so the frontend never imports Prisma models and depends only on the API contract.
