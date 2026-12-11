#!/usr/bin/env sh
set -eu

if [ "${RUN_DB_PUSH:-true}" = "true" ]; then
  echo "Syncing Prisma schema with PostgreSQL..."
  ./node_modules/.bin/prisma db push --skip-generate
fi

if [ "${SEED_DEMO_ON_BOOT:-false}" = "true" ]; then
  echo "Running idempotent demo seed..."
  node dist/src/scripts/seed-demo.js
fi

echo "Starting DokanDesk API..."
exec node dist/src/main.js
