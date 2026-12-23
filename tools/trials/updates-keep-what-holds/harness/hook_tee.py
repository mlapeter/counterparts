"""Hook wrapper for the cp arm. Runs the product's hook command (argv) unchanged and passes its output through.

1. STORY TIME FOR THE HOST'S TRANSCRIPT (deviation D4). Counterparts runs on the pinned story clock (clock-pin.ts), but
   `claude` itself does not (it ignores BUN_OPTIONS), so Claude Code stamps its transcript in real 2026 time. The
   product's prompt gate (lifecycle.ts#gatePrompts / matchMarks, also used by transcript search) checks each prompt's
   send time against the on-marker the UserPromptSubmit hook wrote (story time, 5 s window), so every prompt read as
   "late" and was refused: nothing captured, nothing searchable. Before the hook runs, every real-time `"timestamp"`
   in the session's transcript is moved by this call's offset (RVM_CLOCK_OFFSET_MS) into story time, in place and at
   the same length (same inode, so Claude Code's appends land after it). Story years are < 2000, so a line already
   moved is never moved twice. As if the host's own clock were pinned too.
2. $HOOK_TEE_LOG: what the hook was given and answered, one JSON line per event (evidence only).
"""
import json, os, re, subprocess, sys, time
from datetime import datetime, timedelta, timezone

TS = re.compile(rb'("timestamp"\s*:\s*")(2\d{3}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z)(")')
# epoch-ms fields Claude Code writes (sentAtMs: when a prompt was sent, which the gate prefers; startTime: a run's stats)
MS = re.compile(rb'("(?:sentAtMs|startTime)"\s*:\s*)(1\d{12})(?=[,}\s])')


def shift_file(path, offset_ms):
    """Move every real-time (year >= 2000) "timestamp" in a transcript into story time, in place. Returns count."""
    if not path or not os.path.exists(path) or not offset_ms:
        return 0
    n = [0]

    # Trial fix (2026-12-23): this copy's story is in 2026 too, so "year >= 2000" can't tell a moved line from a new one.
    # Only a time within a day of the real clock is moved, once.
    now = time.time()

    def one(m):
        raw = m.group(2).decode()
        fmt = "%Y-%m-%dT%H:%M:%S.%fZ" if "." in raw else "%Y-%m-%dT%H:%M:%SZ"
        t = datetime.strptime(raw, fmt).replace(tzinfo=timezone.utc)
        if abs(t.timestamp() - now) > 86400:
            return m.group(0)
        t += timedelta(milliseconds=offset_ms)
        new = t.strftime("%Y-%m-%dT%H:%M:%S.") + f"{t.microsecond // 1000:03d}Z" if "." in raw else t.strftime("%Y-%m-%dT%H:%M:%SZ")
        if len(new) != len(raw):
            return m.group(0)
        n[0] += 1
        return m.group(1) + new.encode() + m.group(3)

    def ms(m):
        if abs(int(m.group(2)) / 1000 - now) > 86400:
            return m.group(0)
        v = int(m.group(2)) + offset_ms
        new = f"{round(v / 1000)}e3".encode()  # same length as the 13 digits it replaces; JSON reads it as ms
        if len(new) != len(m.group(2)):
            return m.group(0)
        n[0] += 1
        return m.group(1) + new

    with open(path, "r+b") as f:
        data = f.read()
        out = MS.sub(ms, TS.sub(one, data))
        if n[0] and len(out) == len(data):
            f.seek(0)
            f.write(out)
            f.flush()
    return n[0]


if __name__ == "__main__":
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw)
    except Exception:
        payload = {}
    moved = 0
    try:
        moved = shift_file(payload.get("transcript_path"), int(os.environ.get("RVM_CLOCK_OFFSET_MS", "0")))
    except Exception as e:  # never the hook's problem
        sys.stderr.write(f"[story] transcript shift failed: {e}\n")
    p = subprocess.run(sys.argv[1:], input=raw, capture_output=True, text=True)
    log = os.environ.get("HOOK_TEE_LOG")
    if log:
        with open(log, "a") as f:
            f.write(json.dumps({"t": time.strftime("%H:%M:%S"), "event": payload.get("hook_event_name"),
                                "session": payload.get("session_id"), "stop_hook_active": payload.get("stop_hook_active"),
                                "moved": moved, "code": p.returncode, "stdout": p.stdout,
                                "stderr": p.stderr[-2000:]}) + "\n")
    sys.stdout.write(p.stdout)
    sys.stderr.write(p.stderr)
    sys.exit(p.returncode)
