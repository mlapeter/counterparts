"""Shared pieces for the trial's runs: a throwaway HOME (subscription login only), the environment, the stream reader."""
import json, os

S = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  
H = os.path.join(S, "harness")
WORK = os.path.join(S, "work")
BUN = os.path.expanduser("~/.bun/bin/bun")
OPUS = "claude-opus-5-5"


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
