.PHONY: help install setup dev backend frontend seed test test-offline test-aws test-frontend test-e2e typecheck build clean generate-types langfuse langfuse-stop langfuse-logs

.DEFAULT_GOAL := help

help: ## Show this help message
	@echo "AI Refund Request Processor - Available Make Targets:"
	@awk 'BEGIN {FS = ":.*?## "} /^[a-zA-Z_-]+:.*?## / {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

setup: install seed ## Install dependencies and seed mock DynamoDB orders

install: ## Install backend and frontend dependencies
	cd backend && uv sync
	cd frontend && npm install

backend: ## Start FastAPI backend server with auto-reload (http://127.0.0.1:8000)
	cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

frontend: ## Start Vite frontend development server (http://127.0.0.1:5173)
	cd frontend && npm run dev

langfuse: ## Start local Langfuse tracing server and PostgreSQL via Docker Compose (http://localhost:3000)
	docker compose -f docker-compose.langfuse.yml up -d

langfuse-stop: ## Stop local Langfuse tracing server and PostgreSQL containers
	docker compose -f docker-compose.langfuse.yml stop

langfuse-logs: ## Follow logs of local Langfuse and PostgreSQL containers
	docker compose -f docker-compose.langfuse.yml logs -f

dev: ## Instructions to run backend, frontend, and Langfuse concurrently
	@echo "Starting development environment:"
	@echo "  Option 1 (PowerShell): .\\start.ps1 (automatically starts Docker, Langfuse, Backend, and Frontend)"
	@echo "  Option 2 (Make):       make langfuse && make backend (Terminal 1) && make frontend (Terminal 2)"

stop: ## Stop running services (PowerShell: .\\start.ps1 -Mode stop)
	@pwsh -File .\start.ps1 -Mode stop

seed: ## Seed mock orders in DynamoDB table
	cd backend && uv run python -m app.db.seed

test: test-offline test-frontend ## Run all offline backend and frontend tests

test-offline: ## Run backend offline unit and integration tests (pytest -m 'not aws')
	cd backend && uv run pytest -m "not aws"

test-aws: ## Run backend live AWS integration tests (pytest -m 'aws')
	cd backend && uv run pytest -m "aws"

test-frontend: ## Run frontend unit and component tests (vitest)
	cd frontend && npm run test:run

test-e2e: ## Run Playwright browser end-to-end tests
	cd frontend && npm run test:e2e

typecheck: ## Run frontend TypeScript strict typecheck (tsc --noEmit)
	cd frontend && npm run typecheck

generate-types: ## Regenerate frontend TypeScript types from openapi.yaml
	cd frontend && npm run generate:types

build: ## Build frontend production bundle into frontend/dist
	cd frontend && npm run build

clean: ## Clean cache directories, build artifacts, and test reports
	rm -rf frontend/dist frontend/node_modules/.vite frontend/playwright-report frontend/test-results
	find . -type d -name "__pycache__" -exec rm -rf {} + 2>/dev/null || true
	find . -type d -name ".pytest_cache" -exec rm -rf {} + 2>/dev/null || true
