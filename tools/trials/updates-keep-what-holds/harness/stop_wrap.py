"""Stop-hook wrapper for the memory build (deviation D2 in PREREG.md).
Runs the real Counterparts Stop hook unchanged and passes its output through. Only on the LAST user message of a
past session (the harness sets FORCE_ASK_FILE), if the product's pacer did not ask on this Stop and this is not the
re-fired Stop, it delivers the product's own ask text (hooks.ts#stopAsk, via force_ask.ts) in the product's own
envelope (hookSpecificOutput.additionalContext), so every past session is written up by the model, in context.
"""
import json, os, subprocess, sys
raw = sys.stdin.read()
p = subprocess.run(sys.argv[1:], input=raw, capture_output=True, text=True)
out = p.stdout
flag = os.environ.get("FORCE_ASK_FILE")
try:
    payload = json.loads(raw)
except Exception:
    payload = {}
log = os.environ.get("FORCE_ASK_LOG")
if flag and os.path.exists(flag) and payload.get("stop_hook_active") is not True:
    if "additionalContext" in out:
        note = "product-asked"
    else:
        sid = payload.get("session_id", "")
        chapter = open(flag).read().strip() or "1"
        here = os.path.dirname(os.path.abspath(__file__))
        bun = sys.argv[1]  # the real hook command starts with the bun binary
        # 12-21: pass the arm's package (from the hook's --config=<pkg>/src/adapters/...) so the ask is the arm's own wording
        pkg = next((a.split("=", 1)[1].split("/src/adapters/")[0] for a in sys.argv[1:]
                    if a.startswith("--config=") and "/src/adapters/" in a), "")
        ask = subprocess.run([bun, "--no-env-file", "run", os.path.join(here, "force_ask.ts"), sid, chapter, pkg],
                             capture_output=True, text=True).stdout
        out = json.dumps({"systemMessage": "Counterparts: asking the assistant to write up this session's memories.",
                          "hookSpecificOutput": {"hookEventName": "Stop", "additionalContext": ask}})
        note = "forced"
    os.remove(flag)
    if log:
        with open(log, "a") as f:
            f.write(json.dumps({"session": payload.get("session_id"), "stop": note}) + "\n")
sys.stdout.write(out)
sys.stderr.write(p.stderr)
sys.exit(p.returncode)
