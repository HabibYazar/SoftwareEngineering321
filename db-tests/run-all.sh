#!/bin/sh
set -eu

count=0
for file in /db-tests/*_tests.sql; do
  if [ ! -f "$file" ]; then
    echo "No SQL test files found" >&2
    exit 1
  fi
  echo "=== Running $file ==="
  psql -X -v ON_ERROR_STOP=1 -f "$file"
  count=$((count + 1))
done
echo "Passed $count SQL test files"
