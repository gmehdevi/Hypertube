#!/usr/bin/env bash
set -euo pipefail

ROOT_ENV="${1:-.env}"
BACKEND_ENV="backend/.env"
FRONTEND_ENV="frontend/.env"

if [[ ! -f "$ROOT_ENV" ]]; then
  echo "Missing $ROOT_ENV. Copy .env.example to .env and fill values." >&2
  exit 1
fi

mkdir -p backend frontend
> "$BACKEND_ENV"
> "$FRONTEND_ENV"

while IFS= read -r line; do
  # trim leading spaces for reliable checks
  line="${line#"${line%%[![:space:]]*}"}"
  [[ -z "$line" || "$line" =~ ^\s*# ]] && continue
  if [[ "$line" == VITE_* ]]; then
    echo "$line" >> "$FRONTEND_ENV"
  else
    echo "$line" >> "$BACKEND_ENV"
  fi
done < "$ROOT_ENV"

echo "Synced env vars:"
echo "  -> $BACKEND_ENV"
echo "  -> $FRONTEND_ENV"
