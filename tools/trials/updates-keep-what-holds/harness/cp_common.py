"""The Counterparts arm's hermetic pieces (adapted from the 12-16 pilot's harness/common.py,
~/distribution/research/pilot-unasked-2026-12/harness/). Everything lives under story/work/wd/cp/:

  store/     the one Counterparts store (explicit --dir, COUNTERPARTS_REQUIRE_EXPLICIT_DIR=1)
  cfg/       claude-code.json + scopes.json (COUNTERPARTS_CONFIG)
  home/      ONE throwaway HOME for the chat's `claude -p`, the hooks, the MCP server and the nightly run's own
             `claude -p` children (only link back: Library/Keychains, so the night's children can log in too).
             Shared on purpose: Counterparts' transcript search reads <HOME>/.claude/projects, where her sessions are.
  days/, scenes-cp/   per-session settings, mcp configs, streams

The clock: clock-pin.ts is preloaded into every bun process Counterparts starts (BUN_OPTIONS), including the detached
nightly runner and its children's MCP servers (env is inherited). `claude` itself ignores BUN_OPTIONS (checked 12-17),
so only Counterparts sees story time. Times are Europe/London (config timeZone), the story's own zone.
"""
import json, os, shlex, sqlite3, subprocess, time
from datetime import datetime
from zoneinfo import ZoneInfo

import common as C

# Bench copy of the installed 0.4.9 with ONE patch (transcripts search: pre-1970 story times; see work/pkg/PATCH.md)
PKG = os.environ.get("STORY_CP_PKG") or os.path.join(C.WORK, "pkg", "node_modules", "counterparts")
HOOK = f"{PKG}/src/adapters/claude-code/bin/hook.ts"
SERVE = f"{PKG}/src/adapters/mcp/bin/serve.ts"
CLI = f"{PKG}/src/adapters/cli/bin/counterparts.ts"
PIN = os.path.join(C.H, "clock-pin.ts")
ZONE = "Etc/GMT"  # Europe/London is LMT (GMT-0:01:15) in 1822; plain GMT reads cleaner
TZ = ZoneInfo(ZONE)
CLAUDE_DIR = os.path.dirname(os.path.realpath(os.path.expanduser("~/.local/bin/claude")))
CLAUDE_BIN_DIR = os.path.expanduser("~/.local/bin")
REAL_STORE = os.path.expanduser("~/.counterparts")

# Outside every repo, no CLAUDE.md up the tree (checked 12-17). The same folder for her days and her scenes, so the
# product's folder rules (scope, transcript search) see one life.
SCOPE = os.environ.get("STORY_CP_SCOPE", "/private/tmp/claude-501/s/031342698792/scratchpad/story-scope")

MEM_ALL = ["remember", "recall", "status", "session_end", "chapter", "scope", "self_page", "dream", "reflect", "meet"]
MEM_TOOLS = [f"mcp__counterparts__{t}" for t in MEM_ALL]

ACCESS_MEM = ("You have your own memory (Counterparts): what it hands you at the start of the day and as you go, and "
              "its counterparts tools; use it whenever useful.")


def paths(bdir, arm="cp"):
    base = os.path.join(bdir, arm)
    return {"base": base, "store": os.path.join(base, "store"), "cfg": os.path.join(base, "cfg"),
            "home": os.path.join(base, "home"), "scope": SCOPE, "logsdb": os.path.join(base, "logs.db")}


def at_ms(date, hhmm):
    return int(datetime.fromisoformat(f"{date}T{hhmm}:00").replace(tzinfo=TZ).timestamp() * 1000)


def label(date, hhmm):
    d = datetime.fromisoformat(f"{date}T{hhmm}:00")
    return d.strftime("%A %-d %B %Y, ") + d.strftime("%-I:%M %p").lower()


def make_cfg(ps, name="Sam"):
    os.makedirs(ps["cfg"], exist_ok=True)
    cfg = {"dataDir": ps["store"], "injectionBudgetBytes": 9000, "identity": {"name": name}, "timeZone": ZONE,
           "dreaming": {"model": C.OPUS}}
    json.dump(cfg, open(os.path.join(ps["cfg"], "claude-code.json"), "w"), indent=1)
    sp = os.path.join(ps["cfg"], "scopes.json")
    if not os.path.exists(sp):
        json.dump({"version": 1, "scopes": {ps["scope"]: {"mode": "on", "since": "1800-01-01T00:00:00.000Z"}}},
                  open(sp, "w"), indent=1)
    return os.path.join(ps["cfg"], "claude-code.json")


def check_hermetic(ps):
    for k in ("store", "cfg", "home"):
        assert not os.path.realpath(ps[k]).startswith(os.path.realpath(REAL_STORE)), ps[k]
    up = ps["scope"]
    while up not in ("/", ""):
        assert not os.path.exists(os.path.join(up, "CLAUDE.md")), f"CLAUDE.md above the scope: {up}"
        assert not os.path.exists(os.path.join(up, ".git")), f"repo above the scope: {up}"
        up = os.path.dirname(up)


def cp_env(ps, cfg_path, offset_ms):
    """Environment of every Counterparts process (hook, MCP server, and what they start). ATTENDED: a person's
    terminal session (`cli`), as a Claude Code user's counterpart sees it; `claude -p` would otherwise read as headless,
    and a headless session leaves the night to someone else (hooks.ts#passesOnNight) — deviation D3."""
    return {"HOME": ps["home"], "COUNTERPARTS_CONFIG": cfg_path, "COUNTERPARTS_DATA_DIR": ps["store"],
            "COUNTERPARTS_REQUIRE_EXPLICIT_DIR": "1", "CLAUDE_PROJECT_DIR": ps["scope"], "TZ": ZONE,
            "RVM_CLOCK_OFFSET_MS": str(offset_ms), "BUN_OPTIONS": f"--preload={PIN}",
            "CLAUDE_CODE_ENTRYPOINT": "cli", "CLAUDE_CODE_SESSION_ATTENDED": "1",
            # the night's `claude -p` children are found on PATH (child.ts DEFAULT_HOST_COMMAND)
            "PATH": f"/usr/bin:/bin:{os.path.dirname(C.BUN)}:{CLAUDE_BIN_DIR}"}


def cp_server(ps, env):
    return {"command": C.BUN, "args": ["--no-env-file", f"--config={PKG}/src/adapters/empty-bunfig.toml", "run",
                                       SERVE, "--dir", ps["store"], "--scope", ps["scope"]], "env": env}


def hook_cmd(env, wrapper=None, tee=None):
    """The product's hook, run unchanged; `tee` logs what it was given and answered (hook_tee.py), `wrapper` is the
    forced write-up ask on a session's last Stop (stop_wrap.py, the pilot's deviation D2)."""
    if tee:
        env = dict(env, HOOK_TEE_LOG=tee)
    envs = " ".join(f"{k}={shlex.quote(v)}" for k, v in env.items())
    base = f"{C.BUN} --no-env-file --config={PKG}/src/adapters/empty-bunfig.toml run {HOOK}"
    if wrapper:
        base = f"python3 -I {wrapper} {base}"
    # always: hook_tee.py moves the host transcript into story time before the hook reads it (deviation D4)
    base = f"python3 -I {os.path.join(C.H, 'hook_tee.py')} {base}"
    return f"env {envs} {base}"


def hooks_settings(env, *, tee=None, force_flag=None, force_log=None, session_end=False):
    """SessionStart / UserPromptSubmit / Stop always; SessionEnd and the forced ask only on a session's LAST call
    (each `claude -p` exit fires SessionEnd, so the pilot put it on the last message only)."""
    wrapper = os.path.join(C.H, "stop_wrap.py")
    stop_env = dict(env)
    if force_log:
        stop_env["FORCE_ASK_LOG"] = force_log
    if force_flag:
        stop_env["FORCE_ASK_FILE"] = force_flag
    h = {"SessionStart": [{"hooks": [{"type": "command", "command": hook_cmd(env, tee=tee)}]}],
         "UserPromptSubmit": [{"hooks": [{"type": "command", "command": hook_cmd(env, tee=tee)}]}],
         "Stop": [{"hooks": [{"type": "command", "command": hook_cmd(stop_env, wrapper, tee=tee)}]}]}
    if session_end:
        h["SessionEnd"] = [{"hooks": [{"type": "command", "command": hook_cmd(env, tee=tee)}]}]
    return {"hooks": h}


def run_cp(prompt, *, ps, cfg, offset_ms, system, session, first, stream_path, tee, extra_mcp=None, extra_allowed=(),
           force_flag=None, force_log=None, last=False, budget="3", timeout=1200, model=None, prev_cost=0.0):
    """One `claude -p` turn of a Counterparts chat: hooks + MCP on her store, clock pinned (offset_ms),
    system prompt on every call (a resumed `claude -p` does not keep the first call's), --session-id then --resume.
    Writes settings/mcp beside the stream, appends one line to work/calls.jsonl with the call's OWN cost (the
    result's total_cost_usd is cumulative across --resume)."""
    env = cp_env(ps, cfg, offset_ms)
    stem = stream_path[:-len(".jsonl")]
    os.makedirs(os.path.dirname(stream_path), exist_ok=True)
    st = stem + ".settings.json"
    json.dump(hooks_settings(env, tee=tee, force_flag=force_flag, force_log=force_log, session_end=last), open(st, "w"))
    servers = {"counterparts": cp_server(ps, env)}
    servers.update(extra_mcp or {})
    mcp = stem + ".mcp.json"
    json.dump({"mcpServers": servers}, open(mcp, "w"))
    cmd = ["claude", "-p", "--model", model or C.OPUS, "--output-format", "stream-json", "--verbose",
           "--setting-sources", "project,local", "--strict-mcp-config", "--tools", "", "--max-budget-usd", budget,
           "--mcp-config", mcp, "--settings", st,
           "--append-system-prompt" if os.environ.get("STORY_CP_APPEND_SYS") == "1" else "--system-prompt", system,
           "--allowedTools", ",".join(MEM_TOOLS + list(extra_allowed))]
    cmd += ["--session-id", session] if first else ["--resume", session]
    os.makedirs(os.path.dirname(stream_path), exist_ok=True)
    t0 = time.time()
    try:
        with open(stream_path, "w") as out:
            p = subprocess.run(cmd, input=prompt, cwd=ps["scope"], stdout=out, stderr=subprocess.PIPE, text=True,
                               timeout=timeout, env=C.claude_env(ps["home"]))
        code, err = p.returncode, p.stderr
    except subprocess.TimeoutExpired:
        code, err = -9, "TIMEOUT"
    r = C.parse_stream(stream_path)
    # lines Claude Code wrote after this call's last hook (e.g. at exit) into story time too (deviation D4)
    import glob, hook_tee
    for tf in glob.glob(os.path.join(ps["home"], ".claude", "projects", "*", f"{session}.jsonl")):
        hook_tee.shift_file(tf, offset_ms)
    cum = r["cost_usd"] or 0.0
    r.update(seconds=round(time.time() - t0, 1), exit=code, stderr=(err or "")[-600:], cost_cumulative=cum,
             cost_usd=round(cum - prev_cost, 6))
    with open(os.path.join(C.WORK, "calls.jsonl"), "a") as f:
        f.write(json.dumps({k: r[k] for k in ("session_id", "cost_usd", "tokens_in", "cache_read", "cache_create",
                                              "tokens_out", "tool_calls", "seconds", "exit")}
                           | {"model": model or C.OPUS, "arm": "cp", "cost_cumulative": cum,
                              "stream": os.path.relpath(stream_path, C.S)}) + "\n")
    return r


def reply_before_stop(stream_path):
    """Her last text in a turn before the first Stop-hook continuation ("Stop says: ..."), or None when the stream has
    no text before one. A write-up ask continues the turn after her reply; what she says then is not her line."""
    last = None
    for ln in open(stream_path):
        try:
            e = json.loads(ln)
        except Exception:
            continue
        if e.get("type") == "system" and str(e.get("content", "")).startswith("Stop says") and last is not None:
            return last
        if e.get("type") == "assistant":
            for b in (e.get("message") or {}).get("content") or []:
                if b.get("type") == "text" and b.get("text", "").strip():
                    last = b["text"]
    return last


def our_procs(ps):
    """Counterparts processes still running for THIS store (hook workers, MCP servers, the nightly runner), found by
    the store path in their environment or arguments. Never matches Mike's own Counterparts."""
    out = subprocess.run(["ps", "-axE", "-ww", "-o", "pid=,command="], capture_output=True, text=True).stdout
    return [ln.strip()[:160] for ln in out.splitlines() if ps["store"] in ln and "ps -axE" not in ln]


def settle(ps, timeout_s=330, log=print):
    """Wait for this store's background Counterparts processes (the session-end worker) to finish."""
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        if not our_procs(ps):
            return round(time.time() - t0)
        time.sleep(5)
    log(f"  still running after {timeout_s}s: {our_procs(ps)[:3]}")
    return None


def cli(ps, cfg_path, offset_ms, *args, timeout=120):
    env = cp_env(ps, cfg_path, offset_ms)
    p = subprocess.run([C.BUN, "--no-env-file", f"--config={PKG}/src/adapters/empty-bunfig.toml", "run", CLI, *args,
                        "--dir", ps["store"]], capture_output=True, text=True, env=env, timeout=timeout,
                       cwd=ps["scope"])
    return p.returncode, p.stdout, p.stderr


def store_db(ps):
    for name in ("counterparts.sqlite",):
        f = os.path.join(ps["store"], name)
        if os.path.exists(f):
            return f
    for root, _, files in os.walk(ps["store"]):
        for f in files:
            if f.endswith(".db") and "index" not in f:
                return os.path.join(root, f)
    return None


def q(ps, sql, args=()):
    db = store_db(ps)
    if db is None:
        return []
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=10)
    try:
        return con.execute(sql, args).fetchall()
    finally:
        con.close()


def night_row(ps):
    try:
        r = q(ps, "SELECT value FROM meta WHERE key = 'dream.night'")
        return json.loads(r[0][0]) if r else None
    except Exception:
        return None


def wait_night(ps, before_run, timeout_s=75 * 60, poll=20, log=print):
    """Wait for a night run newer than `before_run` to leave `started`. Returns the row (or None if none started)."""
    t0 = time.time()
    row = night_row(ps)
    if row is None or row.get("run") == before_run:
        return None
    while row and row.get("state") == "started":
        if time.time() - t0 > timeout_s:
            log(f"  night {row['run']}: still running after {timeout_s}s; giving up waiting")
            return row
        time.sleep(poll)
        row = night_row(ps)
    return row
