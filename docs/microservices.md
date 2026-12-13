# Microservices

A plan in progress: stage A has split the monolith into `auth-service`, `menu-service`, `realtime-gateway` and `orders-service`, each owning a Postgres schema and connecting as its own database role. Stage B has started: menu-service and orders-service write their events into outboxes that a relay sends to Kafka (locally; nothing consumes them yet). The goal is practice with a service split and with Kafka, not a need of the app: one NestJS backend is the right size for it. The split follows the **strangler fig** pattern: services are cut out of the monolith one at a time, and the app keeps working after every PR.

Two stages, in this order on purpose:

- **A. Split with synchronous HTTP.** The services exist and talk over HTTP; the problems of that (lost events, cascading failures, no fan-out to replicas) show up for real.
- **B. Kafka.** Events replace the HTTP calls exactly where stage A hurts; the order-status worker and several replicas become possible.

## Today

Before the split, `apps/backend` modules: `auth`, `menu` (categories, dishes), `discount`, `orders` (conflicts, status, status timer), `events` (SSE and the in-memory `EventBus`), `health`. One Prisma schema in `libs/database`.

Links across future service boundaries:

| Link                      | Kind                                                                        |
| ------------------------- | --------------------------------------------------------------------------- |
| `Order.userId → User`     | foreign key, `Restrict`                                                     |
| `OrderItem.dishId → Dish` | foreign key, `SetNull`; name and price are already copied into the item     |
| order 409 check → dishes  | prices and availability read in the same transaction that creates the order |
| `EventBus.publish`        | called from `categories.service`, `dishes.service`, `orders.service`        |

## Stage A: target

```
browser ──► Traefik Ingress (routing by path)
              ├─ /              → frontend (nginx, static files only)
              ├─ /api/auth      → auth-service        ─┐
              ├─ /api/menu      → menu-service        ─┤ HTTP POST /internal/events
              ├─ /api/discount  → menu-service         │
              ├─ /api/orders    → orders-service ──────┤
              │                     └─ HTTP GET menu-service (prices, availability)
              └─ /api/events    → realtime-gateway  ◄──┘   (SSE to browsers)

One Postgres instance: schemas auth | menu | orders, one database user per service
```

| Service            | Takes from the monolith                                               | Data                                     |
| ------------------ | --------------------------------------------------------------------- | ---------------------------------------- |
| `auth-service`     | login, logout, me; issues the JWT cookie                              | schema `auth`: `users`                   |
| `menu-service`     | categories, dishes, discount; publishes `menu.*`                      | schema `menu`: `categories`, `dishes`    |
| `orders-service`   | orders, 409 conflicts; until PR 8b also the status timer              | schema `orders`: `orders`, `order_items` |
| `realtime-gateway` | `GET /api/events` (SSE) with the "own orders / admin sees all" filter | none                                     |

Shared code in Nx:

- `libs/backend/auth`: JWT guards and decorators. Every service checks the JWT itself with the shared `JWT_SECRET`; only `auth-service` issues it.
- `libs/shared/api-types`: public contracts as now, plus contracts of the internal calls and events.
- **Chosen:** one `schema.prisma` in `libs/database` with `@@schema` per model and one migration history; the services share the generated client, and the boundary is kept by the database roles: a service can only read and write its own schema. The alternative, a Prisma schema per service (`libs/<service>/database`, own migrations and client), separates them fully but needs one migrate job per service; revisit if a service moves to its own database.

### Data ownership

Each service owns its tables: only it reads and writes them, the others get the data through its API (stage A) or its events (stage B).

| Option                                 | Isolation                                      | On Always Free                                                 | Choice   |
| -------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------- | -------- |
| One database, shared tables            | none; services integrate through tables        | free                                                           | no       |
| **One instance, a schema per service** | a service's DB user is granted only its schema | free: same pod and volume                                      | **yes**  |
| One instance, a `DATABASE` per service | stricter, no cross joins possible at all       | free, but moving data needs dump/restore                       | possible |
| A Postgres per service                 | independent versions, backups, failures        | not possible: each OCI volume is at least 50 GB, 50 GB is left | no       |

The shared instance is a conscious compromise: shared resources and one point of failure, not shared data.

### Decisions to make in stage A

1. **Foreign keys across services.** **Done:** `Order.userId` and `OrderItem.dishId` are plain UUIDs; the code, not the database, keeps them valid (`userId` comes from the JWT, `dishId` is checked by `order-pricing`). A deleted dish leaves a dangling `dishId` (before: `SetNull`); clean it up by event in stage B or accept it. The buyer's name is a snapshot: auth-service puts a `name` claim into the JWT, orders-service copies it into `orders.userName` like the item names, so listing orders reads no other schema. Tokens issued before the claim are rejected (401), and the user logs in again.
2. **409 check without one transaction.** `orders-service` asks `menu-service` over HTTP, and a price can change between the check and the insert. **Chosen:** the window is accepted; the price the menu confirmed during the request is what the order keeps.
3. **Synchronous `orders → menu` call.** **Chosen:** `MenuClient` calls `POST /internal/order-pricing` with a 3 s timeout and no retries; any failure is `503`, and the checkout retries with the same `Idempotency-Key`. One service's failure becomes another's.
4. **Events over HTTP.** `menu-service` and `orders-service` `POST /internal/events` to the gateway: when the gateway is down, the event is lost; with two gateway replicas, only one gets it. Stage B fixes both (**replaced** by Kafka in PR 7). **Chosen for stage A:** `EventPublisher` (`libs/backend/events`) awaits the POST, logs a failure and does not throw. A lost event costs nothing while the gateway is down, because its SSE clients reconnect and reload the snapshot; the gateway runs one replica with `strategy: Recreate`, so all clients reconnect together.
5. **Routing.** `/api/*` moves from the frontend's nginx to path rules in the Traefik Ingress; locally `apps/frontend/proxy.conf.mjs` gets one target per path.
6. **Moving prod data.** **Done:** tables and enums move into schemas `auth`, `menu`, `orders` with `ALTER TABLE/TYPE ... SET SCHEMA` (hand-written migration). Then one database role per service (`auth_service`, `menu_service`, `orders_service`) with `SELECT`, `INSERT`, `UPDATE`, `DELETE` on its own schema only: roles and grants in a hand-written migration, passwords from the Secret `db-roles`, set by the migrate Job. During the schema rollout the migrate job moves the tables before the new pods start: the old pods query `public.*` and fail for about a minute, and old orders-service pods can't create orders once `userName` is `NOT NULL`.
7. **Local start.** Nx starts four backends on separate ports; the `serve` chain with `readyWhen: signal` grows accordingly.
8. **Deploy.** Four images instead of one: the `images.yml` matrix and the tag `sed` in its `deploy` job grow; a manifest per service; one migrate hook per database schema in Argo CD.

## Stage B: Kafka

- **Where Kafka runs.** Locally in Docker Compose (`apache/kafka`, KRaft) next to Postgres (**done**, with kafka-ui). In prod **Strimzi** in OKE (**chosen, done**: one KRaft node, `deploy/k8s/11-kafka.yaml`; about 1–1.5 GB of memory and the last 50 GB of the Always Free block volume limit) rather than the **Aiven** free tier (5 topics × 2 partitions, 250 KiB/s, powers off when idle). The service code is the same; only `KAFKA_BROKERS` and TLS/SASL settings differ.
- **Transactional outbox.** A service writes the event into an `outbox` table in the same transaction as the data change; a relay moves it to Kafka. Without it, a crash between "commit" and "publish" loses or invents an event. **Chosen:** `libs/backend/outbox`, a polling relay inside each service (every second since PR 7, an advisory lock so one replica sends, in id order); see [architecture.md](architecture.md#kafka-and-the-transactional-outbox). `LISTEN/NOTIFY` to wake the relay instead of polling is possible later; Debezium (reading the WAL) is too heavy for the cluster.
- **Gateway fan-out.** (**Done** in PR 7.) Each gateway replica reads every event, so each uses its own consumer group; then `orders-service` and the gateway can run several replicas ([deployment.md, step 8](deployment.md#8-several-backend-replicas)).
- **`kitchen-service`.** **Chosen:** a manual kitchen instead of the timer. An admin moves orders on a kitchen board; kitchen-service keeps a copy of the open orders from `orders.events` (schema `kitchen`) and turns a button press into `kitchen.order.advanced { orderId, from, to }` on `kitchen.events` through its outbox. orders-service consumes it and applies the step only while the order is still in `from`, so it stays the only writer of `orders`, and the result returns as `order.updated` to the board and to customers. Topics keyed by `orderId` keep one order's events in order; consumers are idempotent; failures go to a dead-letter topic. Each service has its own consumer, written for its topic (no shared consumer library): the gateway keeps its broadcast reader, kitchen-service and orders-service read as a queue.
- **Menu projection (optional).** `orders-service` keeps its own copy of prices and availability from `menu.*` events and stops calling `menu-service` synchronously: eventual consistency instead of a runtime dependency.
- **Node client.** **Chosen:** `@platformatic/kafka` (pure JavaScript, maintained). Before: NestJS's Kafka transport uses `kafkajs`, which is barely maintained; `@confluentinc/kafka-javascript` has a compatible API but is native (librdkafka), which conflicts with the image's `--no-optional` install (see [CLAUDE.md](../CLAUDE.md)). Decide in the first stage B PR.

## PR order

Stage A:

1. **Seams inside the monolith.** Modules reach each other only through interfaces (`MenuClient`, `EventPublisher`), not through Prisma or `EventBus` directly; guards move to `libs/backend/auth`. No behaviour change.
2. **`auth-service`.** The simplest cut: the others only verify the JWT.
3. **`menu-service`** with discount; `orders` calls it over HTTP.
4. **`realtime-gateway`** fed by `POST /internal/events`.
5. **The rest of the monolith becomes `orders-service`.** Tables into schemas, database users, Traefik routes, CI matrix, Argo CD manifests.

Stage B:

6. Kafka locally and in prod; outbox in `menu-service` and `orders-service`. In three PRs: **6a** Kafka in local compose, `libs/backend/outbox`, outbox in `menu-service` (**done**, #33); 6b outbox in `orders-service` (**done**, #34); 6c Kafka in prod (**done**: requests lowered in #35, Strimzi in #36).
7. Gateway reads Kafka instead of HTTP; two replicas of `orders-service`. In two PRs, so the manifests never run ahead of the images: **7a** the code (gateway consumer, HTTP events removed, relay every second, menu events under one key) plus `KAFKA_BROKERS` for the gateway (**done**, #37); **7b** after its images run (**this one**): two replicas of the gateway and of `orders-service` with `RollingUpdate`, `EVENTS_URL` removed.
8. `kitchen-service` takes over from the status timer. In three PRs: **8a** kitchen-service (API, its copy of the orders, outbox, dead-letter topics) and the `kitchen.events` consumer in orders-service, each service with its own consumer, while the timer still runs and kitchen-service is not deployed (**done**, #39); **8b** the kitchen-service Deployment and Ingress path, the timer removed, the seed writes order events for its demo orders (**done**, #40); **8c** the kitchen board in the frontend (**this one**).
9. Optional: menu projection in `orders-service`.

## Later: build and deploy only what changed

Postponed until every service in this plan is cut out; then the set of images is stable.

**Today** every merge to `main` that touches code builds all images (a static matrix in `images.yml`; the layer cache makes unchanged ones fast, but they are still built and pushed), and the `deploy` job writes the new commit tag into every `image:` line. Argo CD compares only manifest text, not image contents, so it sees every Deployment changed and restarts all pods. Consequences:

- A change in one service restarts the others. orders-service and the gateway ran with `strategy: Recreate` until PR 7b, so each merge gave them a few seconds without a pod (seen after #27: menu-service got a connect timeout to `backend:3000` during that window); now both run two pods with `RollingUpdate`.
- The tag says which commit built the image, not when the service last changed.

**Plan:**

- A first job lists the affected projects with `nx show projects --affected`, with the base from `nrwl/nx-set-shas`: the last **successful** run on `main`, so a failed build is retried by the next merge. The build matrix is made from that list; the `migrate` image follows `libs/database`.
- The `deploy` job rewrites only the tags of the images it built; Argo CD then restarts only those Deployments.
- Nx's project graph decides what is affected: a change in `libs/shared/api-types` rebuilds the backend services and the frontend, one in `libs/backend/auth` only the backend services.
- Alternative: tag images by content (the Nx task hash or the image digest) instead of the commit, so a rebuilt but unchanged image keeps its tag. More robust, but the tag no longer points to a commit.

## Resources

The scheduler places pods by their **requests**, not by real use. Each node (1 OCPU, 6 GB) offers 840m CPU and about 4.3 GiB to pods. OKE's own pods (flannel, CoreDNS, CSI, agents) request about 300m per node. On 2026-12-04 the pods requested 830m + 640m CPU, while `kubectl top` (metrics-server) showed 51m + 145m CPU in use and 2.4 + 2.7 GiB memory. So **CPU requests** blocked new pods, and **real memory** is the actual limit.

- **Requests follow measured use** (2026-12-04): the services and Postgres request 50m CPU, `frontend` 20m; memory requests sit above the idle use, and the limits leave room for load. This frees about 480m CPU for stage B.
- **The nodes cannot grow.** Always Free A1 is now 2 OCPU / 12 GB in total, which the two nodes already use, and the tenancy's OKE limits block any change of the node pool ([deployment.md](deployment.md#3-oke-cluster-with-terraform)). A single 2-OCPU node would save the per-node system pods but cannot be reached: deleting a node is refused, and a new cluster would be too.
- **Stage B fits only with small requests.** Strimzi (operator, one KRaft broker with a 512 MB heap, topic operator) requests about 180m CPU; on 2026-12-04 the broker used 56m and 412 MiB (limit 1 GiB), the topic operator 145 MiB, and its node (AD-1) about 75% of its memory. Memory is the tight part: watch `kubectl top nodes`. Aiven instead of an in-cluster broker stays the fallback.
- Several replicas of a stateless service (for a node failure) cost one more request each.
