#!/usr/bin/env bash
set -uo pipefail

mkdir -p artifacts
export COMPOSE_PROJECT_NAME="hms-smoke-${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-0}-$$"

cleanup() {
  local result=$?
  local startup_result=$result
  trap - EXIT
  docker compose logs --no-color > artifacts/backend-smoke-compose.log 2>&1 || true
  docker compose down --volumes --remove-orphans >> artifacts/backend-smoke-compose.log 2>&1
  local cleanup_result=$?
  if (( result == 0 && cleanup_result != 0 )); then
    result=$cleanup_result
  fi
  printf 'startup_status=%s\nexit_status=%s\ncleanup_status=%s\n' "$startup_result" "$result" "$cleanup_result" > artifacts/backend-smoke-status.txt
  exit "$result"
}
trap cleanup EXIT

docker compose up --build --wait --wait-timeout 240 backend
