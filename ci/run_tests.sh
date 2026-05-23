#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
deno task check
deno task lint
deno task test
echo "All checks passed."
