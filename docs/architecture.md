# Architecture and conventions

## Project structure

```
apps/
  frontend/      Angular: standalone, signals, zoneless, OnPush, Material + CDK, NgRx SignalStore
  backend/       NestJS services, one folder each:
    orders-service/    orders; writes order events into its outbox for Kafka, applies the kitchen's steps
    auth-service/      login, logout, me; signs the JWT cookie
    menu-service/      menu, categories, dishes, discount; writes menu events into its outbox for Kafka
    realtime-gateway/  @Sse() from the events in Kafka, EventBus (in-memory, RxJS); no database
    kitchen-service/   kitchen board API: a copy of the open orders, "advance" commands as kitchen events
libs/
  backend/
    auth/        JwtAuthModule, guards, decorators: JWT verification for every backend service
    outbox/      OutboxModule: transactional outbox and its relay to Kafka
  shared/
    api-types/   API types shared by frontend and backend: DTOs, contracts, event payloads
  database/      Prisma schema, migrations, PrismaService, seed — backend only
docker-compose.yml   PostgreSQL, Kafka (kafka-init creates the topics), kafka-ui
```

```
apps/frontend ──/api/orders──► apps/backend/orders-service
apps/frontend ──SSE /api/events──► apps/backend/realtime-gateway
apps/frontend ──/api/auth────► apps/backend/auth-service
apps/frontend ──/api/menu, /api/discount──► apps/backend/menu-service
apps/frontend ──/api/kitchen──► apps/backend/kitchen-service
apps/backend/orders-service ──POST /internal/order-pricing──► apps/backend/menu-service
apps/backend/menu-service ──menu.outbox → OutboxRelay──► Kafka topic menu.events ──┐
apps/backend/orders-service ──orders.outbox → OutboxRelay──► Kafka topic orders.events ─┴► apps/backend/realtime-gateway (KafkaEvents → EventBus → SSE)
Kafka topic orders.events ──► apps/backend/kitchen-service (copy of the open orders)
apps/backend/kitchen-service ──kitchen.outbox → OutboxRelay──► Kafka topic kitchen.events ──► apps/backend/orders-service (applies the step)
apps/backend/orders-service, apps/backend/auth-service, apps/backend/menu-service ──► libs/backend/auth
apps/frontend ──► libs/shared/api-types ◄── the backend services
apps/backend/orders-service, apps/backend/auth-service, apps/backend/menu-service ──► libs/database ──Prisma Client──► PostgreSQL
```

| Project            | Directory                       | Import path                    |
| ------------------ | ------------------------------- | ------------------------------ |
| `frontend`         | `apps/frontend`                 | —                              |
| `orders-service`   | `apps/backend/orders-service`   | —                              |
| `auth-service`     | `apps/backend/auth-service`     | —                              |
| `menu-service`     | `apps/backend/menu-service`     | —                              |
| `realtime-gateway` | `apps/backend/realtime-gateway` | —                              |
| `kitchen-service`  | `apps/backend/kitchen-service`  | —                              |
| `backend-outbox`   | `libs/backend/outbox`           | `@restaurant/backend-outbox`   |
| `backend-auth`     | `libs/backend/auth`             | `@restaurant/backend-auth`     |
| `shared-api-types` | `libs/shared/api-types`         | `@restaurant/shared-api-types` |
| `database`         | `libs/database`                 | `@restaurant/database`         |

`pnpm start` runs `nx serve frontend`. That task first starts `orders-service:serve`, `auth-service:serve`, `menu-service:serve`, `realtime-gateway:serve` and `kitchen-service:serve`; each builds its app (generating the Prisma Client) and runs `database:prisma-seed`. The seed depends on `prisma-roles` (the services' role passwords), which depends on `prisma-migrate-deploy`, which depends on `postgres-up` (`docker compose up -d --wait`, which also starts Kafka, creates its topics and starts kafka-ui). So one command starts PostgreSQL, applies migrations, seeds the database and only then starts the servers; the price is that Docker is required even for frontend work. Every database target that needs a running database (`prisma-migrate`, `prisma-migrate-deploy`, `prisma-reset`, `prisma-studio`) also depends on `postgres-up`.

## Module boundaries

Project tags are enforced by the `@nx/enforce-module-boundaries` rule in `eslint.config.mjs`:

| Tag              | Projects              | May import                       |
| ---------------- | --------------------- | -------------------------------- |
| `scope:frontend` | `frontend`            | `scope:frontend`, `scope:shared` |
| `scope:backend`  | `backend`, `database` | `scope:backend`, `scope:shared`  |
| `scope:shared`   | `shared-api-types`    | `scope:shared`                   |

The frontend cannot import `@restaurant/database`: lint fails if it does. Prisma models never go into `libs/shared/api-types`, so the frontend depends only on the API contract, not on the database schema.

## Frontend

The layers and thin stores are [ADR-0009](adr/0009-thin-stores-logic-in-services.md); the menu's virtual scroll is [ADR-0010](adr/0010-fixed-height-virtual-scroll-for-the-menu.md).

- **Pure presentational components.** Cards and dialogs take inputs and emit outputs; pages handle the events. This also keeps per-dish UI state (chosen quantities) out of cards that the virtual list reuses.
- **Cart in `localStorage`** (`withStorageSync`), so it survives reloads and a guest can sign in without losing it.
- **One shared event stream, split in layers.** `SseDataAccessService` owns a single lazy `EventSource` with backoff; `LiveResourceFactoryService` implements the snapshot protocol ([ADR-0004](adr/0004-snapshot-plus-buffered-events.md)) once; the menu, orders and kitchen domains pick their own events. More files between the socket and the screen, in exchange for one tested implementation of the protocol.

## Real-time events (SSE)

`GET /api/events` is a Server-Sent Events stream served by realtime-gateway (`apps/backend/realtime-gateway/src/app/events/`):

- `EventBus` is an in-memory RxJS `Subject` in the gateway, fed by `KafkaEvents` (`events/kafka-events/`) from the topics `menu.events` and `orders.events` ([Kafka](#kafka-and-the-transactional-outbox)). The services write their events into their outbox tables in the transaction of the change; nothing reaches the gateway over HTTP.
- Every gateway replica reads every event: each is its own consumer group (`realtime-gateway-<host name>`, the pod name in Kubernetes), starts at the end of the topics and commits no offsets, because clients load a snapshot anyway. So the gateway can run several replicas. A replica that has just started (or rejoins its group after a crash) gets no events for a few seconds, until Kafka assigns it the partitions; a client connected to it then sees an event late only on its next reconnect.
- Clients receive the events of one Kafka key in the order they were written. All menu events share the key `menu` (one partition), and the outbox relay sends rows in `id` order, so combined with foreign keys (a dish needs a committed category; a category with dishes can't be deleted) `menu.category.upserted` arrives before the dishes of that category, and `menu.dish.deleted` before `menu.category.deleted`. Order events are keyed by the order id, so one order's events stay in order. When one request changes several entities, write parents before children.
- The delay from a commit to the browser is up to about a second: the relay looks for new rows every second.
- At least once: the gateway drops a repeated `eventId` per topic (it remembers the last 1000), so a batch the relay sends again after a crash does not reach clients twice.
- Events are not stored: a client gets only events published while it is connected. So a client opens the stream first and buffers events, then loads the snapshot (`GET /api/menu`, `GET /api/orders`), then applies the buffer on top; it repeats this after every reconnect. On the frontend `LiveResourceFactoryService` (`shared/domain/sse`) does this for `MenuDomainService.streamMenu()`, `OrdersDomainService.streamOrders()` and `KitchenDomainService.streamBoard()`; all of them share one connection, which `SseDataAccessService` opens for the first subscriber and closes after the last one. Events carry no version, so this order is what keeps an older snapshot from overwriting a newer event. The kitchen board is the exception: its snapshot comes from kitchen-service's copy (`GET /api/kitchen/orders`), which can lag behind the order events, so each board order carries the order's `updatedAt` and the later state wins (`KitchenStoreService`). A step on the board answers 202 without a body; the card moves when `order.updated` arrives, and if it has not after 10 s the board reloads.
- Event payloads are the `ServerEvent` union in `libs/shared/api-types/src/lib/events.ts`, discriminated by `type`; the type names live in the `MenuEventType` enum (`menu.category.upserted`, `menu.dish.deleted`, …), so code never spells them as strings. Each is sent as the `data` of a default `message` event, so the client needs one `onmessage` handler. `*.upserted` events carry the full entity, not a diff.
- Every 20 s the stream sends an SSE comment (`: heartbeat`), which `EventSource` ignores. It keeps idle connections from being dropped by proxies; the Angular dev proxy passes the stream through without buffering.
- On shutdown `EventBus` completes, which ends open streams, and the gateway is created with `forceCloseConnections`, so `app.close()` doesn't wait for keep-alive sockets of connected clients.
- `menu.*` events come from the admin menu endpoints in menu-service (`apps/backend/menu-service/src/app/menu/categories/`, `dishes/`) and go to every client. `order.*` events come from `apps/backend/orders-service/src/app/orders/` and go only to the order's owner and to admins. `EventsService` does this filtering with a `switch` over every event type, so a new type does not compile until it is handled; the stream reads the auth cookie once on connect, which is why clients reconnect after login and logout.

## Kafka and the transactional outbox

Stage B of [microservices.md](microservices.md#stage-b-kafka): menu and order events go to Kafka, each service through its own transactional outbox, and the realtime gateway reads them for SSE ([real-time events](#real-time-events-sse)).

- **Writing.** menu-service changes a category or a dish and creates a `MenuOutboxEvent` with the same transaction client (`tx.menuOutboxEvent.create({ data: menuOutboxEvent(event) })`, `menu-events.ts`) inside the same `prisma.$transaction`, so the row in `menu.outbox` and the change are committed together or not at all. orders-service does the same with `OrderOutboxEvent` (`orders.outbox`, `orders-events.ts`) when it creates an order and on every status change, the admin's and the kitchen's. kitchen-service writes `KitchenOutboxEvent` (`kitchen.outbox`, `kitchen-events.ts`) when an admin advances an order on the kitchen board.
- **Relaying.** `OutboxRelay` runs in the service (`OutboxModule.forRoot({ schema, clientId, table })`, where `table` picks the service's outbox model, e.g. `(db) => db.menuOutboxEvent`; the relay works through the `OutboxTable` interface that every such model fits, with Prisma calls and no SQL except the advisory lock). Every second, in one transaction, it takes `pg_try_advisory_xact_lock` on the table name, reads up to 100 unsent rows in `id` order, sends them with an idempotent producer (`acks` all) and sets `sentAt`. The lock lets one replica relay at a time, so events leave in order; a full batch is followed by the next one right away. Sent rows are deleted after a day.
- **Messages.** Topics `menu.events`, `orders.events` and `kitchen.events` (3 partitions each; the dead-letter topics 1 each; created by `kafka-init` in `docker-compose.yml`; broker auto-creation is off). The key is `menu` for every menu event (`MENU_EVENTS_KEY` in `menu-events.ts`: one partition keeps the order between a category and its dishes) and the order id for order events, so one key's events stay in one partition and in order; the value is the `ServerEvent` JSON; headers `eventId` (the outbox row id), `type`, `occurredAt`. Topic names are `KafkaTopic` in `libs/shared/api-types/src/lib/internal.ts`.
- **Consuming.** Each service has its own consumer, written for its topic. The gateway (`KafkaEvents`): a group per replica, from the end of `SSE_TOPICS` (`menu.events`, `orders.events`), nothing committed, repeated `eventId`s dropped. kitchen-service (`OrderEventsConsumer`, `kitchen/order-events/`) reads `orders.events`, orders-service (`KitchenEventsConsumer`, `kitchen-events/`) reads `kitchen.events`: one group per service, so replicas split the partitions, messages handled one by one; it starts from the committed offset (the earliest for a new group) and commits a message only after the handler finished. A failing handler gets the same message again, uncommitted, after 1 s, 2 s, 4 s … up to 30 s, without limit: the partition waits out a database restart or failover instead of dead-lettering what it reads meanwhile (a warning on the first failure, a log line on recovery). Only a value that is not JSON is sent to `<service>.dlq` (`kitchen-service.dlq`, `orders-service.dlq`) and committed, so one bad message does not block its partition. If even the dead-letter send fails, nothing is committed and the consumer reconnects, so the message comes again. Handlers are idempotent: kitchen-service ignores an order event older than its copy (`orderUpdatedAt`), orders-service applies `kitchen.order.advanced { from, to }` only while the order is still in `from`.
- **Guarantees.** At least once: a crash between the send and the commit sends the batch again, so consumers must deduplicate by `eventId` (the gateway does). While Kafka is down the service keeps working; the relay logs one warning per outage and sends the waiting rows when Kafka is back. Without `KAFKA_BROKERS` the relay does not start and rows wait in the table.
- **Prod.** One Strimzi-managed KRaft node in the cluster (`deploy/k8s/11-kafka.yaml`, operator from `deploy/helm/strimzi-values.yaml`); the services reach it at `restaurant-kafka-bootstrap:9092`, plain text inside the cluster. The topics are `KafkaTopic` resources (the topic operator creates them), like `kafka-init` locally. One node means no replication: a restart of the broker pauses the relays, and they catch up afterwards.
- **Client.** `@platformatic/kafka`: pure JavaScript, so the images keep `--no-optional` (its native CRC32 is optional, with a WASM fallback). It is ESM-only; the CommonJS bundles load it through `require()` of ES modules, which Node 22.12+ supports.

## Environment variables

| File           | In git  | Purpose                                                                                                          |
| -------------- | ------- | ---------------------------------------------------------------------------------------------------------------- |
| `.env.example` | yes     | Template: every variable with local development defaults, no secrets                                             |
| `.env`         | ignored | Your local copy; read by docker compose, Nx (automatically for every task), Prisma CLI and NestJS `ConfigModule` |

- When you add a variable, add it to `.env.example` too.
- Real secrets never go into files in the repository. Deployed environments get their variables from the platform (Docker, CI secrets), not from `.env` files; `ConfigModule` reads `.env` only if it exists.
- The Postgres image applies `POSTGRES_*` only when it initializes an empty volume. After changing them, update `DATABASE_URL` and recreate the volume (`docker compose down -v` deletes all database data).
- Each service has its own port variable (`ORDERS_SERVICE_PORT`, `AUTH_SERVICE_PORT`, …), never `PORT`: Nx passes `.env` to every task, so the Angular dev server would pick up `PORT` as well.

## Prisma

- Run the Prisma CLI only through `pnpm db:*` (that is, through Nx), not as `prisma ...` directly. Prisma 7 does not read `.env` on its own: `prisma.config.ts` takes `DATABASE_URL` from the environment, and Nx provides it.
- `pnpm db:seed` runs `libs/database/src/seed/seed.ts` (data in `users.ts`, `menu.ts` and `orders.ts` next to it). It upserts the local users, creates the menu only when the database has no categories (so admin changes are kept), and resets six demo orders to their seeded statuses and times on every run, so the orders page starts with every status. Each reset also writes an `order.updated` event into `orders.outbox` in the same transaction, so kitchen-service puts the open ones on the kitchen board, as it does for real orders (orders-service's relay sends them once it runs). It is safe to re-run. For a clean start run `pnpm db:reset` (drops all data and reapplies migrations; Prisma 7 does not seed automatically), then `pnpm db:seed`.
- Migrations generated by Prisma are never edited by hand. Workflow: change `schema.prisma` → `pnpm db:migrate --name <change>` → commit the schema with the generated migration. Things Prisma cannot model (CHECK constraints, grants) go into a separate migration created empty with `pnpm db:migrate --create-only --name <change>`, written by hand, starting with a `-- Hand-written` comment, and committed separately. Editing an already applied migration changes its checksum and breaks `migrate dev` for everyone who applied it.
- Database roles: migrations, the seed and Prisma Studio connect as the owner (`DATABASE_URL`). Every service connects as its own role (`auth_service`, `menu_service`, `orders_service`, URL in `<SERVICE>_DATABASE_URL`, passed to `DatabaseModule.forRoot`) with `SELECT`, `INSERT`, `UPDATE`, `DELETE` on its own schema only; reading another schema fails with `permission denied`. The roles and grants come from the hand-written migration `service_db_roles` (`ALTER DEFAULT PRIVILEGES` covers tables of later migrations); roles exist on the whole server, so it creates them only if missing (the shadow database of `migrate dev` runs it again). Passwords are not in git: `libs/database/scripts/set-role-passwords.mjs` sets them from `*_SERVICE_DB_PASSWORD` after the migrations (`pnpm db:roles`, part of `pnpm start`; the migrate image does the same).
- Sequences: an autoincrement column (`BIGSERIAL`, like `menu.outbox.id`) takes its default from a sequence, and rights on a sequence are separate from rights on its table. The hand-written migration `service_roles_use_sequences` grants each role `USAGE` (`nextval` only) on the sequences of its schema, including future ones through `ALTER DEFAULT PRIVILEGES`; it was applied before the first table with a sequence.
- Partial indexes come from `schema.prisma` (`@@index([id], where: { sentAt: null })`, preview feature `partialIndexes`), not from hand-written SQL: Prisma would drop an index it does not know.
- Schema conventions: every model has `@@map` to a plural snake_case table (`users`, `order_items`) and `@@schema` to the Postgres schema of the service that owns it: `auth` (`users`), `menu` (`categories`, `dishes`, `outbox`), `orders` (`orders`, `order_items`, `outbox`); enums too. Only `_prisma_migrations` stays in `public`. A service reads and writes only its own schema; relations (foreign keys) exist only inside one schema, ids across schemas are plain columns (see [microservices.md](microservices.md#data-ownership)).
- Moving a table between schemas: Prisma would drop and re-create it, so the move is a hand-written migration (`ALTER TABLE ... SET SCHEMA`) created empty and applied **before** `@@schema` changes in `schema.prisma`; then `pnpm db:migrate` must answer `Already in sync`.
- A new required column on a table with data: expand → backfill → contract, three migrations: generated (nullable column), hand-written (`UPDATE`), generated (`NOT NULL`). Example: `orders.userName`.
- The `prisma-generate` target sets its own mock `DATABASE_URL` (in `libs/database/project.json`). Generation never connects to the database, but `env('DATABASE_URL')` requires the variable to be set. With the mock, generation works without `.env`: in `postinstall` before `pnpm env:init`, in CI and in Docker builds.

## pnpm workspaces and Angular

pnpm is the package manager. `pnpm-workspace.yaml` lists `apps/*` and `libs/*`, and dependencies between projects use `workspace:*`.

The TypeScript setup is integrated: `tsconfig.base.json` with `paths`, no TS project references. Angular does not support Nx's full "TS solution setup" (workspaces + project references), and the `@nx/angular` generators refuse to run with it (see angular/angular#37276).

### Where to declare dependencies

Single-version policy: all third-party packages (Angular, NestJS, Prisma, tooling) are declared only in the root `package.json`. Each package has one version, and `@angular/core` is not duplicated in isolated `node_modules`. Project `package.json` files contain only `name`, `private` and `workspace:*` links to other projects.

Nx generates `dist/<app>/package.json` for deployment itself: it finds external dependencies from imports in the code (including transitively through libraries) and takes versions from the root.

The exception is a package Nx cannot see in imports. Declare it in the `package.json` of the project that uses it, with the same version as in the root; when upgrading it, change the version in both places. Without such an entry the package would be missing from `dist/apps/backend/<service>/package.json`, and the service would crash on startup in a Docker image. Currently there are two:

- `@prisma/client` in `libs/database/package.json`. It is imported by the generated Prisma Client, and `src/generated` is git-ignored, so Nx does not analyze it.
- `tslib` in the `package.json` of every app. `importHelpers` in `tsconfig.base.json` makes the compiler emit `require("tslib")` for helpers such as `__decorate` and `__metadata`; the import exists only in the compiled code.

### Deploy output

`pnpm nx run <app>:prepare-deploy` (for each backend service) turns `dist/apps/backend/<service>` into a folder that installs outside the monorepo with `pnpm install --prod --frozen-lockfile`. After `build` (which writes `main.js`, `package.json` and a lockfile), it:

1. Removes `workspace:*` dependencies from `package.json` (`tools/scripts/strip-workspace-deps.mjs`). Webpack bundles the workspace libraries into `main.js` through `paths`, and outside the monorepo pnpm cannot resolve `workspace:*`.
2. Runs `pnpm install --lockfile-only` there, which brings the lockfile in line with the edited `package.json` and keeps the resolved versions.

The image installs this output with `pnpm install --prod --frozen-lockfile --no-optional`. pnpm links an optional peer whenever any project in the workspace has it, even as a dev dependency, so the root lockfile ties `prisma` (the CLI with Studio and React) and `typescript` to `@prisma/client`, and the pruned lockfile keeps that link. `--no-optional` leaves them out (about 280 MB of `node_modules`, unused at runtime), together with every other optional dependency and optional peer. Alternatives that were tried: a `readPackage` hook in `.pnpmfile.cjs` is precise but the lockfile records its checksum, so the hook has to ship into the image; `autoInstallPeers: false` needs `--fix-lockfile`; `overrides` with `"-"` does not apply to peers. If the backend ever needs a package that ships native binaries as `optionalDependencies` (`sharp`, `bcrypt` prebuilds and the like), revisit `--no-optional`.

Nx's own `prune`, `prune-lockfile` and `copy-workspace-modules` targets (added by the Nest generator) are not used. They are built for the TS solution setup, where every project declares its own dependencies and libraries stay separate packages at runtime: `prune-lockfile` rewrites `dist/apps/backend/<service>/package.json` from `apps/<app>/package.json`, which here holds only `workspace:*` links, and drops every third-party dependency.
