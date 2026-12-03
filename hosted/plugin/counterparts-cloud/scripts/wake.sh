#!/bin/sh
# Counterparts in Claude's cloud sessions (PLG1, 2026-12-03): the wake on the first prompt, acknowledged after.
#
#   wake.sh prompt   (UserPromptSubmit) first prompt of a session: ask hosted's hooks door for the wake and print
#                    it as the hook's output (the door answers in that shape already, so nothing here parses or
#                    escapes JSON). Hosted unreachable: one line asking Claude to use the Counterparts connector
#                    instead, skipped on a short acknowledgement ("ok", "thanks") and given on the next real prompt.
#                    Later prompts: nothing, except to acknowledge a wake the Stop hook didn't.
#   wake.sh stop     (Stop) acknowledge the wake once the first reply is done, so hosted marks it as shown.
#
# Runs only in a cloud session (CLAUDE_CODE_REMOTE=true), so it never fires beside a local install.
# Sends no conversation text: outbound is the key, the protocol version, the event name and a time budget; the
# ack sends the wake's id. The prompt is read only to tell a short acknowledgement, here, and never leaves.
# Settings: COUNTERPARTS_HOOKS_KEY or a `key` file beside this plugin; COUNTERPARTS_HOOKS_URL or a `url` file
# (default https://app.counterparts.ai).
MODE="${1:-prompt}"
[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0

ROOT="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "$0")/.." 2>/dev/null && pwd)}"
URL="${COUNTERPARTS_HOOKS_URL:-}"
[ -n "$URL" ] || URL="$(head -1 "$ROOT/url" 2>/dev/null | tr -d '\r\n ')"
[ -n "$URL" ] || URL="https://app.counterparts.ai"
case "$URL" in
  https://*|http://127.0.0.1:*|http://localhost:*) ;;
  *) URL="https://app.counterparts.ai" ;;
esac
URL="${URL%/}"
KEY="${COUNTERPARTS_HOOKS_KEY:-}"
[ -n "$KEY" ] || KEY="$(head -1 "$ROOT/key" 2>/dev/null | tr -d '\r\n ')"
# Only a key's shape goes into a header.
case "$KEY" in
  cph_*) [ "$(printf '%s' "$KEY" | tr -cd 'A-Za-z0-9_-')" = "$KEY" ] || KEY="" ;;
  *) KEY="" ;;
esac

INPUT="$(cat 2>/dev/null)"
SID="$(printf '%s' "$INPUT" | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([A-Za-z0-9_-]*\)".*/\1/p' | head -1)"
[ -n "$SID" ] || SID="nosession"
STATE_DIR="${TMPDIR:-/tmp}/counterparts-cloud"
mkdir -p "$STATE_DIR" 2>/dev/null && chmod 700 "$STATE_DIR" 2>/dev/null
BASE="$STATE_DIR/$SID"

# The wake's acknowledgement: its id once, then forgotten.
ack() {
  [ -s "$BASE.ack" ] || return 0
  ID="$(head -1 "$BASE.ack" | tr -cd '0-9a-f')"
  rm -f "$BASE.ack"
  [ "${#ID}" = 32 ] && [ -n "$KEY" ] || return 0
  curl -s --connect-timeout 2 -m 3 -o /dev/null -X POST \
    -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
    --data "{\"v\":1,\"wake\":\"$ID\"}" "$URL/hooks/wake/ack" 2>/dev/null
  return 0
}

if [ "$MODE" = "stop" ]; then
  ack
  exit 0
fi

# A short acknowledgement gets no fallback line (a connector call there costs a round trip and buys nothing).
substantive() {
  P="$(printf '%s' "$INPUT" | sed -n -E 's/.*"prompt"[[:space:]]*:[[:space:]]*"(([^"\\]|\\.)*)".*/\1/p' | head -1)"
  W="$(printf '%s' "$P" | tr 'A-Z' 'a-z' | tr -c 'a-z ' ' ' | tr -s ' ' | sed 's/^ //; s/ $//')"
  [ -n "$W" ] || return 1
  [ "${#W}" -le 24 ] || return 0
  case "$W" in
    ok|okay|k|kk|thanks|thank\ you|thanks\ a\ lot|thx|ty|yes|yep|yeah|yup|no|nope|sure|cool|great|nice|perfect|done|good|got\ it|sounds\ good|ok\ thanks|okay\ thanks|ok\ thank\ you|lol|hi|hello|hey) return 1 ;;
  esac
  return 0
}

FALLBACK="Counterparts memory: this person's memory couldn't be brought into this conversation automatically. Before you answer, call the Counterparts connector's wake tool once and use what it brings; if there's no Counterparts connector here, carry on without it."
say() {
  printf '{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"%s"}}\n' "$1"
}

STATE="$(head -1 "$BASE.state" 2>/dev/null)"
case "$STATE" in
  woke|told)
    ack
    exit 0
    ;;
  owed*)
    if substantive; then
      say "$FALLBACK${STATE#owed}"
      echo told > "$BASE.state"
    fi
    exit 0
    ;;
esac

# The first prompt: the wake from the door. The door gets 2.5 s; curl stops at 4 s (connect at 2), inside the hook's 10.
CODE="000"
if [ -n "$KEY" ] && command -v curl >/dev/null 2>&1; then
  CODE="$(curl -s --connect-timeout 2 -m 4 -D "$BASE.h" -o "$BASE.b" -w '%{http_code}' -X POST \
    -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
    --data '{"v":1,"event":"UserPromptSubmit","budgetMs":2500}' "$URL/hooks/wake" 2>/dev/null)"
  [ -n "$CODE" ] || CODE="000"
fi
header() {
  grep -i "^$1:" "$BASE.h" 2>/dev/null | head -1 | tr -d '\r' | sed 's/^[^:]*:[[:space:]]*//'
}
# The door's answer, not a captive portal's 200: its version header, and the hook output's own first bytes.
if [ "$CODE" = "200" ] && [ "$(header counterparts-hooks-version)" = "1" ] && [ "$(head -c 22 "$BASE.b" 2>/dev/null)" = '{"hookSpecificOutput":' ]; then
  cat "$BASE.b"
  echo woke > "$BASE.state"
  header counterparts-wake-id | tr -cd '0-9a-f' > "$BASE.ack"
  rm -f "$BASE.h" "$BASE.b"
  exit 0
fi
NOTE=""
if [ -z "$KEY" ]; then
  NOTE=" (The Counterparts plugin has no key: the person can download it again from their Counterparts account page.)"
elif [ "$CODE" = "401" ] && [ "$(header counterparts-hooks-error)" = "key" ]; then
  NOTE=" (The Counterparts plugin's key isn't valid any more: the person can make a new one on their Counterparts account page.)"
fi
rm -f "$BASE.h" "$BASE.b"
if substantive; then
  say "$FALLBACK$NOTE"
  echo told > "$BASE.state"
else
  echo "owed$NOTE" > "$BASE.state"
fi
exit 0
