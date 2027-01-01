#!/bin/bash
# The claude.ai prompt Anthropic publishes for Sonnet 5.5 (its newest block), saved to the trial's temp folder. Not committed: its hash (before the date is filled in) is in PLAN.md.
set -eu
mkdir -p "$TRIAL_ROOT/first-chat-run"
OUT="$TRIAL_ROOT/first-chat-run/claude-ai-prompt.txt"
curl -sfL -m 30 https://platform.claude.com/docs/en/release-notes/system-prompts/claude-sonnet-5-5.md \
  | awk '/^## /{n++} n==1' | sed -e '/^## /d' -e '/^```/d' -e "s/{{currentDateTime}}/$(date '+%A, %B %d, %Y')/" > "$OUT"
wc -c "$OUT"; shasum -a 256 "$OUT"
