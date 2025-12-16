#!/usr/bin/env bash
set -euo pipefail

PROJECT_NAME=${COMPOSE_PROJECT_NAME:-hypertube}

if command -v docker-compose >/dev/null 2>&1; then
  COMPOSE_BIN="docker-compose"
else
  COMPOSE_BIN="docker compose"
fi

usage() {
  cat <<EOF
Usage: $0 <command> [args]

Commands:
  prod|up      Build and start all services in detached mode
  dev          Start services in foreground (useful for quick dev)
  build        Build images without starting
  down         Stop services (keep volumes)
  clean        Stop compose stack AND remove all Docker containers and volumes (destructive)
  ps           Show compose services status
  logs [svc]   Tail logs (optional service name)
  restart svc  Restart a specific service
  reset-db     Drop the database volume to start fresh
  sync         Generate backend/.env and frontend/.env from root .env
  seed-demo    Seed demo data with 50 random users
EOF
}

cmd=${1:-help}

case "$cmd" in
  prod|up)
    ${COMPOSE_BIN} -f docker-compose.yml up -d --build
    ;;
  dev)
    ${COMPOSE_BIN} -f docker-compose.yml -f docker-compose.dev.yml up --build backend-dev frontend-dev db qbittorrent
    ;;
  build)
    ${COMPOSE_BIN} -f docker-compose.yml -f docker-compose.dev.yml build
    ;;
  down)
    ${COMPOSE_BIN} -f docker-compose.yml -f docker-compose.dev.yml down
    ;;
  clean)
    echo "Stopping compose stack..."
    ${COMPOSE_BIN} -f docker-compose.yml -f docker-compose.dev.yml down -v --remove-orphans || true
    echo "Removing ALL Docker containers..."
    docker ps -aq | xargs -r docker rm -f
    echo "Removing ALL Docker volumes..."
    docker volume ls -q | xargs -r docker volume rm -f
    echo "Pruning unused Docker networks..."
    docker network prune -f >/dev/null
    ;;
  ps)
    ${COMPOSE_BIN} -f docker-compose.yml -f docker-compose.dev.yml ps
    ;;
  logs)
    shift || true
    ${COMPOSE_BIN} -f docker-compose.yml -f docker-compose.dev.yml logs -f --tail=200 "$@"
    ;;
  restart)
    service=${2:-}
    if [[ -z "$service" ]]; then
      echo "Service name required" >&2
      exit 1
    fi
    ${COMPOSE_BIN} -f docker-compose.yml -f docker-compose.dev.yml restart "$service"
    ;;
  reset-db)
    volume="${PROJECT_NAME}_db-data"
    echo "Stopping services and removing volume: $volume"
    ${COMPOSE_BIN} -f docker-compose.yml -f docker-compose.dev.yml down
    docker volume rm -f "$volume"
    ;;
  sync|sync-env)
    ./scripts/sync-env.sh
    ;;
  seed-demo)
    ${COMPOSE_BIN} -f docker-compose.yml -f docker-compose.dev.yml run --rm backend-dev sh -lc "npm install && node scripts/seed-demo-data.js --users 50"
    ;;
  *)
    usage
    exit 1
    ;;
esac
