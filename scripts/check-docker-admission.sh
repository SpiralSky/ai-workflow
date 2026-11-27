#!/usr/bin/env bash
# Build the grading environment from root context, then use the production self-check.
set -euo pipefail

usage() {
  printf '%s\n' 'Usage: npm run check:admission -- [--dry-run] [<problem-id> ...]' \
    'No IDs: check all problems. Requires npm ci, Docker or Podman, and build-time network access; no model account.' \
    'ENGINE=docker (default) or ENGINE=podman.'
}

engine="${ENGINE-docker}"
case "$engine" in
  docker) base_image=aiw-base:latest ;;
  podman) base_image=localhost/aiw-base:latest ;;
  *) printf 'Invalid ENGINE %q; expected docker or podman\n' "$engine" >&2; exit 2 ;;
esac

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
  # Surface the selected engine's configuration or connection diagnostic.
  "$engine" info > /dev/null
fi
run "$engine" build -t "$base_image" -f experiments/docker/aiw-base/Dockerfile .
run env "ENGINE=$engine" node --import tsx packages/runner/src/cli.ts problems check "${ids[@]}"
