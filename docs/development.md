# Development

## Commands

| Command             | Description                                    |
| ------------------- | ---------------------------------------------- |
| `pnpm env:init`     | Create `.env` from `.env.example` if missing   |
| `pnpm start`        | Docker services, migrations, seed, dev servers |
| `pnpm build`        | Build all projects                             |
| `pnpm test`         | Run Vitest for all projects                    |
| `pnpm lint`         | Run ESLint for all projects                    |
| `pnpm format`       | Format files with Prettier                     |
| `pnpm format:check` | Check formatting                               |
| `pnpm db:up`        | Start PostgreSQL and Kafka in Docker           |
| `pnpm db:generate`  | `prisma generate`                              |
| `pnpm db:migrate`   | `prisma migrate dev`: create/apply a migration |
| `pnpm db:deploy`    | `prisma migrate deploy`                        |
| `pnpm db:roles`     | Set the services' database role passwords      |
| `pnpm db:reset`     | `prisma migrate reset`                         |
| `pnpm db:seed`      | `prisma db seed`                               |
| `pnpm db:studio`    | Open Prisma Studio                             |

Database commands start PostgreSQL themselves if it isn't running. For a single project: `pnpm nx <target> <project>`, e.g. `pnpm nx test frontend`. `pnpm nx run orders-service:prepare-deploy` (and the same target of every backend service) builds the service into `dist/apps/backend/orders-service` ready to install outside the monorepo ([details](architecture.md#deploy-output)).

## Docker images

All images build from the repository root:

```bash
docker build -f apps/backend/orders-service/Dockerfile -t restaurant-orders-service .
docker build -f apps/backend/auth-service/Dockerfile -t restaurant-auth-service .
docker build -f apps/backend/menu-service/Dockerfile -t restaurant-menu-service .
docker build -f apps/backend/realtime-gateway/Dockerfile -t restaurant-realtime-gateway .
docker build -f apps/backend/kitchen-service/Dockerfile -t restaurant-kitchen-service .
docker build -f apps/frontend/Dockerfile -t restaurant-frontend .
docker build -f libs/database/Dockerfile -t restaurant-migrate .
```

- **Migrate** runs `prisma migrate deploy` against `DATABASE_URL`, then sets the passwords of the services' database roles from `AUTH_SERVICE_DB_PASSWORD`, `MENU_SERVICE_DB_PASSWORD`, `ORDERS_SERVICE_DB_PASSWORD` and `KITCHEN_SERVICE_DB_PASSWORD`, and exits: 0 when the database is up to date, non-zero on failure, so the services can start only after it succeeds. Run it before every release. It holds the Prisma CLI (at the root `package.json` version) with the schema and migrations; it does not seed.
- **Orders service** listens on 3000 and needs `ORDERS_SERVICE_DATABASE_URL` (as the role `orders_service`) and `JWT_SECRET` (at least 32 characters, because the image sets `NODE_ENV=production`). It does not run migrations.
- **Auth service** listens on 3001 and needs `AUTH_SERVICE_DATABASE_URL` (as `auth_service`) and the same `JWT_SECRET`; `JWT_TTL` sets the token lifetime. It does not run migrations.
- **Frontend** is nginx on 8080 (non-root). It serves the Angular build, falls back to `index.html` for client-side routes and answers `404` for any `/api` path; Traefik routes `/api/*` to the services before nginx. The config is `apps/frontend/nginx.conf.template`.

### Production-like stack

`docker-compose.prod.yml` builds the images and runs Postgres and Kafka (one node, topics from its own `kafka-init`, no port on the host) → migrate → orders-service, auth-service, menu-service, realtime-gateway and kitchen-service → frontend on http://localhost:8080. Traefik is the entry point, as in the cluster: it sends `/api/auth` to auth-service, `/api/menu` and `/api/discount` to menu-service, `/api/events` to realtime-gateway, `/api/orders` to orders-service, `/api/kitchen` to kitchen-service and everything else to nginx, reading the routes from container labels through the Docker socket. It is a separate compose project (`restaurant-prod`) with its own volume, so it does not touch the development database or Kafka. It checks what `pnpm start` cannot: that the Dockerfiles build, the pruned `package.json` installs with `--prod --no-optional`, the bundles start, and the containers find each other (it does not check the Kubernetes manifests):

```bash
cp .env.prod.example .env.prod      # git-ignored; set POSTGRES_PASSWORD and a 32+ character JWT_SECRET
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.prod down    # add -v to delete the data
```

- Always pass `--env-file .env.prod`: without it Compose reads the development `.env`, whose `JWT_SECRET` is too short for `NODE_ENV=production`.
- The services start only after `migrate` exits with 0, the frontend only after orders-service's `/api/health` answers, and Traefik after the services are healthy.
- `POSTGRES_*` initialise the volume on its first start only. Changing `POSTGRES_PASSWORD` later does not change the database password, so `migrate` fails with `P1000` and the services do not start.
- The database starts empty. To log in locally, seed it from the host through the port bound to `127.0.0.1` (demo users, local use only):

  ```bash
  set -a; . ./.env.prod; set +a
  DATABASE_URL="postgresql://$POSTGRES_USER:$POSTGRES_PASSWORD@localhost:$POSTGRES_PORT/$POSTGRES_DB" \
    pnpm nx run database:prisma-seed --excludeTaskDependencies
  ```

  A variable set in the shell wins over the root `.env` that Nx loads; `--excludeTaskDependencies` skips `postgres-up` and `prisma-migrate-deploy`, which target the development database.

## Kafka

`docker-compose.yml` runs one Kafka node (KRaft, no ZooKeeper) next to PostgreSQL; `pnpm start` and `pnpm db:up` start it.

- Services on the host connect to `localhost:9092` (`KAFKA_BROKERS`); containers use `kafka:29092`.
- `kafka-init` creates the topics and exits; a new topic goes into its command. Brokers do not create topics on first use.
- kafka-ui at http://localhost:8090 shows topics, partitions, messages with keys and headers, and consumer groups.
- From the command line (Git Bash needs `MSYS_NO_PATHCONV=1`, or it rewrites `/opt/...`):

  ```bash
  docker compose exec kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server localhost:9092 \
    --topic menu.events --from-beginning --property print.key=true --property print.headers=true
  ```

- Without `KAFKA_BROKERS` menu-service and orders-service still work, but their events wait in `menu.outbox` and `orders.outbox` and the gateway streams none.

## Configuration

`.env.example` is the committed template with local development defaults; `.env` is your git-ignored local copy. Notable variables:

| Variable                    | Default | Meaning                                                    |
| --------------------------- | ------- | ---------------------------------------------------------- |
| `ORDER_DISCOUNT`            | `500`   | Fixed discount on every order, in cents (menu-service)     |
| `ORDER_STATUS_STEP_SECONDS` | `20`    | How long an order stays in a status before the timer moves |
| `JWT_TTL`                   | `28800` | Lifetime of the login token and cookie, in seconds (8 h)   |

See [architecture.md](architecture.md#environment-variables) for how the files are used.

## Troubleshooting

If `pnpm env:init` doesn't work, copy `.env.example` to `.env` in the project root manually. Common reasons it fails:

- **PowerShell execution policy** blocks the `pnpm.ps1` wrapper (`running scripts is disabled on this system`). Run `pnpm.cmd env:init` instead, or allow local scripts once with `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
- **pnpm or Node.js is not installed or not on `PATH`**: the shell can't find the `pnpm` or `node` command.
- **The command runs outside the project root**: in a subfolder such as `apps/frontend`, pnpm uses that folder's `package.json`, which has no `env:init` script.
- **No write permission** in the project folder, so `.env` can't be created.

Other common issues:

- `pnpm start` fails at `database:postgres-up`: Docker is not running.
- `Could not relay menu.outbox` (or `orders.outbox`) in a service log: Kafka is down or still starting; the events are sent when it is up.
- `Port 4200 is already in use` (or 3000, 3001, 9229, 9230): a dev server from an earlier run is still alive; stop it first.
