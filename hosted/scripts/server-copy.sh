#!/usr/bin/env bash
# server-copy.sh copy|check|back : runs server-copy.cjs on the live server (Railway), its text in the command itself.
# What each does, the way back and when the copy has to go: server-copy.md beside this.
set -euo pipefail
case "${1:-}" in copy|check|back) ;; *) echo "usage: server-copy.sh copy|check|back" >&2; exit 2 ;; esac
B=$(gzip -9 < "$(cd "$(dirname "$0")" && pwd)/server-copy.cjs" | base64 | tr -d '\n')
LINE="echo $B | base64 -d | gzip -d | node --no-warnings - $1"
if [[ -n ${COPY_DOCKER:-} ]]; then exec docker exec ${COPY_KEEP_FREE_GB:+-e COPY_KEEP_FREE_GB} "$COPY_DOCKER" sh -c "$LINE"; fi # a local container, for the trial
exec railway ssh --service counterparts "$LINE"
