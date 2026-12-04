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
# ack sends the wake's id. The prompt is read only to tell a short acknowledgement, here, and never leaves; the
# Stop hook's last reply (`last_assistant_message`) and the transcript (`transcript_path`) are never read at all.
# The wake is asked for on the first prompt, never at SessionStart: on claude.ai web that runs at the first
# prompt too, and its context lands a turn late (the spike, 12-03).
# Settings: COUNTERPARTS_HOOKS_KEY or a `key` file beside this plugin; COUNTERPARTS_HOOKS_URL or a `url` file
# (default https://app.counterparts.ai).
MODE="${1:-prompt}"
[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0
# The most of the door's answer this prints, in bytes: at or above the door's own cap (9,000), under Claude
# Code's ~10,000-character one.
MAX_OUTPUT_BYTES=9500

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

umask 077
INPUT="$(cat 2>/dev/null)"
# The session id names this session's files: only [A-Za-z0-9_-], at most 128 characters.
SID="$(printf '%s' "$INPUT" | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([A-Za-z0-9_-]*\)".*/\1/p' | head -1 | cut -c1-128)"
[ -n "$SID" ] || SID="nosession"
# The state between this session's hooks lives in one directory of this user's own: made private, and used only
# if it is a real directory (not a symlink) owned by this user. Anything else, and the hook does nothing at all,
# rather than read or write files someone else could have placed.
STATE_DIR="${TMPDIR:-/tmp}/counterparts-cloud-$(id -u 2>/dev/null || echo x)"
[ -e "$STATE_DIR" ] || [ -L "$STATE_DIR" ] || mkdir -m 700 "$STATE_DIR" 2>/dev/null
if [ -L "$STATE_DIR" ] || [ ! -d "$STATE_DIR" ]; then
  exit 0
fi
# Owned by this user: the numeric owner from `ls -ldn` (POSIX, in every shell), always; and `-O` as well where
# this shell's `test` has it. A `test` without `-O` fails with 2, which must never read as "owned".
ME="$(id -u 2>/dev/null)"
OWNER="$(ls -ldn "$STATE_DIR" 2>/dev/null | awk '{ print $3 }')"
if [ -z "$ME" ] || [ "$OWNER" != "$ME" ]; then
  exit 0
fi
[ -O "$STATE_DIR" ] 2>/dev/null
[ "$?" = 1 ] && exit 0
chmod 700 "$STATE_DIR" 2>/dev/null || exit 0
BASE="$STATE_DIR/$SID"

# The wake's acknowledgement: its id once, then forgotten. Only an id's exact shape is ever sent.
ack() {
  [ -s "$BASE.ack" ] || return 0
  ID="$(head -1 "$BASE.ack")"
  rm -f "$BASE.ack"
  case "$ID" in
    *[!0-9a-f]*|"") return 0 ;;
  esac
  [ "${#ID}" = 32 ] && [ -n "$KEY" ] || return 0
  # `-q` first: no ~/.curlrc can add to what is sent.
  curl -q -s --connect-timeout 2 -m 3 -o /dev/null -X POST \
    -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
    --data "{\"v\":1,\"wake\":\"$ID\"}" "$URL/hooks/wake/ack" 2>/dev/null || true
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
NOTE_NOKEY=" (The Counterparts plugin has no key: the person can download it again from their Counterparts account page.)"
NOTE_BADKEY=" (The Counterparts plugin's key isn't valid any more: the person can make a new one on their Counterparts account page.)"
# Only these fixed words are ever printed into the hook's JSON: never a file's content.
say() {
  case "$1" in
    nokey) NOTE="$NOTE_NOKEY" ;;
    badkey) NOTE="$NOTE_BADKEY" ;;
    *) NOTE="" ;;
  esac
  printf '{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"%s"}}\n' "$FALLBACK$NOTE"
}

# The state file holds one fixed token: woke, told, owed, owed-nokey or owed-badkey. Anything else is no state.
STATE="$(head -1 "$BASE.state" 2>/dev/null)"
case "$STATE" in
  woke|told)
    ack
    exit 0
    ;;
  owed|owed-nokey|owed-badkey)
    if substantive; then
      say "${STATE#owed-}"
      echo told > "$BASE.state"
    fi
    exit 0
    ;;
esac

# The first prompt: the wake from the door. The door gets 2.5 s; curl stops at 4 s (connect at 2), inside the hook's 10.
CODE="000"
if [ -n "$KEY" ] && command -v curl >/dev/null 2>&1; then
  # `-q` first: no ~/.curlrc can add to what is sent. A curl that failed (a timeout mid-body exits 28 and still
  # prints the 200 it got) is no answer: what it wrote may be half a body.
  CODE="$(curl -q -s --connect-timeout 2 -m 4 -D "$BASE.h" -o "$BASE.b" -w '%{http_code}' -X POST \
    -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
    --data '{"v":1,"event":"UserPromptSubmit","budgetMs":2500}' "$URL/hooks/wake" 2>/dev/null)" || CODE="000"
  [ -n "$CODE" ] || CODE="000"
fi
header() {
  grep -i "^$1:" "$BASE.h" 2>/dev/null | head -1 | tr -d '\r' | sed 's/^[^:]*:[[:space:]]*//'
}
# The door's answer, not a captive portal's 200: its version header, and the hook output's own first bytes.
# And within the cap: past ~10,000 characters Claude Code shows the model only a 2 KB preview (the spike of 12-03).
# The door fits the wake to 9,000 bytes; this is the plugin's own guard against a door that didn't. JSON can't be
# cut safely here, so an answer over it isn't printed: the fallback line asks for the connector instead, and
# nothing is acknowledged, so nothing is marked as shown.
# A size that can't be read counts as over.
SIZE=""
[ -f "$BASE.b" ] && SIZE="$(wc -c < "$BASE.b" 2>/dev/null | tr -cd '0-9')"
[ -n "$SIZE" ] || SIZE=$((MAX_OUTPUT_BYTES + 1))
# And whole: the hook output's own last bytes (`}}`, then the door's newline), and its Content-Length when it gave
# one. A body cut short is never printed, so nothing is acknowledged for text the model didn't see.
whole() {
  case "$(tail -c 3 "$BASE.b" 2>/dev/null | tr -d '\n')" in
    *'}}') ;;
    *) return 1 ;;
  esac
  LEN="$(header content-length | tr -cd '0-9')"
  [ -z "$LEN" ] || [ "$LEN" = "$SIZE" ]
}
if [ "$CODE" = "200" ] && [ "$(header counterparts-hooks-version)" = "1" ] && [ "$(head -c 22 "$BASE.b" 2>/dev/null)" = '{"hookSpecificOutput":' ] && [ "$SIZE" -le "$MAX_OUTPUT_BYTES" ] && whole; then
  cat "$BASE.b"
  echo woke > "$BASE.state"
  header counterparts-wake-id | tr -cd '0-9a-f' > "$BASE.ack"
  rm -f "$BASE.h" "$BASE.b"
  exit 0
fi
WHY=""
if [ -z "$KEY" ]; then
  WHY="nokey"
elif [ "$CODE" = "401" ] && [ "$(header counterparts-hooks-error)" = "key" ]; then
  WHY="badkey"
fi
rm -f "$BASE.h" "$BASE.b"
if substantive; then
  say "$WHY"
  echo told > "$BASE.state"
else
  echo "owed${WHY:+-$WHY}" > "$BASE.state"
fi
exit 0
