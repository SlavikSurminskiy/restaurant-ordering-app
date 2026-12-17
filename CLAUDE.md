# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Restaurant ordering app: Nx 24 monorepo, Angular 22 frontend, NestJS 11 backend services, PostgreSQL 18 via Prisma 7, pnpm 11. Human-facing docs: `README.md` (overview, how to run), `docs/development.md` (commands, config, troubleshooting), `docs/architecture.md` (conventions), `docs/decisions.md` (decisions and trade-offs), `docs/production-readiness.md` (simplifications, roadmap), `docs/deployment.md` (deployment plan: containers, Kubernetes, OpenTelemetry), `docs/microservices.md` (plan: service split, then Kafka). Keep them in sync with changes.

## Commands

```bash
pnpm install                 # postinstall also runs prisma generate
pnpm env:init                # create .env from .env.example (never overwrites)
pnpm start                   # docker Postgres + Kafka → migrate deploy → seed → orders-service (3000) + auth-service (3001) + menu-service (3002) + realtime-gateway (3003) + kitchen-service (3004) → frontend (4200)

pnpm build | pnpm test | pnpm lint      # run-many over all projects
pnpm format | pnpm format:check
pnpm nx <target> <project>              # projects: frontend, orders-service, auth-service, menu-service, realtime-gateway, kitchen-service, backend-auth, backend-outbox, database, shared-api-types, shared-utils

pnpm db:generate | db:migrate | db:deploy | db:roles | db:reset | db:seed | db:studio
```

Single tests (verified syntax):

```bash
pnpm nx test frontend --include=apps/frontend/src/app/features/home/home.spec.ts   # Angular unit-test builder
pnpm nx test orders-service health.controller                                    # vitest file filter
pnpm nx test orders-service --testNamePattern="ping fails"                       # vitest test-name filter
```

Add `--skip-nx-cache` when you need a real re-run; Nx caches build/lint/test.

## Architecture

```
apps/frontend            Angular SPA; /api/auth → auth-service, /api/menu and /api/discount → menu-service, /api/events → realtime-gateway, /api/orders → orders-service, /api/kitchen → kitchen-service (apps/frontend/proxy.conf.mjs; in deployments Traefik routes by path, nginx serves only static files)
apps/backend/<service>   NestJS services (stage A of docs/microservices.md), each with global prefix /api:
  orders-service         orders (the rest of the old monolith); applies the kitchen's steps from kitchen.events
  auth-service           login, logout, me; the only service that signs the JWT
  menu-service           menu, categories, dishes, discount; writes menu.* events into its outbox for Kafka
  realtime-gateway       SSE (GET /api/events) from an in-memory EventBus fed by a Kafka consumer (KafkaEvents); no database
  kitchen-service        kitchen board API (admin): its copy of the open orders from orders.events; "advance" commands go to kitchen.events via its outbox
libs/backend/auth        @restaurant/backend-auth — JwtAuthModule, guards, decorators, cookie verification for every backend service
libs/backend/outbox      @restaurant/backend-outbox — OutboxModule.forRoot({ schema, clientId, table }): OutboxRelay sends the rows of the service's outbox table to Kafka (KAFKA_BROKERS)
libs/shared/api-types    @restaurant/shared-api-types — API contracts used by both apps
libs/shared/utils        @restaurant/shared-utils — logic both apps share (e.g. `calculateTotals`)
libs/database            @restaurant/database — Prisma schema/migrations, seed (`src/seed`), PrismaService (backend services only)
```

- **Module boundaries** are enforced by `@nx/enforce-module-boundaries` (`eslint.config.mjs`) via tags: `scope:frontend` and `scope:backend` may only import their own scope plus `scope:shared`. Every new project needs a `scope:*` tag. Prisma models must never leak into `shared-api-types`; the frontend depends only on API contracts.
- **Startup chain**: `frontend:serve` depends on `orders-service:serve`, `auth-service:serve`, `menu-service:serve`, `realtime-gateway:serve` and `kitchen-service:serve`, each of which depends on its own build (→ `^prisma-generate`) and `database:prisma-seed` (→ `prisma-roles` → `prisma-migrate-deploy` → `postgres-up`, i.e. `docker compose up -d --wait`, which also starts Kafka, kafka-init and kafka-ui). All `database:prisma-*` targets that need a DB depend on `postgres-up`; the seed is idempotent, so it runs on every start. All servers report readiness to Nx through `NX_READY_SIGNAL_SOCKET` in their `main.ts` (`readyWhen: signal`), and only then the frontend dev server starts. `pnpm start` passes `--parallel=8`: every continuous server holds a task slot for its whole life, and with more servers than slots (default 3) Nx starts the frontend before all of them are ready.
- **Backend wiring**: `ConfigModule` is global and reads `.env` if present; `DatabaseModule.forRoot('<SERVICE>_DATABASE_URL')` is global and exports `PrismaService` (extends `PrismaClient` with the `PrismaPg` driver adapter). `GET /api/health` returns `HealthResponse` from shared-api-types. In realtime-gateway `EventsModule` holds `EventBus` (in-memory RxJS), fed by `KafkaEvents` (one consumer group per replica, from the end of the topics, dedup by `eventId`); `GET /api/events` streams `ServerEvent` (shared-api-types) over SSE with a comment heartbeat — see `docs/architecture.md`. The service-to-service route `POST /internal/order-pricing` on menu-service (`INTERNAL_ORDER_PRICING_PATH` in shared-api-types) is excluded from the `/api` prefix, so no proxy routes it from outside; its URL comes from `MENU_SERVICE_URL`.
- **Frontend conventions**: standalone components, zoneless, signals; feature pages live in `src/app/features/<name>/` and are lazy-loaded from `app.routes.ts`. Material theme is defined in `src/styles.scss` with `mat.theme`. Tests use `@testing-library/angular` plus `HttpTestingController`.
- **Generators**: `nx.json` sets defaults (scss, OnPush, vitest). Prefer `pnpm nx g ...` and `@nx/workspace:move` for renames; a new backend service goes into `apps/backend/<name>`. After a move, fix relative paths in the project's `vitest.config.mts` (cache and coverage dirs), the output path in `webpack.config.js` (keep it equal to the `dist` path in `project.json`), the paths in its `Dockerfile`, `images.yml` and `docker-compose.prod.yml`, and `workspace:*` deps in apps' `package.json`, which the generator does not update.

## Non-obvious constraints

- **TS setup is integrated** (`tsconfig.base.json` `paths`, no project references). Angular does not support Nx's TS solution setup; don't add a root `tsconfig.json` with `references`, or the Angular generators stop working. Exception: the frontend's own aliases (`@restaurant/frontend/{core,data-access,domain}/*`, `@restaurant/frontend/ui`, each pointing to an `index.ts`) live in `apps/frontend/tsconfig.json`, which repeats `@restaurant/shared-api-types` because `paths` replaces the base ones. In `tsconfig.base.json` they would break `@nx/enforce-module-boundaries` (a project may not import itself through an alias). Use them instead of `../` imports into `core/` and `shared/`; inside one aliased folder imports stay relative.
- **Dependencies**: single-version policy. Third-party packages go only into the root `package.json`; project `package.json` files hold only `workspace:*` links. Exceptions, declared with the same version as root because Nx cannot see them in imports and would otherwise drop them from `dist/apps/backend/<service>/package.json`: `@prisma/client` in `libs/database/package.json` (only the git-ignored generated client imports it) and `tslib` in every app's `package.json` (`importHelpers` emits `require("tslib")` in compiled code).
- **Deploy output**: `<app>:prepare-deploy` for every backend service (build → strip `workspace:*` deps with `tools/scripts/strip-workspace-deps.mjs` → `pnpm install --lockfile-only`) makes `dist/apps/backend/<service>` installable outside the monorepo; the image installs it with `--prod --frozen-lockfile --no-optional`, which drops the optional peers `prisma`/`typescript` that pnpm links to `@prisma/client` (and every other optional dependency — revisit if a native-binary package is added). Don't bring back Nx's `prune`/`prune-lockfile`/`copy-workspace-modules`: they assume the TS solution setup and drop all third-party deps here (see `docs/architecture.md`).
- **Env loading**: Nx loads the root `.env` into every task. Prisma 7 does not read `.env` itself, so run the Prisma CLI only via `pnpm db:*` / `nx run database:*`, never `prisma ...` directly. `prisma-generate` sets a mock `DATABASE_URL` in `libs/database/project.json` so generation works without `.env` (postinstall, CI).
- **`<SERVICE>_PORT`, not `PORT`** (`ORDERS_SERVICE_PORT`, `AUTH_SERVICE_PORT`, …): Nx passes `.env` to all tasks and the Angular dev server would also pick up `PORT`.
- **Prisma client** is generated to `libs/database/src/generated` (git-ignored, excluded from lint/prettier). `moduleFormat = "cjs"` in `schema.prisma` is required: the backend services are bundled as CommonJS by webpack, and `esm` breaks the build.
- **Schemas**: each model and enum has `@@schema` of its owning service (`auth`, `menu`, `orders`); no relations across schemas, ids only. Each service connects as its own database role (`<SERVICE>_DATABASE_URL`) with data access to its schema only; `DATABASE_URL` is the owner, for migrations, the seed and Studio. The `service_db_roles` migration creates the roles and grants, `libs/database/scripts/set-role-passwords.mjs` sets passwords from `*_SERVICE_DB_PASSWORD`. Moving a table between schemas is a hand-written `SET SCHEMA` migration applied before the `@@schema` change (see `docs/architecture.md`).
- **Migrations**: never edit a Prisma-generated `migration.sql`. Schema change → `pnpm db:migrate --name <x>` → commit. CHECK constraints and other SQL Prisma can't model go into a separate `--create-only` migration and a separate commit (see `docs/architecture.md`). `prisma migrate reset` refuses to run under Claude Code without explicit user consent.
- **Kafka / outbox**: menu-service, orders-service and kitchen-service write every event with `tx.menuOutboxEvent.create({ data: menuOutboxEvent(event) })` / `tx.orderOutboxEvent.create(...)` / `tx.kitchenOutboxEvent.create(...)` inside the change's `prisma.$transaction`; the gateway, kitchen-service (`orders.events`) and orders-service (`kitchen.events`) read the topics, each with its own consumer (the gateway: `KafkaEvents`; kitchen-service: `OrderEventsConsumer`; orders-service: `KitchenEventsConsumer`, both a shared group, commit after handling, retries without limit, non-JSON to `<service>.dlq`); nothing goes over HTTP. A new topic needs `kafka-init`, `11-kafka.yaml` and `KafkaTopic`; the gateway reads only `SSE_TOPICS` (`kafka-events.constants.ts`). Every menu event has the key `menu` (one partition, so the order between categories and dishes holds); order events are keyed by the order id. Topics come from `kafka-init` in `docker-compose.yml` (auto-creation is off) and `KafkaTopic` in shared-api-types. `@platformatic/kafka` is ESM-only and loaded through `require()` of ESM (Node 22.12+). Without `KAFKA_BROKERS` the relays do not start and SSE gets no events. In prod Kafka is one Strimzi node (`deploy/k8s/11-kafka.yaml`, topics as `KafkaTopic`s there; operator from `deploy/helm/strimzi-values.yaml`). An autoincrement column needs the sequence grant from `service_roles_use_sequences` (already covers future sequences).
- **New env variables** must also be added to `.env.example`; `.env` and `.env.*` are git-ignored.
- `orders-service:serve` opens the Node inspector on 9229, `auth-service:serve` on 9230, `menu-service:serve` on 9231, `realtime-gateway:serve` on 9232, `kitchen-service:serve` on 9233. Leftover dev servers can hold ports 3000–3004/4200/9229–9233 after a run.

## Agent skills

### Issue tracker

GitHub Issues of this repo, through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, each label named as the role (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` at the root, new decisions as ADRs in `docs/adr/`; older decisions stay in `docs/decisions.md`. See `docs/agents/domain.md`.
