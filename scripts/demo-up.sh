#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -f .env ]; then
  echo "No .env found. Creating .env from .env.example and generating local secrets..."
  cp .env.example .env
  bash scripts/generate-secrets.sh
fi

echo "Building and starting DokanDesk production stack (PostgreSQL, Redis, API, Web)..."
docker compose -f docker-compose.prod.yml up -d --build

echo ""
echo "DokanDesk is starting up:"
echo "  - Web App:       http://localhost:${WEB_PORT:-8080}"
echo "  - API Health:    http://localhost:${API_PORT:-3000}/health"
echo "  - API Readiness: http://localhost:${API_PORT:-3000}/ready"
echo "  - Demo Shop:     DokanDemo Superstore (slug: demo-shop)"
