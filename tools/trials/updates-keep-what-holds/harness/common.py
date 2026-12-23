"""Story bench (trial 1, P&P smoke test), shared pieces. Adapted from the 12-16 unasked pilot's harness
(~/distribution/research/pilot-unasked-2026-12/harness/common.py).

Isolation: every `claude -p` runs with HOME set to a throwaway folder whose only link back is Library/Keychains
(the subscription login), user settings off, --strict-mcp-config, built-in tools off, a scratch cwd. Sessions persist
inside that throwaway HOME so they can be resumed (save points, interviews).
"""
import json, os, re, subprocess, time

S = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # story/
H = os.path.join(S, "harness")
WORK = os.path.join(S, "work")
DATA = os.path.join(S, "data")
BUN = os.path.expanduser("~/.bun/bin/bun")
OPUS = "claude-opus-5-5"
SONNET = "claude-sonnet-5-5"
BOOK = os.path.join(DATA, "gutenberg", "pg1342.txt")


def make_home(path):
    os.makedirs(os.path.join(path, "Library"), exist_ok=True)
    link = os.path.join(path, "Library", "Keychains")
    if not os.path.islink(link):
        os.symlink(os.path.expanduser("~/Library/Keychains"), link)
    return path


def claude_env(home):
    keep = {k: os.environ[k] for k in ("PATH", "TERM", "LANG", "USER", "LOGNAME", "TMPDIR", "SHELL") if k in os.environ}
    keep["HOME"] = home
    return keep


def run_claude(prompt, *, model, home, cwd, stream_path, system=None, resume=None, mcp=None, allowed=None,
               budget="3", timeout=900):
    """One `claude -p` call; prompt on stdin. Returns a parsed summary (answer, session_id, usage, calls)."""
    cmd = ["claude", "-p", "--model", model, "--output-format", "stream-json", "--verbose",
           "--setting-sources", "project,local", "--strict-mcp-config", "--tools", "", "--max-budget-usd", budget]
    if system and not resume:
        cmd += ["--system-prompt", system]
    if resume:
        cmd += ["--resume", resume]
    if mcp:
        cmd += ["--mcp-config", mcp]
    if allowed:
        cmd += ["--allowedTools", ",".join(allowed)]
    os.makedirs(os.path.dirname(stream_path), exist_ok=True)
    os.makedirs(cwd, exist_ok=True)
    t0 = time.time()
    try:
        with open(stream_path, "w") as out:
            p = subprocess.run(cmd, input=prompt, cwd=cwd, stdout=out, stderr=subprocess.PIPE, text=True,
                               timeout=timeout, env=claude_env(home))
        code, err = p.returncode, p.stderr
    except subprocess.TimeoutExpired:
        code, err = -9, "TIMEOUT"
    r = parse_stream(stream_path)
    r.update(seconds=round(time.time() - t0, 1), exit=code, stderr=(err or "")[-600:])
    # total_cost_usd is cumulative across --resume (checked 12-17): keep each call's own cost
    cum = r["cost_usd"] or 0
    if resume and r["session_id"]:
        r["cost_usd"] = round(cum - _SESSION_COST.get(r["session_id"], 0), 6)
    if r["session_id"]:
        _SESSION_COST[r["session_id"]] = cum
    with open(os.path.join(WORK, "calls.jsonl"), "a") as f:
        f.write(json.dumps({k: r[k] for k in ("session_id", "cost_usd", "tokens_in", "cache_read", "cache_create",
                                              "tokens_out", "tool_calls", "seconds", "exit")}
                           | {"model": model, "stream": os.path.relpath(stream_path, S), "cost_is_delta": True}) + "\n")
    return r


_SESSION_COST = {}  # session id -> cumulative cost seen (this process only; a resume across processes logs cumulative)


def parse_stream(path):
    result, calls, init = None, [], None
    for line in open(path):
        try:
            e = json.loads(line)
        except Exception:
            continue
        if e.get("type") == "system" and e.get("subtype") == "init":
            init = e
        elif e.get("type") == "assistant":
            for b in (e.get("message") or {}).get("content") or []:
                if b.get("type") == "tool_use":
                    calls.append({"name": b.get("name"), "input": b.get("input")})
        elif e.get("type") == "result":
            result = e
    u = (result or {}).get("usage") or {}
    return {"answer": (result or {}).get("result"), "is_error": (result or {}).get("is_error", True),
            "session_id": (result or {}).get("session_id"), "cost_usd": (result or {}).get("total_cost_usd"),
            "tokens_in": sum(u.get(k, 0) for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")),
            "cache_read": u.get("cache_read_input_tokens", 0), "cache_create": u.get("cache_creation_input_tokens", 0),
            "tokens_out": u.get("output_tokens"), "tool_calls": len(calls), "calls": calls,
            "init_tools": sorted((init or {}).get("tools") or []),
            "init_mcp": [(s.get("name"), s.get("status")) for s in (init or {}).get("mcp_servers") or []]}


def ok(r):
    return r["answer"] is not None and not r["is_error"] and r["exit"] == 0


def json_from(text):
    """The last {...} block in a reply, parsed."""
    m = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text or "", re.S)
    s = m.group(1) if m else (text or "")[(text or "").find("{"):(text or "").rfind("}") + 1]
    return json.loads(s)


BOOKS = {
    "pp": {"file": "pg1342.txt", "n": 61, "pat": r"^\s*(\[?_?)?chapter\s+([ivxlc]+)\.?\]?\s*$", "stop": "*** END OF THE PROJECT GUTENBERG"},
    "wd": {"file": "pg4274.txt", "n": 60, "pat": r"^CHAPTER [IVXLC]+\.\s*$", "stop": "CONCLUDING REMARKS:"},
}


def chapters(book="pp"):
    """{n: text} for every chapter of a Gutenberg text (illustration captions dropped)."""
    b = BOOKS[book]
    lines = open(os.path.join(DATA, "gutenberg", b["file"]), encoding="utf-8").read().split("\n")
    out, cur, buf = {}, 0, []
    pat = re.compile(b["pat"], re.I if book == "pp" else 0)
    for ln in lines:
        if pat.match(ln):
            if cur:
                out[cur] = "\n".join(buf)
            cur, buf = cur + 1, []
            continue
        if b["stop"] in ln and cur:
            break
        if cur:
            buf.append(ln)
    out[cur] = "\n".join(buf)
    for k, t in out.items():  # drop [Illustration ...] blocks
        out[k] = re.sub(r"\[Illustration[^\]]*\]", "", t, flags=re.S).strip()
    assert len(out) == b["n"], len(out)
    return out


# Rough story dates (P&P's internal chronology, 1811-12), for the logs' timestamps and her "today".
ANCHORS = [(1, "1811-10-01"), (3, "1811-10-15"), (18, "1811-11-26"), (26, "1812-01-15"), (27, "1812-03-01"),
           (34, "1812-04-09"), (36, "1812-04-10"), (40, "1812-05-12"), (41, "1812-05-28"), (43, "1812-08-01"),
           (46, "1812-08-04"), (51, "1812-09-01"), (52, "1812-09-05"), (55, "1812-10-01"), (56, "1812-10-10"),
           (58, "1812-10-15"), (61, "1813-01-01")]


def chapter_date(n):
    from datetime import date
    for (a, da), (b, db) in zip(ANCHORS, ANCHORS[1:]):
        if a <= n <= b:
            d0, d1 = date.fromisoformat(da), date.fromisoformat(db)
            return (d0 + (d1 - d0) * (n - a) / (b - a)).isoformat()
    return ANCHORS[-1][1]
