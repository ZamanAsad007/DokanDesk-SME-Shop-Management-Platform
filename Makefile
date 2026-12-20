# DokanDesk Docker Makefile
# Usage: make <target> [SERVICE=<service>]

COMPOSE      ?= docker compose
DEV_FILE     := docker-compose.yml
PROD_FILE    := docker-compose.prod.yml
DEV_COMPOSE  := $(COMPOSE) -f $(DEV_FILE)
PROD_COMPOSE := $(COMPOSE) -f $(PROD_FILE)

API_IMAGE    ?= dokandesk-api:local
WEB_IMAGE    ?= dokandesk-web:local
API_PORT     ?= 3000
WEB_PORT     ?= 8080
SERVICE      ?=

.DEFAULT_GOAL := help

.PHONY: help \
	up down restart ps logs \
	dev-up dev-down dev-restart dev-ps dev-logs \
	logs-postgres logs-redis logs-mailpit \
	psql redis-cli clean \
	secrets demo-up demo-down \
	prod-build prod-up prod-down prod-restart prod-ps prod-logs \
	prod-shell-api prod-shell-web prod-psql prod-redis-cli \
	prod-db-push prod-seed-demo prod-health prod-clean \
	build-api build-web config

help: ## Show available Docker commands
	@awk 'BEGIN {FS = ":.*## "; printf "\nDokanDesk Docker Commands:\n\n"} \
		/^[a-zA-Z0-9_-]+:.*## / {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2} \
		/^##@/ {printf "\n\033[1m%s\033[0m\n", substr($$0, 5)}' $(MAKEFILE_LIST)
	@printf "\nTip: pass SERVICE=<name> to logs targets (e.g. make prod-logs SERVICE=api)\n\n"

##@ Local Development Infrastructure (docker-compose.yml)

up: dev-up ## Alias for dev-up
down: dev-down ## Alias for dev-down
restart: dev-restart ## Alias for dev-restart
ps: dev-ps ## Alias for dev-ps
logs: dev-logs ## Alias for dev-logs

dev-up: ## Start dev infra (postgres, redis, mailpit)
	$(DEV_COMPOSE) up -d

dev-down: ## Stop dev infra containers
	$(DEV_COMPOSE) down

dev-restart: ## Restart dev infra containers
	$(DEV_COMPOSE) restart

dev-ps: ## Show dev infra container status
	$(DEV_COMPOSE) ps

dev-logs: ## Follow dev infra logs (optional SERVICE=<name>)
	$(DEV_COMPOSE) logs -f $(SERVICE)

logs-postgres: ## Follow dev PostgreSQL logs
	$(DEV_COMPOSE) logs -f postgres

logs-redis: ## Follow dev Redis logs
	$(DEV_COMPOSE) logs -f redis

logs-mailpit: ## Follow dev Mailpit logs
	$(DEV_COMPOSE) logs -f mailpit

psql: ## Open psql shell in dev PostgreSQL
	$(DEV_COMPOSE) exec postgres sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

redis-cli: ## Open redis-cli in dev Redis
	$(DEV_COMPOSE) exec redis redis-cli

clean: ## Stop dev infra and REMOVE dev volumes (destructive)
	$(DEV_COMPOSE) down -v

##@ Production & Demo Stack (docker-compose.prod.yml)

secrets: ## Generate local secrets into gitignored .env
	bash scripts/generate-secrets.sh

demo-up: ## Ensure .env exists with local secrets and start full stack
	bash scripts/demo-up.sh

demo-down: prod-down ## Stop full demo/prod stack

prod-build: ## Build production API and Web images via compose
	$(PROD_COMPOSE) build

prod-up: ## Build and start full stack (postgres, redis, api, web)
	$(PROD_COMPOSE) up -d --build

prod-down: ## Stop full stack containers
	$(PROD_COMPOSE) down

prod-restart: ## Restart full stack containers
	$(PROD_COMPOSE) restart

prod-ps: ## Show full stack container status
	$(PROD_COMPOSE) ps

prod-logs: ## Follow full stack logs (optional SERVICE=<name>)
	$(PROD_COMPOSE) logs -f $(SERVICE)

prod-shell-api: ## Open shell inside prod API container
	$(PROD_COMPOSE) exec api sh

prod-shell-web: ## Open shell inside prod Web container
	$(PROD_COMPOSE) exec web sh

prod-psql: ## Open psql shell in prod PostgreSQL
	$(PROD_COMPOSE) exec postgres sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

prod-redis-cli: ## Open redis-cli in prod Redis
	$(PROD_COMPOSE) exec redis redis-cli

prod-db-push: ## Push Prisma schema in running API container
	$(PROD_COMPOSE) exec api ./node_modules/.bin/prisma db push --skip-generate

prod-seed-demo: ## Run idempotent demo seed in running API container
	$(PROD_COMPOSE) exec api node dist/src/scripts/seed-demo.js

prod-health: ## Check API /health, /ready, and Web /nginx-health
	@echo "Checking API /health..."
	@curl -fsS http://127.0.0.1:$(API_PORT)/health && echo ""
	@echo "Checking API /ready..."
	@curl -fsS http://127.0.0.1:$(API_PORT)/ready && echo ""
	@echo "Checking Web /nginx-health..."
	@curl -fsS http://127.0.0.1:$(WEB_PORT)/nginx-health

prod-clean: ## Stop full stack and REMOVE prod volumes (destructive)
	$(PROD_COMPOSE) down -v

##@ Standalone Image Builds & Validation

build-api: ## Build standalone API Docker image
	docker build -f apps/api/Dockerfile -t $(API_IMAGE) .

build-web: ## Build standalone Web Docker image
	docker build -f apps/web/Dockerfile -t $(WEB_IMAGE) .

config: ## Validate dev and prod docker-compose configs
	$(DEV_COMPOSE) config >/dev/null && echo "$(DEV_FILE): OK"
	$(PROD_COMPOSE) config >/dev/null && echo "$(PROD_FILE): OK"
