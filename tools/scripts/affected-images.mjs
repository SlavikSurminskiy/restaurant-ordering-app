// Prints the images to build, as a JSON array for the build matrix in .github/workflows/images.yml.
// An image is built when the Nx project it is made from is affected; `all` builds every image.
// Usage:
//   node tools/scripts/affected-images.mjs '["menu-service","frontend"]'
//   node tools/scripts/affected-images.mjs all

// Every image of the repository: the Nx project it follows, its name in GHCR and its Dockerfile.
// The migrate image follows `database` (the Prisma schema and migrations).
const IMAGES = [
  {
    project: 'orders-service',
    name: 'restaurant-orders-service',
    dockerfile: 'apps/backend/orders-service/Dockerfile',
  },
  {
    project: 'auth-service',
    name: 'restaurant-auth-service',
    dockerfile: 'apps/backend/auth-service/Dockerfile',
  },
  {
    project: 'menu-service',
    name: 'restaurant-menu-service',
    dockerfile: 'apps/backend/menu-service/Dockerfile',
  },
  {
    project: 'kitchen-service',
    name: 'restaurant-kitchen-service',
    dockerfile: 'apps/backend/kitchen-service/Dockerfile',
  },
  {
    project: 'realtime-gateway',
    name: 'restaurant-realtime-gateway',
    dockerfile: 'apps/backend/realtime-gateway/Dockerfile',
  },
  {
    project: 'frontend',
    name: 'restaurant-frontend',
    dockerfile: 'apps/frontend/Dockerfile',
  },
  {
    project: 'database',
    name: 'restaurant-migrate',
    dockerfile: 'libs/database/Dockerfile',
  },
];

const arg = process.argv[2];

if (!arg) {
  throw new Error('Pass the affected projects as a JSON array, or `all`.');
}

const affected = arg === 'all' ? null : new Set(JSON.parse(arg));

const images = IMAGES.filter(
  (image) => affected === null || affected.has(image.project),
).map(({ name, dockerfile }) => ({ name, dockerfile }));

console.log(JSON.stringify(images));
