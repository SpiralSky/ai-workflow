#!/usr/bin/env bash
# Build the grading environment from root context, then use the production self-check.
set -euo pipefail

usage() {
  printf '%s\n' 'Usage: npm run check:admission -- [--dry-run] [<problem-id> ...]' \
    'No IDs: check all problems. Requires npm ci, Docker build/network/socket access; no model account.'
}

dry_run=false
ids=()
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=true ;;
    --help|-h) usage; exit 0 ;;
    -*) printf 'Unknown option: %s\n' "$arg" >&2; usage >&2; exit 2 ;;
    *) ids+=("$arg") ;;
  esac
done

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

# Quoted arrays preserve problem IDs; dry-run prints the exact commands without executing them.
run() {
  if "$dry_run"; then
    printf '%q ' "$@"
    printf '\n'
  else
    "$@"
  fi
}

if ! "$dry_run"; then
  if [[ ! -d node_modules/tsx ]]; then
    printf '%s\n' 'Missing Node dependencies: run npm ci at the repository root.' >&2
    exit 1
  fi
  # Fail early with Docker's actual context/socket diagnostic, before building anything.
  docker info > /dev/null
fi
run docker build -t aiw-base:latest -f experiments/docker/aiw-base/Dockerfile .
run node --import tsx packages/runner/src/cli.ts problems check "${ids[@]}"
