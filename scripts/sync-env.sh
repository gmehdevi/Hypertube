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

tmdb_flag=""

while IFS= read -r line; do
  line="${line#"${line%%[![:space:]]*}"}"
  [[ -z "$line" || "$line" =~ ^\s*# ]] && continue

  if [[ "$line" == ENABLE_TMDB=* ]]; then
    tmdb_flag="${line#ENABLE_TMDB=}"
  fi

  if [[ "$line" == VITE_* ]]; then
    echo "$line" >> "$FRONTEND_ENV"
  else
    echo "$line" >> "$BACKEND_ENV"
  fi
done < "$ROOT_ENV"

if [[ -n "$tmdb_flag" ]]; then
  echo "VITE_ENABLE_TMDB=$tmdb_flag" >> "$FRONTEND_ENV"
fi

echo "Synced env vars:"
echo "  -> $BACKEND_ENV"
echo "  -> $FRONTEND_ENV"
