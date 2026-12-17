# Deployment

Steps 1–6 and 8 are in place: the app is deployed to OKE (Oracle Kubernetes Engine) in Oracle Cloud Always Free, created with Terraform, at https://92-5-5-205.sslip.io, and Argo CD rolls out every merge to `main`. Step 7 is still a plan. The goal is a free public deployment that doubles as Kubernetes practice. Free-tier terms change often; check them before changing sizes or shapes.

## Constraints from the current code

| Constraint                                                                                               | Consequence                                                                                                                                      |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/events` is a long-lived SSE stream                                                             | No platforms with short request timeouts or buffering rewrites (Vercel/Netlify rewrites). Every proxy on the path must not buffer `/api/events`. |
| `EventBus` is in memory (realtime-gateway)                                                               | Exactly **one** replica until the bus is shared (see [step 8](#8-several-backend-replicas)).                                                     |
| The frontend calls `/api` on its own origin (`proxy.conf.mjs` in development)                            | Serve frontend and API from one origin: Traefik routes `/` and `/api/*` by path, so no CORS and the `lax` auth cookie keeps working.             |
| The auth cookie is `Secure` only when `NODE_ENV=production`                                              | Deployed environments set `NODE_ENV=production` and serve over HTTPS.                                                                            |
| `prisma migrate deploy` and the seed need the Prisma CLI, `prisma.config.ts` and the migrations          | The runtime images (`dist/apps/backend/<service>`) do not have them; migrations run from a separate image as a release step.                     |
| The seed creates demo users with known passwords, including an admin, and resets demo orders on each run | A public deployment must not run the development seed as is (see [open questions](#open-questions)).                                             |

## Platform options

| Option                                   | Fits                                        | Limits                                                                    |
| ---------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------- |
| Render or Koyeb (Docker) + Neon Postgres | Quickest public link                        | Free services sleep after inactivity: cold starts, dropped SSE.           |
| Google Cloud Run + Neon                  | Containers with SSE (timeouts up to 60 min) | Billing account required; `max-instances=1` because of the in-memory bus. |
| **Oracle Cloud Always Free + OKE**       | Real managed Kubernetes, always on          | ARM (arm64) nodes only; A1 capacity per region can run out.               |

**Chosen path:** container images → CI to GHCR → OKE created with Terraform → plain manifests applied one by one → HTTPS with Traefik and cert-manager → deploys by Argo CD from git → OpenTelemetry, with Postgres inside the cluster. The main goal is hands-on practice, so there is no managed database and no Kustomize or Helm chart of our own: each file is applied and checked before the next.

## Steps

### 1. Container images

- `apps/backend/orders-service/Dockerfile`, multi-stage: `pnpm install --frozen-lockfile` → `nx run orders-service:prepare-deploy` → runtime stage on `node:24-slim` with `main.js`, `package.json`, `pnpm-lock.yaml` and `pnpm-workspace.yaml` from `dist/apps/backend/orders-service` and `pnpm install --prod --frozen-lockfile`, a non-root user, `NODE_ENV=production`. See [architecture.md](architecture.md#deploy-output).
- `apps/backend/auth-service/Dockerfile`, `apps/backend/menu-service/Dockerfile` and `apps/backend/realtime-gateway/Dockerfile`: the same with their own `prepare-deploy` and ports 3001, 3002 and 3003.
- `apps/frontend/Dockerfile`: `nx build frontend` → `nginx` serving the static files with an SPA fallback to `index.html`, and `404` for any `/api` path: Traefik routes every service path before nginx.
- `libs/database/Dockerfile`: a migrate image with only the Prisma CLI (root `package.json` version), `libs/database/prisma` and `prisma.config.ts`; its command is `prisma migrate deploy`.
- `.dockerignore`: `node_modules`, `dist`, `.nx`, `.env*`, `libs/database/src/generated`.
- Check: `docker-compose.prod.yml` runs Postgres → migrate → the services → frontend locally behind Traefik on http://localhost:8080 ([how](development.md#production-like-stack)).

### 2. CI: images to a registry

One pipeline, `.github/workflows/pipeline.yml`, runs on pull requests, on pushes to `main` and manually (`workflow_dispatch`), and calls three reusable workflows in order; a stage runs only when the one before succeeded, so a failing check never reaches the cluster:

| Stage    | Workflow     | Does                                                                                                                                                                                                                                                        |
| -------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check`  | `check.yml`  | one job: checkout and `pnpm install` once, then the composite actions `.github/actions/quality` (`nx format:check`, `nx affected -t lint test build`) and `.github/actions/affected-images` (the list of images to build, [below](#which-images-are-built)) |
| `images` | `images.yml` | builds and pushes those images, the migrate smoke test; skipped when the list is empty (e.g. docs only)                                                                                                                                                     |
| `deploy` | `deploy.yml` | `main` only: their new tags into `deploy/k8s` ([step 6](#6-gitops-argo-cd))                                                                                                                                                                                 |

`.github/dependabot.yml` opens a weekly PR when a GitHub Action used there has a newer version.

The images:

- Builds only the images whose Nx project changed since the base commit (see [below](#which-images-are-built)), for `linux/arm64` only (Oracle A1 is ARM) on an ARM runner (`ubuntu-24.04-arm`, free for public repositories), so nothing runs under QEMU. They don't run on amd64 nodes; adding `linux/amd64` later means QEMU with `FROM --platform=$BUILDPLATFORM` for the build stages, or a build per platform joined into one multi-arch tag.
- Pushes to `ghcr.io/slaviksurminskiy/restaurant-{orders-service,auth-service,menu-service,kitchen-service,realtime-gateway,frontend,migrate}` with the built-in `GITHUB_TOKEN`, tagged with the short SHA of the commit (for a PR, its last commit, not GitHub's merge commit). The packages are public, so the cluster pulls them without credentials. GHCR creates a new package as private on its first push: make it public in the package settings before a manifest uses it, or the pods get `ImagePullBackOff`.
- A smoke test runs the migrate image against an empty Postgres, when that image was built.
- The BuildKit layer cache (`type=gha`, one scope per image) is written only on `main`; PRs read main's. A PR's cache entries are visible only to that PR, and when every PR wrote them for every image they filled the repository's 10 GB Actions cache.

#### Which images are built

- The `check` job gets the base commit from `nrwl/nx-set-shas`: on `main` the commit of the last **successful** run of `pipeline.yml`, so the changes of a failed or cancelled run are checked and built again by the next one; in a PR, where it branched off the PR's base branch (`main`, or the parent branch of a stacked PR, so a stacked PR checks and builds only its own changes). It then runs `nx show projects --affected`, and `tools/scripts/affected-images.mjs` turns the projects into the build matrix: each service and `frontend` into its image, `database` into `migrate`. A project's `Dockerfile` lies in its folder, so a change to it counts.
- Nx's project graph decides: a change in `libs/backend/outbox` rebuilds orders-service, menu-service and kitchen-service; `libs/shared/api-types` every image (`database` imports it in the seed, so `migrate` too, which is harmless: the migrate hook runs on every sync anyway); a change to `pnpm-lock.yaml` every image (Nx's default `projectsAffectedByDependencyUpdates: all`).
- Every image is built on the "Run workflow" button and when a file changes that the images use but Nx assigns to no project, or only partly sees: anything in `.github/workflows/` or `.github/actions/`, `tools/scripts/` (`affected-images.mjs`, `strip-workspace-deps.mjs`), the root `package.json` (Nx ignores e.g. `packageManager`, the pnpm version in every image), `pnpm-workspace.yaml` and `.dockerignore`.
- A new image needs a line in `affected-images.mjs`.
- Manifests reference images by SHA tag, never `latest`. Every environment deploys the same image; environments differ only in configuration and secrets.

### 3. OKE cluster with Terraform

`deploy/terraform/`, run from that folder with the OCI CLI configured (profile `DEFAULT` in `~/.oci/config`):

| File         | Creates                                                                                                                                               |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `network.tf` | VCN `10.0.0.0/16`, subnet for the API endpoint and nodes, subnet for load balancers, internet gateway, route table, one security list (80/443 public) |
| `oke.tf`     | `BASIC_CLUSTER` (the enhanced type is paid) with a public API endpoint, Flannel overlay; node pool of two `VM.Standard.A1.Flex` nodes, 1 OCPU / 6 GB  |
| `outputs.tf` | availability domains and `kubeconfig_command`, which writes the cluster into `~/.kube/config`                                                         |

- Always Free limits that the values are sized to: 2 OCPU / 12 GB of A1 in total (Oracle halved it from 4 / 24 in mid-2026; the two nodes use all of it), 200 GB of block volumes (two 50 GB boot volumes + the 50 GB Postgres and Kafka volumes: all of it), one 10 Mbps flexible load balancer.
- The node pool can no longer change. The tenancy's Container Engine limits are now `cluster-count` 0 (with 1 cluster in use) and `node-count` 0, and OKE checks the pool after an operation against them: deleting one node with `oci ce node-pool delete-node --is-decrement-size true` fails with `LimitExceeded: nodes-per-node-pool` (tried on 2026-12-04), and so would a resize, a replaced node or a new cluster. The existing cluster keeps running, but if OCI loses a node, OKE probably cannot create another; keep backups of the database: `kubectl exec -n restaurant pg-server-0 -- sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > restaurant.dump` (plus `pg_dumpall --globals-only --no-role-passwords` for the roles, which a restore needs first), or a block volume backup of the Postgres volume in the OCI console, which restores into any availability domain.
- `terraform.tfvars` (from `terraform.tfvars.example`), `*.tfstate` and `.terraform/` are git-ignored; the state is local, so it lives only on the machine that ran `terraform apply`. `.terraform.lock.hcl` is committed and pins the provider.
- The node image OCID in `oke.tf` is per region and per Kubernetes version, and Oracle removes old images after a few months; the comment there shows how to find a newer one.

```bash
terraform init
terraform plan
terraform apply
# then run the printed kubeconfig_command; check with: kubectl get nodes
```

### 4. Kubernetes manifests

`deploy/k8s/`, plain YAML applied in file order with `kubectl apply -f <file>`. Each file starts with a comment that lists its names and how they link to the other files.

| File                       | Resources                                                                                                                                                                                                                                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `01-namespace.yaml`        | `Namespace` `restaurant`                                                                                                                                                                                                                                                                                                       |
| `02-postgres.yaml`         | headless `Service` `db` + `StatefulSet` `pg-server` (Postgres 18) with a 50 GB PVC on the default `oci-bv` storage class                                                                                                                                                                                                       |
| `03-migrate-job.yaml`      | `Job` with the migrate image (`prisma migrate deploy`, then the passwords of the services' database roles from `db-roles`); no seed                                                                                                                                                                                            |
| `04-orders-service.yaml`   | `ConfigMap` `orders-service-config`, `Deployment` `orders-service` (`replicas: 2`, `RollingUpdate`, spread over the nodes; both read `kitchen.events` in one consumer group), `Service`                                                                                                                                        |
| `05-frontend.yaml`         | `Deployment` + `Service` `frontend` (nginx; static files only)                                                                                                                                                                                                                                                                 |
| `08-auth-service.yaml`     | `ConfigMap` `auth-service-config`, `Deployment` `auth-service` (`replicas: 1`, `RollingUpdate`, probes on `/api/health`), `Service`; `JWT_SECRET` from the Secret `backend`                                                                                                                                                    |
| `09-menu-service.yaml`     | `ConfigMap` `menu-service-config` (`ORDER_DISCOUNT`, `KAFKA_BROKERS`), `Deployment` `menu-service` (`replicas: 1`), `Service`; orders-service reaches it through `MENU_SERVICE_URL`                                                                                                                                            |
| `10-realtime-gateway.yaml` | `Deployment` `realtime-gateway` (`replicas: 2`, `RollingUpdate`, spread over the nodes; each pod reads every event from Kafka), `Service`                                                                                                                                                                                      |
| `11-kafka.yaml`            | Strimzi `KafkaNodePool` `node` (one KRaft controller + broker, 512 MB heap, 50 GB PVC), `Kafka` `restaurant` (plain listener 9092, topic operator), `KafkaTopic`s `menu.events`, `orders.events`, `kitchen.events` and the dead-letter topics `kitchen-service.dlq`, `orders-service.dlq`; needs the Strimzi operator (step 6) |
| `12-kitchen-service.yaml`  | `ConfigMap` `kitchen-service-config` (`KAFKA_BROKERS`), `Deployment` `kitchen-service` (`replicas: 1`), `Service`; the kitchen board API for admins, its copy of the open orders from `orders.events`                                                                                                                          |

Secrets are not in the repository. Create them after the namespace and before `02-postgres.yaml`:

```bash
kubectl apply -f deploy/k8s/01-namespace.yaml
kubectl -n restaurant create secret generic postgres \
  --from-literal=POSTGRES_USER=restaurant --from-literal=POSTGRES_DB=restaurant \
  --from-literal=POSTGRES_PASSWORD="$(openssl rand -hex 24)"
kubectl -n restaurant create secret generic backend --from-literal=JWT_SECRET="$(openssl rand -hex 32)"
# A password per service database role; hex, because they go into connection strings.
kubectl -n restaurant create secret generic db-roles \
  --from-literal=auth-service="$(openssl rand -hex 24)" \
  --from-literal=menu-service="$(openssl rand -hex 24)" \
  --from-literal=orders-service="$(openssl rand -hex 24)" \
  --from-literal=kitchen-service="$(openssl rand -hex 24)"
```

The services never see `postgres` (the owner): each connects as its own role (`auth_service`, `menu_service`, `orders_service`, `kitchen_service`) with data access to its own schema only. The roles and their grants come from a migration; the migrate Job sets their passwords from `db-roles` on every run, so a new password is a changed Secret and a sync (then restart the service, which reads the variable at start).

A new service role needs its key in the existing Secret **before** the release that adds the role is merged: the Job reads every key, so without it the pod fails with `CreateContainerConfigError` and the sync waits. For `kitchen_service`:

```bash
kubectl -n restaurant patch secret db-roles --type merge \
  -p "{\"stringData\":{\"kitchen-service\":\"$(openssl rand -hex 24)\"}}"
```

A new release by hand: change the image tags in `03`–`05`, `08`–`10` and `12`, delete the finished `Job` (its template can't be changed) and apply `03`, then `05`, `08`, `09`, `10`, `12`, `07` and `04`. With Argo CD ([step 6](#6-gitops-argo-cd)) this happens on its own after every merge to `main`.

Check: `kubectl -n restaurant get pods` shows `pg-server-0`, `orders-service-…`, `frontend-…`, `auth-service-…`, `menu-service-…`, `realtime-gateway-…` and `kitchen-service-…` as `Running` and the migrate pod as `Completed`; `kubectl -n restaurant port-forward svc/frontend 8080:80` opens the app on http://localhost:8080.

### 5. HTTPS: Traefik and cert-manager

Both are installed with Helm from their OCI registries (no `helm repo add`); the exact commands are at the top of each values file in `deploy/helm/`.

- **Traefik** (`traefik-values.yaml`) is the ingress controller. Its `LoadBalancer` Service becomes an OCI load balancer in the `restaurant-lb` subnet; annotations keep it in Always Free (flexible, 10 Mbps) and stop OKE from editing the security list that Terraform owns. TLS ends in Traefik, and port 80 redirects to HTTPS with the lowest router priority, so the ACME challenge route still wins there.
- **cert-manager** (`cert-manager-values.yaml`, CRDs installed with the chart) gets certificates from Let's Encrypt with the HTTP-01 challenge and renews them.
- `06-cluster-issuer.yaml`: `ClusterIssuer`s `letsencrypt-staging` (for debugging, high rate limits) and `letsencrypt-prod`.
- `07-ingress.yaml`: host `92-5-5-205.sslip.io` (sslip.io resolves it to the load balancer's IP, so no domain is needed) → `/api/auth` to `auth-service`, `/api/menu` and `/api/discount` to `menu-service`, `/api/events` to `realtime-gateway`, `/api/orders` to `orders-service`, `/api/kitchen` to `kitchen-service`, everything else to `frontend`, only on the HTTPS entrypoint; cert-manager puts the certificate into the `restaurant-tls` Secret. A new load balancer gets a new IP, and then the host must change.

Order: Traefik → read the IP with `kubectl -n traefik get svc traefik` → cert-manager → `06` → `07`.

Check: `kubectl -n restaurant get certificate` shows `READY True`; `curl -I http://92-5-5-205.sslip.io/` answers `301` to HTTPS; log in, open the menu in two tabs, change a dish and see it update live; the auth cookie is `Secure`.

### 6. GitOps: Argo CD

**Argo CD** in the cluster keeps it equal to `deploy/k8s` on `main`; a deploy is a commit, and a rollback is `git revert` of that commit.

1. A merge to `main` → the pipeline checks it, then builds the changed images tagged with the short SHA and runs the migrate smoke test if `migrate` is among them.
2. Its `deploy` stage replaces the tag in the `image:` lines of the built images in `deploy/k8s` with `sed` (the other images keep their tags, so Argo CD restarts only the changed Deployments) and pushes `build(deploy): images <sha>` to `main` as `github-actions[bot]`. A push made with `GITHUB_TOKEN` starts no workflow, so the pipeline does not run again.
3. Argo CD polls the repository every 3 minutes, sees the new tags and syncs in waves: everything else (wave 0) → the migrate `Job` as a `Sync` hook, recreated on every sync (wave 1) → `frontend` and the services (wave 2) → the Ingress (wave 3), so a path switches to a new service only after its pods are ready → Kafka (wave 4, last, so a broker that is slow to start never holds back the services). A failed migration stops the sync, and the old pods keep running.

| File                               | Purpose                                                                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `deploy/helm/argocd-values.yaml`   | Argo CD chart without dex, notifications and the ApplicationSet controller (memory); the install command is at the top        |
| `deploy/argocd/restaurant.yaml`    | `Application` `restaurant`: repo, `main`, `deploy/k8s` → namespace `restaurant`; automated sync with `prune` and `selfHeal`   |
| `argocd.argoproj.io/*` annotations | in `01` (the namespace is never pruned), `03` (hook, wave 1), `04`/`05`/`08`/`09`/`10` (wave 2), `07` (wave 3), `11` (wave 4) |

- Secrets created by hand and `restaurant-tls` are not in git; Argo CD did not create them, so `prune` leaves them alone.
- `selfHeal` reverts manual `kubectl` changes to resources from `deploy/k8s`; change the files instead. To pause it, turn off auto-sync in the UI.
- No Ingress for Argo CD: `kubectl -n argocd port-forward svc/argocd-server 8443:443` → https://localhost:8443, user `admin`, password from `kubectl -n argocd get secret argocd-initial-admin-secret -o jsonpath="{.data.password}"` (base64).
- **Strimzi** (`deploy/helm/strimzi-values.yaml`, operator in the namespace `strimzi`, watching only `restaurant`) runs Kafka from the custom resources in `11-kafka.yaml`; the chart installs the CRDs, so it goes before `11`. Check: `kubectl -n restaurant get kafka,kafkatopic` shows `READY True`.
- Traefik, cert-manager, metrics-server and Strimzi stay Helm releases installed by hand; they could become Argo CD applications or Terraform `helm_release` later.
- **metrics-server** (`deploy/helm/metrics-server-values.yaml`, in `kube-system`) makes `kubectl top nodes` and `kubectl top pods -A` work. The requests in `deploy/k8s` come from its numbers: the scheduler places pods by requests, so a request far above real use wastes a node's capacity.

Order: the Argo CD chart → `kubectl apply -f deploy/argocd/restaurant.yaml` (after `deploy/` is on `main`).

Check: `kubectl -n argocd get applications` shows `restaurant` as `Synced` and `Healthy`; after a merge to `main`, the bot commit appears and `kubectl -n restaurant get pods` shows new pods with the new tag.

### 7. OpenTelemetry

- Backend: `@opentelemetry/sdk-node` with auto-instrumentations for HTTP, Express, NestJS and `pg`, plus `@prisma/instrumentation`; service name and version as resource attributes; logs correlated with trace IDs.
- **Bundling:** the backend services are bundled by webpack, and auto-instrumentation patches modules through `require` hooks, which do not see bundled code. Either keep the instrumented packages external in the webpack config or start the SDK with `node --require` before the bundle; verify that spans actually appear.
- SSE: do not keep one span open for the whole stream; trace the connect and the events.
- Frontend (later): `@opentelemetry/sdk-trace-web` with fetch instrumentation and `traceparent` propagation to `/api`.
- Export over OTLP to an **OpenTelemetry Collector** in the cluster, then to **Grafana Cloud** (free tier) or a self-hosted `grafana/otel-lgtm` (tight on two 6 GB nodes).
- New env variables (`OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_SERVICE_NAME`) go into `.env.example`; the SDK is off when no endpoint is set.

### 8. Several backend replicas

Done with Kafka (stage B of [microservices.md](microservices.md)): the gateway reads every event from Kafka in each pod, and orders-service's two pods share the partitions of `kitchen.events` in one consumer group. `realtime-gateway` and `orders-service` run two pods with `RollingUpdate`, spread over the nodes with `topologySpreadConstraints` (`ScheduleAnyway`, so a full node does not block a pod). Still open: a `PodDisruptionBudget`, an HPA, and more replicas of the other services, which the nodes have no room for.

## Open questions

- **Demo data in public:** a production seed with the menu and one admin whose password comes from a secret, or demo users with read-only behaviour, or no public admin at all.
- **Secrets in git:** Sealed Secrets or SOPS instead of `kubectl create secret` by hand.
- **Backups:** a `CronJob` with `pg_dump` to Object Storage (free S3-compatible storage), or the CloudNativePG operator instead of the plain `StatefulSet`.
- **Terraform state:** local now; an OCI Object Storage bucket as a remote backend if more than one machine runs Terraform.
- **Telemetry backend:** Grafana Cloud (nothing to run) or self-hosted LGTM (more practice, more memory).
