/**
 * `adapters/mcp/` — the deliberate tools, with the wire faked and nothing else.
 *
 * The host is faked in one direction only: stdin/stdout. Every other thing under
 * test is real — a real `Counterpart` over a real temp data dir, the real gate
 * battery, the real activation pass. What faking the transport buys is the
 * ability to assert JSON-RPC framing (partial chunks, notifications, parse
 * errors) without a child process.
 *
 * The audit block is this suite's reason to exist. CONTRACT §5 G2: **every
 * privilege a tool description states is mechanized.** So the audit does not
 * read the descriptions for plausibility — it walks the registry, checks that
 * every claim names a code path, checks that every named path EXISTS, and then
 * runs the mechanism against a live store to watch it enforce.
 *
 * Hermetic by construction (CLAUDE.md): a fresh temp data dir per test, removed
 * in `afterEach`, and `store/paths.ts` structurally refuses `~/.bansai`.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart, ROW_IDS_MAX, boundedIds } from "../src/core/counterpart.js";
import { mostShown } from "../src/core/excerpt.js";
import { UPDATES_META_KEY } from "../src/core/mint.js";
import { TUNABLES } from "../src/core/physics/index.js";
import { Store } from "../src/core/store/index.js";
import { SESSION_TTL_MS, recordSession } from "../src/adapters/sessions.js";
import {
  ERROR_CODES,
  FrameReader,
  LATEST_PROTOCOL_VERSION,
  McpServer,
  PROTOCOL_VERSIONS,
  RECALL_BODY_CHARS,
  RECALL_MAX_IDS,
  RECALL_ID_RESULT_CHARS,
  RECALL_RESULT_CHARS,
  SERVER_VERSION,
  TOOLS,
  TOOL_NAMES,
  encodeMessage,
  openServer,
  parseLine,
  renderDescription,
  resolveScope,
  serveStdio,
  toolSpec,
} from "../src/adapters/mcp/index.js";
import type { Response, ToolResult } from "../src/adapters/mcp/index.js";
import { launchOptions } from "../src/adapters/mcp/bin/serve.js";
import { FACTS_JOURNAL_GLOSS, FACTS_WHOLE_CHARS } from "../src/adapters/mcp/facts.js";
import { CLAUDE_AI_DELETE, CLAUDE_AI_SCOPE, CLAUDE_AI_WAKE, WAKE, toolDefinitions } from "../src/adapters/mcp/tools.js";
import { findable } from "./store-fixture.js";

const ENV = "COUNTERPARTS_DATA_DIR";
const SESSION = "sess_mcp_1";

let dir: string;
let priorEnv: string | undefined;
const open: { close(): void }[] = [];

beforeEach(() => {
  priorEnv = process.env[ENV];
  dir = mkdtempSync(join(tmpdir(), "counterparts-mcp-"));
  process.env[ENV] = dir;
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  if (priorEnv === undefined) delete process.env[ENV];
  else process.env[ENV] = priorEnv;
  rmSync(dir, { recursive: true, force: true });
});

function server(opts: Parameters<typeof openServer>[0] = {}): McpServer {
  // Fixtures are memories the tests expect to find (`store-fixture.ts#findable`, 2026-10-10).
  const s = openServer({ dir, session: SESSION, scope: "/scope/one", ...opts });
  findable(s.counterpart.store);
  open.push(s.counterpart);
  return s;
}

/** Sixteen unremarkable memories: enough that the gate leaves the cold-start
 *  regime, so the deliberate path is exercised in the ordinary one. */
const FILLER: readonly string[] = [
  "Ran the morning loop around the reservoir before breakfast.",
  "The tax filing deadline moved to October this year.",
  "Prefers dense espresso over filter coffee at home.",
  "The garage door opener needs a new battery soon.",
  "Rebasing keeps the history readable for reviewers.",
  "The neighbour's cat sits on the fence every evening.",
  "Bought hiking boots that finally fit properly.",
  "The library closes early on Sundays now.",
  "Wrote a short letter to an old teacher.",
  "The kitchen tap drips when the pressure is high.",
  "Set up a standing desk in the spare bedroom.",
  "The bus route changed and adds ten minutes.",
  "Started keeping receipts in one envelope.",
  "The printer jams on heavy paper stock.",
  "Planted three tomato seedlings in the planter.",
  "Fixed the wobbling chair leg with a shim.",
];

function seed(c: Counterpart): void {
  for (const body of FILLER) c.store.put({ type: "memory", kind: "fact", body });
}

/**
 * A fingerprint of every CANONICAL byte: box 1 (prose + versions), box 2
 * (counterparts.sqlite) and the span buffer. Box 3 (`cache/`) is excluded by
 * design — it is the declared rebuildable cache — and so is `tmp/`.
 *
 * `parts` narrows it. A caller that means "no memory changed" says so by naming
 * box 1 and the spans: box 2 is in WAL mode since F1, so its file is unchanged
 * whatever was written to it until a checkpoint, and a fingerprint over it
 * proves nothing either way (2026-09-20).
 */
function fingerprint(root: string, parts?: readonly string[]): string {
  const hash = createHash("sha256");
  const walk = (path: string, rel: string): void => {
    if (!existsSync(path)) return;
    const stat = statSync(path);
    if (stat.isDirectory()) {
      for (const name of readdirSync(path).sort()) walk(join(path, name), `${rel}/${name}`);
      return;
    }
    hash.update(rel);
    hash.update(readFileSync(path));
  };
  for (const name of parts ?? ["prose", "versions", "spans", "counterparts.sqlite"]) {
    walk(join(root, name), name);
  }
  return hash.digest("hex");
}

function payload(result: ToolResult): Record<string, unknown> {
  return result.structuredContent;
}

function textOfResult(result: ToolResult): string {
  return result.content[0]?.text ?? "";
}

/** Drive a list of already-framed lines through the real stdio pump. */
async function pump(s: McpServer, chunks: readonly string[]): Promise<Response[]> {
  const out: Response[] = [];
  const input = (async function* () {
    for (const chunk of chunks) yield chunk;
  })();
  await serveStdio(s, input, {
    write: (chunk) => {
      for (const line of chunk.trim().split("\n")) out.push(JSON.parse(line) as Response);
    },
  });
  return out;
}

function rpc(id: number | string | null, method: string, params?: Record<string, unknown>): string {
  return encodeMessage({
    jsonrpc: "2.0",
    ...(id === null ? {} : { id }),
    method,
    ...(params === undefined ? {} : { params }),
  } as never);
}

// ── the wire ────────────────────────────────────────────────────────────────

describe("the wire", () => {
  test("initialize handshakes, echoes a supported protocol version, and declares tools", async () => {
    const s = server();
    const [response] = await pump(s, [
      rpc(1, "initialize", { protocolVersion: PROTOCOL_VERSIONS[1], capabilities: {} }),
    ]);
    const result = (response as { result: Record<string, unknown> }).result;
    expect(result["protocolVersion"]).toBe(PROTOCOL_VERSIONS[1] as string);
    expect((result["capabilities"] as Record<string, unknown>)["tools"]).toBeDefined();
    expect((result["serverInfo"] as Record<string, string>)["name"]).toBe("counterparts");
    expect(s.ready()).toBe(true);
  });

  test("the version in the handshake is the PACKAGE's version, not a literal that drifted", () => {
    // The one number a client can see about this server. `npm version` moves
    // package.json and nothing else, so this test is what keeps the handshake
    // honest across a release.
    const pkg = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { version: string };
    expect(SERVER_VERSION).toBe(pkg.version);
  });

  test("the MCP Registry listing (server.json) names this package, at its version", () => {
    // The registry verifies ownership by reading `mcpName` from the published
    // package.json, and lists the version server.json names (docs/RELEASING.md).
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      name: string;
      version: string;
      mcpName: string;
    };
    const listing = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8")) as {
      name: string;
      version: string;
      packages: { registryType: string; identifier: string; version: string; packageArguments: { value: string }[] }[];
    };
    expect(listing.name).toBe(pkg.mcpName);
    expect(listing.version).toBe(pkg.version);
    expect(listing.packages).toHaveLength(1);
    const npm = listing.packages[0]!;
    expect([npm.registryType, npm.identifier, npm.version]).toEqual(["npm", pkg.name, pkg.version]);
    expect(npm.packageArguments.map((a) => a.value)).toEqual(["counterparts-mcp"]);
  });

  test("the listing's other variant (server.local-only.json) differs only in its description and remotes", () => {
    // Two variants of the listing are kept until the owner picks one (docs/RELEASING.md §1):
    // server.json is what `mcp-publisher publish` sends. Holding the other to it, apart from
    // the two fields that differ, holds its versions to package.json too. Copying one over
    // the other still passes.
    const read = (name: string): Record<string, unknown> =>
      JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8")) as Record<string, unknown>;
    const published = read("server.json");
    // Once one is picked the other file can go, and this is then about server.json alone.
    const kept = existsSync(new URL("../server.local-only.json", import.meta.url));
    const other = kept ? read("server.local-only.json") : published;
    for (const listing of [published, other]) {
      // The registry's schema refuses a description over 100 characters.
      expect((listing["description"] as string).length).toBeLessThanOrEqual(100);
      expect(listing["icons"]).toEqual([{ src: "https://counterparts.ai/icon.svg", mimeType: "image/svg+xml", sizes: ["any"] }]);
    }
    if (kept) expect(other["remotes"]).toBeUndefined();
    const shared = ({ description: _d, remotes: _r, ...rest }: Record<string, unknown>): Record<string, unknown> => rest;
    expect(shared(other)).toEqual(shared(published));
  });

  test("an unknown protocol version is answered with ours, never with a hard failure", async () => {
    const s = server();
    const [response] = await pump(s, [rpc(1, "initialize", { protocolVersion: "2099-01-01" })]);
    expect((response as unknown as { result: { protocolVersion: string } }).result.protocolVersion).toBe(
      LATEST_PROTOCOL_VERSION,
    );
    expect(LATEST_PROTOCOL_VERSION).toBe("2025-06-18");
  });

  test("2025-11-25 (what claude.ai asks for) is echoed; every listed revision is", async () => {
    expect(PROTOCOL_VERSIONS).toContain("2025-11-25");
    for (const v of PROTOCOL_VERSIONS) {
      const [response] = await pump(server(), [rpc(1, "initialize", { protocolVersion: v, capabilities: {} })]);
      expect((response as unknown as { result: { protocolVersion: string } }).result.protocolVersion).toBe(v);
    }
  });

  test("a notification is answered with nothing at all", async () => {
    const s = server();
    const responses = await pump(s, [rpc(null, "notifications/initialized"), rpc(7, "ping")]);
    expect(responses.length).toBe(1);
    expect((responses[0] as { id: number }).id).toBe(7);
  });

  test("framing survives a message split across chunks, and two on one chunk", async () => {
    const s = server();
    const first = rpc(1, "ping");
    const second = rpc(2, "tools/list");
    const joined = first + second;
    const cut = Math.floor(joined.length / 3);
    const responses = await pump(s, [joined.slice(0, cut), joined.slice(cut)]);
    expect(responses.map((r) => (r as { id: number }).id)).toEqual([1, 2]);
  });

  test("a partial line with no newline is held, not parsed", () => {
    const reader = new FrameReader();
    expect(reader.feed('{"jsonrpc":"2.0"')).toEqual([]);
    expect(reader.pending()).toBeGreaterThan(0);
    expect(reader.feed(',"id":1,"method":"ping"}\n')).toEqual([
      '{"jsonrpc":"2.0","id":1,"method":"ping"}',
    ]);
    expect(reader.pending()).toBe(0);
  });

  test("protocol faults are JSON-RPC errors; a tool that refuses is a RESULT", async () => {
    const s = server();
    const responses = await pump(s, [
      "not json at all\n",
      rpc(2, "no/such/method"),
      rpc(3, "tools/call", { name: "note", arguments: {} }),
    ]);
    const [parseErr, unknownMethod, refusal] = responses as {
      error?: { code: number };
      result?: Record<string, unknown>;
      id: number | null;
    }[];
    expect(parseErr?.error?.code).toBe(ERROR_CODES.PARSE_ERROR);
    expect(parseErr?.id).toBe(null);
    expect(unknownMethod?.error?.code).toBe(ERROR_CODES.METHOD_NOT_FOUND);
    // The refusal arrived as a successful JSON-RPC response carrying isError —
    // scar §2.4: a tool that said no must be readable as having said no.
    expect(refusal?.error).toBeUndefined();
    expect(refusal?.result?.["isError"]).toBe(true);
  });

  test("an unknown TOOL is a protocol fault, since the client called something that is not there", async () => {
    const s = server();
    const [response] = await pump(s, [rpc(1, "tools/call", { name: "self_write", arguments: {} })]);
    expect((response as { error: { code: number } }).error.code).toBe(ERROR_CODES.METHOD_NOT_FOUND);
  });

  test("parseLine refuses a non-2.0 envelope and a non-object params", () => {
    expect(parseLine('{"jsonrpc":"1.0","id":1,"method":"ping"}').ok).toBe(false);
    expect(parseLine('{"jsonrpc":"2.0","id":1,"method":"ping","params":[]}').ok).toBe(false);
    expect(parseLine('{"jsonrpc":"2.0","id":1,"method":"ping"}').ok).toBe(true);
  });

  test("launch options come from flags and environment, never from a guessed default", () => {
    // `--owner` is still accepted, and ignored (the yours/guest split was removed 2026-10-21).
    expect(launchOptions(["--session", "abc", "--owner"], {})).toEqual({
      session: "abc",
      observer: false,
      unreadable: [],
    });
    const fromEnv = launchOptions([], { COUNTERPARTS_SESSION: "xyz", COUNTERPARTS_OBSERVER: "1" });
    expect(fromEnv.session).toBe("xyz");
    expect(fromEnv.observer).toBe(true);
    expect(launchOptions([], {}).session).toBeUndefined();
  });

  /**
   * G39 — THE STANCE VARIABLES ARE READ THE WAY THE GUARD NEXT DOOR IS READ.
   *
   * The measured defect: `launchOptions` matched `"1"` and `"true"` by exact,
   * untrimmed string, while `COUNTERPARTS_REQUIRE_EXPLICIT_DIR` — the guard
   * whose own documentation invites the analogy, and which `store/paths.ts`
   * calls "a SUPERSET of the two `COUNTERPARTS_OBSERVER` accepts" — takes
   * `1|true|on` trimmed and case-insensitive. So `COUNTERPARTS_OBSERVER=on`
   * launched an ORDINARY server: the person who typed the word the guard
   * documents got the stance they were trying to leave.
   *
   * `store/NOTES.md` recorded the mismatch and deferred it — widening observer
   * "is a behaviour change to an unrelated variable and wants its own ruling",
   * because #80 had promised to leave this launch path instruction-for-
   * instruction identical. G39 (HANDOFF 2026-09-08 item 4) is that ruling.
   */
  test("COUNTERPARTS_OBSERVER takes the guard's whole vocabulary — on, True, padded (G39)", () => {
    for (const value of ["1", "true", "on", "ON", "True", " on ", "\t1\n"]) {
      const opts = launchOptions([], { COUNTERPARTS_OBSERVER: value });
      expect(`${JSON.stringify(value)} → ${opts.observer}`).toBe(`${JSON.stringify(value)} → true`);
      expect(opts.unreadable).toEqual([]);
    }
    for (const value of ["0", "false", "off", "OFF", " 0 ", "", "   "]) {
      const opts = launchOptions([], { COUNTERPARTS_OBSERVER: value });
      expect(`${JSON.stringify(value)} → ${opts.observer}`).toBe(`${JSON.stringify(value)} → false`);
      expect(opts.unreadable).toEqual([]);
    }
    // ABSENT is not observer, and never was. This is the case that must not
    // move: every ordinary launch on the live host has no such variable.
    expect(launchOptions([], {}).observer).toBe(false);
    expect(launchOptions([], {}).unreadable).toEqual([]);
  });

  test("a value the reader cannot read STANDS DOWN to observer, and says so (G5)", () => {
    // THE FAIL DIRECTION, AND WHY IT IS NOT THE GUARD'S. The explicit-dir guard
    // REFUSES junk: it exists to stop a process, so refusing is its fail-closed.
    // A stance exists to WITHHOLD WRITES, so standing down is its fail-closed —
    // `docs/observer-mode.md` G5, already mechanized in `core/observer.ts`,
    // where a non-boolean `observer` field resolves to observer rather than to
    // "encode anyway". A refused MCP server answers nothing and the host says
    // only "MCP server failed"; a stood-down one answers every read. The
    // smaller, more recoverable failure wins, and it is never silent.
    const opts = launchOptions([], { COUNTERPARTS_OBSERVER: "yes" });
    expect(opts.observer).toBe(true);
    expect(opts.unreadable).toHaveLength(1);
    expect(opts.unreadable[0]).toContain("COUNTERPARTS_OBSERVER");
    expect(opts.unreadable[0]).toContain("'yes'");
    expect(opts.unreadable[0]).toContain("standing down to observer stance");
    expect(opts.unreadable[0]).toContain("1, true, on");
  });

  test("COUNTERPARTS_OWNER is read by nothing now (2026-10-21): any value, junk included, changes nothing and says nothing", () => {
    for (const value of ["1", "0", "off", "sure"]) {
      expect(launchOptions([], { COUNTERPARTS_OWNER: value })).toEqual({ observer: false, unreadable: [] });
    }
  });

  test("status says the stance: observer or not, and nothing about an owner", async () => {
    const dir = mkdtempSync(join(tmpdir(), "counterparts-owner-status-"));
    try {
      const s = openServer({ dir });
      const stance = (await s.call("status", {})).structuredContent["stance"] as Record<string, unknown>;
      expect(stance).toEqual({ observer: false });
      s.counterpart.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a flag still beats the environment, and a junk variable beside it is still named", () => {
    // `--observer` wins outright, but the unreadable value does not vanish: the
    // next launch may not carry the flag, and a shell with a typo in it is the
    // thing to fix (scar §2.4 — a path that discards something says what).
    const both = launchOptions(["--observer"], { COUNTERPARTS_OBSERVER: "maybe" });
    expect(both.observer).toBe(true);
    expect(both.unreadable).toHaveLength(1);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
/**
 * THE CHAPTER DOOR. The ask has said "add chapter N to this session's episode"
 * since the ritual shipped; until 2026-09-04 nothing on this host could accept
 * one. `Counterpart.appendEpisode` existed with no adapter calling it, so the
 * model wrote its chapters as notes titled "chapter N" and the store held zero
 * episodes for the whole run. These tests are the door, and the number on it.
 */
describe("the chapter tool — the episode's return channel", () => {
  function live(sessionId: string, scope: string, phase: "start" | "boundary" | "end" = "start"): void {
    expect(recordSession(dir, { sessionId, scope, phase })).not.toBeNull();
  }

  test("a bound chapter is APPENDED, and the number comes from the store", async () => {
    const s = server();
    const first = payload(
      await s.call("chapter", {
        session: SESSION,
        text: "We found the door that was never built, and the finding felt like relief rather than embarrassment.",
      }),
    );
    expect(first["stored"]).toBe(true);
    expect(first["chapter"]).toBe(1);
    expect(first["created"]).toBe(true);
    const episodeId = first["episodeId"] as string;
    expect(s.counterpart.store.readProse(episodeId).body).toContain("## chapter 1");

    // A second call with no ask in between CONTINUES chapter 1 — appending in
    // the moment is the doctrine's headline case, not an edge (§13 G2).
    const again = payload(
      await s.call("chapter", { session: SESSION, text: "And eighty seconds later, the thing that mattered." }),
    );
    expect(again["chapter"]).toBe(1);
    expect(again["episodeId"]).toBe(episodeId);
    const body = s.counterpart.store.readProse(episodeId).body;
    expect(body.split("## chapter 1").length - 1).toBe(1);
    expect(body).toContain("eighty seconds later");

    // A new ask opens chapter 2, and the ask's number matches what comes back.
    const ask = s.counterpart.episodeAsk(SESSION, { turns: 40, bytes: 40_000 });
    expect(ask.asked).toBe(true);
    expect(ask.chapter).toBe(2);
    const second = payload(await s.call("chapter", { session: SESSION, text: "The evening, which was different." }));
    expect(second["chapter"]).toBe(2);
  });

  test("it binds through the SAME registry rules as session_end, and says which refusal it was", async () => {
    live("sess_chapter", "/proj/alpha");
    const bound = server({ session: undefined, scope: "/proj/alpha" });
    const ok = payload(await bound.call("chapter", { session: "sess_chapter", text: "The first-person account." }));
    expect(ok["stored"]).toBe(true);
    expect(bound.session).toBe("sess_chapter");

    // Unknown id: refused, and the refusal names THIS tool, not `session_end`.
    const unknown = server({ session: undefined, scope: "/proj/alpha" });
    const refused = payload(await unknown.call("chapter", { session: "sess_invented", text: "Anything at all." }));
    expect(refused["reason"]).toBe("session-unknown");
    expect(refused["tool"]).toBe("chapter");
    // Nothing was written for the id nobody recorded: the ONE episode in this
    // store is the bound session's, from the call above.
    const episodes = unknown.counterpart.store.list({ type: "episode" });
    expect(episodes.length).toBe(1);
    expect(unknown.counterpart.store.readProse(episodes[0] ?? "").meta["sessionId"]).toBe("sess_chapter");

    // Ended: its memories belong to the sweep now, and so does its journal.
    live("sess_done", "/proj/alpha");
    live("sess_done", "/proj/alpha", "end");
    const ended = server({ session: undefined, scope: "/proj/alpha" });
    expect(payload(await ended.call("chapter", { session: "sess_done", text: "A late chapter." }))["reason"]).toBe(
      "session-not-live",
    );
  });

  test("an empty chapter is refused with a reason, and the gate refusal surfaces one too", async () => {
    const s = server();
    const empty = payload(await s.call("chapter", { session: SESSION, text: "   " }));
    expect(empty["stored"]).toBe(false);
    expect(empty["reason"]).toBe("text-required");

    // The journal is a gated entrance: a chapter that is nothing but a
    // credential is refused, with the gate that refused it named (scar §2.7).
    const credential = payload(
      await s.call("chapter", { session: SESSION, text: "sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }),
    );
    expect(credential["stored"]).toBe(false);
    expect(typeof credential["reason"]).toBe("string");
    // Either the gate refused it outright or it was redacted before landing —
    // what must never happen is the credential reaching canonical prose.
    for (const id of s.counterpart.store.list({ type: "episode" })) {
      expect(s.counterpart.store.readProse(id).body).not.toContain("sk-ant-api03-AAAA");
    }
  });

  test("A FULL DAY: the ask, the chapter, the episode file, and ONE ingestion at the boundary", async () => {
    const s = server();
    // 1. The ask is due and names chapter 1.
    const ask = s.counterpart.episodeAsk(SESSION, { turns: 9, bytes: 6_000 });
    expect(ask.asked).toBe(true);
    expect(ask.chapter).toBe(1);

    // 2. The model answers it through the door.
    const written = payload(
      await s.call("chapter", {
        session: SESSION,
        text: "I learned that I stall when the spec is ambiguous, and that saying so early is cheaper than guessing.",
      }),
    );
    expect(written["stored"]).toBe(true);
    const episodeId = written["episodeId"] as string;

    // 3. The episode EXISTS as a file — the thing that did not exist at all for
    //    the whole first run of this system.
    expect(s.counterpart.store.list({ type: "episode" })).toEqual([episodeId]);

    // 4. The boundary ingests it, ONCE, as an ordinary self-kind memory.
    const report = await s.counterpart.sessionEnd({ date: "2026-09-05" });
    expect(report.episodes.ingested).toBe(1);
    const minted = s.counterpart.store
      .list({ type: "memory", archived: false })
      .map((id) => s.counterpart.store.readProse(id))
      .filter((d) => d.meta["episodeId"] === episodeId);
    expect(minted.length).toBe(1);
    expect(minted[0]?.body).toContain("ambiguous");

    // 5. A second boundary with nothing new ingests nothing: idempotent by
    //    identity, so the reconciler is safe to run at every boundary forever.
    const again = await s.counterpart.sessionEnd({ date: "2026-09-06" });
    expect(again.episodes.ingested).toBe(0);
    expect(again.episodes.skipped).toBe(1);
    expect(
      s.counterpart.store
        .list({ type: "memory", archived: false })
        .map((id) => s.counterpart.store.readProse(id))
        .filter((d) => d.meta["episodeId"] === episodeId).length,
    ).toBe(1);
  });
});

// ── the description audit (CONTRACT §5 G2/G3) ───────────────────────────────

describe("the tool-description audit", () => {
  test("the shipped list is exactly three verbs, the two return channels, the scope switch and the page — and no tool that writes an identity element", async () => {
    const s = server();
    const [response] = await pump(s, [rpc(1, "tools/list")]);
    const tools = (response as unknown as { result: { tools: { name: string }[] } }).result.tools;
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOL_NAMES].sort());
    // The sixth is `scope` (2026-09-10, owner asks G41–G43): the host's own
    // registry of which directories this memory is for. It writes no memory and
    // reads none, and it is the one tool that still answers in a directory set
    // `off` — a switch that only turns one way is not a switch.
    // The seventh is `self_page` (2026-09-18, owner rulings 8 and 9): the
    // written page the wake now leads with. It is the PAGE's door, not the
    // identity band's — it writes one row of prose with versions, and cannot
    // promote, protect or strengthen anything.
    // The eighth is `dream` (2026-09-26): a dream's phases. It can NOMINATE a
    // memory for the core; only a core lane at consolidation promotes one.
    // The ninth is `reflect` (2026-09-27): the waking self. What it cites comes
    // back (a return); it promotes nothing either.
    // `note` was renamed `remember` on 2026-10-10 (Group 1c); the old name
    // still answers (`TOOL_ALIASES`) but is never listed.
    expect(TOOL_NAMES).toEqual([
      "remember",
      "recall",
      "status",
      "session_end",
      "chapter",
      "scope",
      "self_page",
      "dream",
      "reflect",
      "meet",
    ]);
    // The tenth is `meet` (2026-10-11): the first meeting. Its answers are
    // ordinary memories through `remember`'s door; it writes no entity and no
    // identity element (a name is a memory like any other answer).
    // §4: what enters the identity band is the boundary's job by construction,
    // and `protected.add` went with the second-signature queue. Enumerated
    // absent, not assumed absent. Neither `chapter` nor `self_page` is a
    // re-opened self-store: one appends to the session's journal, which becomes
    // memory only through gated ingestion, and the other writes the page.
    for (const banned of ["self", "self_store", "protect", "protected_add", "revise", "entity"]) {
      expect(tools.some((t) => t.name === banned)).toBe(false);
    }
  });

  test("the page tool writes the page and nothing that promotes, protects or strengthens a memory", async () => {
    const s = server();
    const before = s.counterpart.store.list().length;
    const body = "## Core\n\nCore: placeholder.\n\n## Lately\n\nLately: placeholder.";
    const written = payload(await s.call("self_page", { body, reason: "a placeholder first page" }));
    expect(written["stored"]).toBe(true);
    expect(written["version"]).toBe(0);
    expect(written["appearsAtWake"]).toContain("once a turn has ended");

    // ONE row more, and it is the page: no memory was minted, and no row that
    // was there before changed band or gained a use.
    expect(s.counterpart.store.list().length).toBe(before + 1);
    const page = s.counterpart.selfPage();
    expect(page?.body).toBe(body);
    expect(page?.by).toBe("session");
    expect(s.counterpart.store.countMemories({ band: "identity", archived: false })).toBe(0);

    // Reading needs no arguments and no session bind, exactly as `note` needs none.
    const read = payload(await s.call("self_page", {}));
    expect(read["present"]).toBe(true);
    expect(read["body"]).toBe(body);
    expect(read["stale"]).toBe(false);
  });

  test("a store with no page says it is still forming rather than inventing one", async () => {
    const s = server();
    const read = payload(await s.call("self_page", {}));
    expect(read["present"]).toBe(false);
    expect(read["reason"]).toBe("still-forming");
  });

  test("an empty page body is refused by name AND leaves the durable row the description promises", async () => {
    const s = server();
    const empty = payload(await s.call("self_page", { body: "   " }));
    expect(empty["stored"]).toBe(false);
    // Through the SEAM, not short-circuited in the adapter: the short-circuit
    // left this as the one refusal on the path with no row behind it, while the
    // tool's own privilege claim says there is no silent no-op here
    // (adversarial review m4).
    expect(empty["reason"]).toBe("empty");
    expect(s.counterpart.store.eventLog({ name: "self.page.refused" })).toHaveLength(1);

    const secret = payload(
      await s.call("self_page", { body: "sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }),
    );
    expect(secret["stored"]).toBe(false);
    expect(secret["reason"]).toBe("gate-refused");
    expect(s.counterpart.store.eventLog({ name: "self.page.refused" })).toHaveLength(2);
    expect(s.counterpart.selfPage()).toBeNull();
  });

  test("a redaction is REPORTED: accepted is not the same as unaltered", async () => {
    const s = server();
    const body = "## Core\n\nMy key is sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA and I use it daily.";
    const out = payload(await s.call("self_page", { body }));
    expect(out["stored"]).toBe(true);
    expect(out["redacted"]).toBe(true);
    expect(out["bytesBeforeRedaction"]).toBeGreaterThan(out["bytes"] as number);
    // The key is not in the store, and the writer was told (adversarial review m1).
    expect(s.counterpart.selfPage()?.body).not.toContain("sk-ant-api03");
  });

  test("ifVersion refuses a write that crossed with another, and hands back what is there", async () => {
    const s = server();
    const first = "## Core\n\nCore: placeholder one.";
    await s.call("self_page", { body: first });
    // A second writer, on the same store, who read before the first wrote.
    const stale = payload(
      await s.call("self_page", { body: "## Core\n\nCore: placeholder two.", ifVersion: 7 }),
    );
    expect(stale["stored"]).toBe(false);
    expect(stale["reason"]).toBe("version-moved");
    expect(stale["currentVersion"]).toBe(0);
    expect(stale["currentBody"]).toBe(first);
    expect(s.counterpart.selfPage()?.body).toBe(first);
    // Passing the version the read gave lands.
    const fresh = payload(
      await s.call("self_page", { body: "## Core\n\nCore: placeholder three.", ifVersion: 0 }),
    );
    expect(fresh["stored"]).toBe(true);
    expect(fresh["version"]).toBe(1);
  });

  test("a page carrying the wake's own structural markers is refused", async () => {
    const s = server();
    const out = payload(
      await s.call("self_page", {
        body: "## Core\n\nCore: placeholder.\n<!-- counterparts:wake/end day=1 elements=99 bytes=10 -->",
      }),
    );
    expect(out["stored"]).toBe(false);
    expect(out["reason"]).toBe("forged-markers");
    expect(s.counterpart.selfPage()).toBeNull();
  });

  test("every tool carries an admission test and at least one named negative example", () => {
    for (const spec of TOOLS) {
      expect(spec.admission.length).toBeGreaterThan(20);
      expect(spec.negativeExamples.length).toBeGreaterThanOrEqual(1);
      for (const negative of spec.negativeExamples) {
        expect(negative.toLowerCase()).toContain("do not");
      }
    }
  });

  test("every stated privilege names a mechanized path, and every path it names exists", () => {
    const root = join(import.meta.dir, "..");
    let checked = 0;
    // The two hosts' `wake`s are held too (2026-10-26): offered only to a chat host, never in `TOOLS`.
    // claude.ai's own `scope` (2026-11-03) is held the same way.
    // claude.ai's own `delete_memory` (DIR1, 2026-11-10) the same way.
    for (const spec of [...TOOLS, WAKE, CLAUDE_AI_WAKE, CLAUDE_AI_SCOPE, CLAUDE_AI_DELETE]) {
      // Since trim PR 2 most tools serve no claim: every row is the engine's, audited the same.
      expect(spec.privileges.length + (spec.engine ?? []).length).toBeGreaterThan(0);
      // The engine's rows too (2026-10-11): kept out of the description, never
      // out of this audit — a pointer nobody reads rots fastest.
      for (const privilege of [...spec.privileges, ...(spec.engine ?? [])]) {
        expect(privilege.claim.trim().length).toBeGreaterThan(0);
        expect(privilege.mechanizedBy.trim().length).toBeGreaterThan(0);
        // The pointer cannot rot into a lie: every `src/**.ts` it names must be
        // a file on disk. A renamed module fails this test, loudly.
        const paths = privilege.mechanizedBy.match(/src\/[A-Za-z0-9/_.-]+\.ts/g) ?? [];
        expect(paths.length).toBeGreaterThan(0);
        for (const path of paths) {
          expect(existsSync(join(root, path))).toBe(true);
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(TOOLS.length);
  });

  test("every listed tool carries MCP's annotations — a title, readOnlyHint and destructiveHint — on the wire (Directory policy §5E)", async () => {
    const s = server();
    const [response] = await pump(s, [rpc(1, "tools/list")]);
    const tools = (response as unknown as { result: { tools: Record<string, unknown>[] } }).result.tools;
    // Claude Code's list and Desktop's (which adds `wake`) both.
    // And claude.ai's (DIR1: the directory reads this list), which adds `wake` and `delete_memory`.
    for (const list of [tools, toolDefinitions(true), toolDefinitions("claude-ai")]) {
      expect(list.length).toBeGreaterThan(0);
      for (const tool of list) {
        const a = tool["annotations"] as Record<string, unknown> | undefined;
        expect(a, String(tool["name"])).toBeDefined();
        expect(typeof a?.["title"]).toBe("string");
        expect((a?.["title"] as string).length).toBeGreaterThan(0);
        expect(tool["title"]).toBe(a?.["title"]);
        expect(typeof a?.["readOnlyHint"]).toBe("boolean");
        expect(typeof a?.["destructiveHint"]).toBe("boolean");
        expect(typeof a?.["idempotentHint"]).toBe("boolean");
        expect(a?.["openWorldHint"]).toBe(false);
      }
    }
  });

  test("tools/list over the wire: Claude Code's list carries alwaysLoad on recall and on nothing else; Desktop's and claude.ai's carry no _meta", async () => {
    const listOf = async (host?: string): Promise<Record<string, unknown>[]> => {
      const s = server(host === undefined ? {} : { host, env: {}, manifestVersion: () => null });
      const [response] = await pump(s, [rpc(1, "tools/list")]);
      return (response as unknown as { result: { tools: Record<string, unknown>[] } }).result.tools;
    };
    const code = await listOf();
    const flagged = code.filter((t) => "_meta" in t).map((t) => t["name"]);
    expect(flagged).toEqual(["recall"]);
    const recall = code.find((t) => t["name"] === "recall") as Record<string, unknown>;
    expect(recall["_meta"]).toEqual({ "anthropic/alwaysLoad": true });
    // Within Claude Code's up-front cut (its docs: 4,096 characters).
    expect(String(recall["description"]).length).toBeLessThanOrEqual(4_096);
    for (const host of ["claude-desktop", "claude-ai"]) {
      const list = await listOf(host);
      expect(list.some((t) => t["name"] === "recall")).toBe(true);
      expect(list.filter((t) => "_meta" in t).map((t) => t["name"])).toEqual([]);
    }
  });

  test("tools/list over the wire: recall no longer tells a model to search before 'what do you know about me' (added and rolled back 2026-11-16)", async () => {
    const line = "When the person asks what you know about them";
    for (const host of [undefined, "claude-desktop", "claude-ai"]) {
      const s = server(host === undefined ? {} : { host, env: {}, manifestVersion: () => null });
      const [response] = await pump(s, [rpc(1, "tools/list")]);
      const tools = (response as unknown as { result: { tools: Record<string, unknown>[] } }).result.tools;
      const d = String(tools.find((t) => t["name"] === "recall")?.["description"]);
      expect(d).not.toContain(line);
    }
  });

  test("the annotation table: what is read-only, what is destructive", () => {
    const tableOf = (desktop: boolean): Record<string, boolean[]> => Object.fromEntries(
      toolDefinitions(desktop).map((t) => {
        const a = t["annotations"] as { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean };
        return [t["name"] as string, [a.readOnlyHint, a.destructiveHint, a.idempotentHint]];
      }),
    );
    // Claude Code's `status` is read-only; a chat's copy takes `session`, and a call naming it
    // touches that session's record (H1, `tools.ts#chatAnnotations`), so Desktop's is not.
    expect(tableOf(false)["status"]).toEqual([true, false, true]);
    const table = tableOf(true);
    // [readOnly, destructive, idempotent]. `recall` is not read-only: what it
    // delivers is recorded for the session (`noteAsked`), and the boundary's
    // credit pass strengthens a memory opened or quoted from it. `dream` is
    // destructive: its `undo` phase removes a dream's links and gists. Every
    // other writer archives what it replaces.
    expect(table).toEqual({
      remember: [false, false, false],
      recall: [false, false, false],
      status: [false, false, false],
      session_end: [false, false, false],
      chapter: [false, false, false],
      scope: [false, false, false],
      self_page: [false, false, false],
      dream: [false, true, false],
      reflect: [false, false, false],
      meet: [false, false, false],
      wake: [false, false, false],
    });
    // A read-only tool is never destructive (the spec: destructiveHint is
    // meaningful only when readOnlyHint is false).
    for (const [, [readOnly, destructive]] of Object.entries(table)) {
      if (readOnly) expect(destructive).toBe(false);
    }
  });

  test("a description is RENDERED from the registry, so a claim cannot exist without a mechanism", async () => {
    const s = server();
    const [response] = await pump(s, [rpc(1, "tools/list")]);
    const tools = (response as unknown as { result: { tools: { name: string; description: string }[] } })
      .result.tools;
    for (const spec of TOOLS) {
      const shipped = tools.find((t) => t.name === spec.name);
      expect(shipped?.description).toBe(renderDescription(spec));
      // Every claim appears; nothing else does. The rendered text is the union
      // of registry rows, which is what makes "stated ⇒ mechanized" checkable.
      for (const privilege of spec.privileges) {
        expect(shipped?.description).toContain(privilege.claim);
      }
      // And the engine's rows are not served (2026-10-11, `ToolSpec.engine`):
      // they change nothing the model writes or calls, and a description is
      // context the model pays for every time the tool loads.
      for (const kept of spec.engine ?? []) {
        expect(shipped?.description).not.toContain(kept.claim);
      }
    }
  });

  test("the mechanism behind the salience claim actually fires: a claim is a floor, and the lift is recorded", async () => {
    const s = server();
    const result = await s.call("remember", {
      text: "The staging deploy needs the migration run before the container starts, or it boots empty.",
      salience: 0.9,
    });
    const body = payload(result);
    expect(body["stored"]).toBe(true);
    const id = body["id"] as string;
    const physics = s.counterpart.store.physicsOf(id);
    // The dimensions are NOT rewritten to satisfy the claim; the claim rides as
    // a floor on the row, which is what keeps `sal(m)` reproducible from state.
    expect(physics.salience.claimed).toBe(0.9);
    expect(body["salienceLifted"]).toBe(true);
  });

  test("the mechanism behind the default-floor claim fires: an unclaimed note is ordinary, not zero", async () => {
    const s = server();
    const result = await s.call("remember", {
      text: "The invoice import silently skips rows whose currency column is empty.",
    });
    const body = payload(result);
    expect(body["stored"]).toBe(true);
    const id = body["id"] as string;
    const physics = s.counterpart.store.physicsOf(id);
    expect(physics.salience.claimed).toBe(TUNABLES.AUTHORED_DEFAULT_CLAIM);
    // Durable, and countable tomorrow: the flag is on canonical prose.
    expect(s.counterpart.store.readProse(id).meta["claimedDefault"]).toBe(true);
    // Ordinary, not important: an unclaimed note is still episodic, and the
    // engine's floor is not reported back as a lift the model made.
    expect(s.counterpart.store.row(id)?.band).toBe("episodic");
    expect(body["salienceLifted"]).toBeUndefined();
  });

  test("an explicit LOW claim survives the default: testimony is never overwritten", async () => {
    const s = server();
    const body = payload(
      await s.call("remember", {
        text: "A minor formatting preference, marked as barely worth holding onto.",
        salience: 0.05,
      }),
    );
    const id = body["id"] as string;
    expect(s.counterpart.store.physicsOf(id).salience.claimed).toBe(0.05);
    expect(s.counterpart.store.readProse(id).meta["claimedDefault"]).toBeUndefined();
  });

  test("the mechanism behind the dimensions claim fires: the author's three reach the row", async () => {
    const s = server();
    const body = payload(
      await s.call("remember", {
        text: "The retry loop doubles the delay each time, which is why the last attempt takes a minute.",
        relevance: 0.8,
        emotional: 0.2,
        predictive: 0.6,
      }),
    );
    expect(body["stored"]).toBe(true);
    const row = s.counterpart.store.row(body["id"] as string);
    expect({ rel: row?.relevance, emo: row?.emotional, pred: row?.predictive }).toEqual({
      rel: 0.8,
      emo: 0.2,
      pred: 0.6,
    });
    // Novelty is not the author's to claim, whatever it sends.
    const sneaky = payload(
      await s.call("remember", {
        text: "A second unrelated thing about the retry loop's jitter window.",
        novelty: 0.99,
      }),
    );
    expect(s.counterpart.store.row(sneaky["id"] as string)?.novelty).toBeNull();
  });

  // Changed 2026-11-13 (write tools fail open): an out-of-range dimension
  // used to refuse the memory; now a score out of 10 or 100 is read on its scale and SAID (review of #818: never clamped to 1).
  test("an out-of-range dimension is read on its scale (7 as 0.7) and said in readAs, the memory kept", async () => {
    const s = server();
    const body = payload(
      await s.call("remember", { text: "A perfectly ordinary thing to remember.", relevance: 7 }),
    );
    expect(body["stored"]).toBe(true);
    expect(s.counterpart.store.row(body["id"] as string)?.relevance).toBe(0.7);
    expect(body["readAs"]).toContainEqual({ field: "relevance", sent: "7", readAs: "0.7" });
  });

  // Review of #822: a close sent with no words (`{updates, unresolved: false}` alone) is refused, and says
  // what to send; the field words say "Required" and "a line saying it is done" on both tools.
  test("a wordless close is refused on both tools, and the refusal says to add a line saying it is done", async () => {
    const s = server();
    const open = payload(await s.call("remember", { text: "Ask the landlord whether the boiler service is booked.", unresolved: true }));
    const id = open["id"] as string;
    const r = payload(await s.call("remember", { updates: id, unresolved: false }));
    expect(r["reason"]).toBe("text-required");
    expect(String(r["detail"])).toContain("a line in `text` saying it is done");
    const end = payload(await s.call("session_end", { session: SESSION, memories: [{ updates: id, unresolved: false }] }));
    const out = (end["outcomes"] as Record<string, unknown>[])[0];
    expect(out?.["stored"]).toBe(false);
    expect(out?.["malformed"]).toBe("CONTENT_MISSING");
    expect(String(out?.["detail"])).toContain("Every entry needs `content` (or `text`)");
    expect(String(out?.["detail"])).toContain("a line saying it is done");
    const props = (toolSpec("remember")?.inputSchema as { properties: Record<string, { description: string }> }).properties;
    expect(props["text"]?.description).toStartWith("Required");
    expect(props["updates"]?.description).toContain("and a line saying it is done");
    const entry = (toolSpec("session_end")?.inputSchema as { properties: { memories: { items: { properties: Record<string, { description: string }> } } } }).properties.memories.items.properties;
    expect(entry["content"]?.description).toStartWith("Required (text works too)");
  });

  // Review of #822: an off-wheel word keeps its own core when the string names one in parentheses,
  // and the note for a word nothing places says exactly that shape.
  test("a feeling string can name its core in parentheses; an unplaced word's note says how", async () => {
    const s = server();
    const kept = payload(await s.call("remember", { text: "Rain on the tin roof all afternoon, and nothing to do.", feelings: ["self: flibbertigibbet (calm) — the rain"] }));
    expect(kept["stored"]).toBe(true);
    const rows = s.counterpart.store.feelingsFor(kept["id"] as string);
    expect(rows.map((f) => [f.core, f.carried_by])).toEqual([["calm", "the rain"]]);
    expect(JSON.stringify(rows)).toContain("flibbertigibbet");
    const lost = payload(await s.call("remember", { text: "A second rainy afternoon, the gutters overflowing.", feelings: ["self: flibbertigibbet — the rain"] }));
    expect(lost["stored"]).toBe(true);
    expect(JSON.stringify(lost["dropped"])).toContain("name its core in parentheses after it");
    // GM2 (2026-12-03): published as strings alone (Gemini refuses a type array); the object form is still read.
    const props = (toolSpec("remember")?.inputSchema as { properties: Record<string, { items: { type: unknown } }> }).properties;
    for (const f of ["feelings", "feelingsNow", "traits"]) expect(props[f]?.items.type).toBe("string");
  });

  // Changed 2026-11-13: the bad sibling is read on its scale and said, and lands too.
  test("session_end entries carry their own dimensions, and a bad one is read on itself alone", async () => {
    const s = server();
    const body = payload(
      await s.call("session_end", {
        session: SESSION,
        memories: [
          {
            content: "The nightly export runs before the backup, which is why a failed export leaves a stale copy.",
            relevance: 0.7,
            emotional: 0.1,
            predictive: 0.9,
          },
          { content: "A sibling entry whose relevance is nonsense.", relevance: 4 },
          { content: "A third entry that claims nothing at all and should still land." },
        ],
      }),
    );
    const outcomes = body["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    expect(outcomes[1]?.["stored"]).toBe(true);
    expect(outcomes[1]?.["readAs"]).toContainEqual({ field: "relevance", sent: "4", readAs: "0.4" });
    expect(outcomes[0]?.["readAs"]).toBeUndefined();
    expect(outcomes[2]?.["stored"]).toBe(true);
    const first = s.counterpart.store.row(outcomes[0]?.["id"] as string);
    expect({ rel: first?.relevance, emo: first?.emotional, pred: first?.predictive }).toEqual({
      rel: 0.7,
      emo: 0.1,
      pred: 0.9,
    });
    // The unclaimed sibling got the floor rather than a zero.
    expect(s.counterpart.store.row(outcomes[2]?.["id"] as string)?.claimed).toBe(
      TUNABLES.AUTHORED_DEFAULT_CLAIM,
    );
  });

  // Changed 2026-11-13 (write tools fail open): a kind outside the enum used
  // to refuse the entry (KIND_UNKNOWN); now a synonym is read and said, and
  // an unknown word is dropped by NAME with the kinds that exist, the entry kept.
  test("a kind outside the enum is read as a synonym or dropped by NAME with the kinds that exist (IMPROVEMENTS U11)", async () => {
    const s = server();
    const body = payload(
      await s.call("session_end", {
        session: SESSION,
        memories: [
          { content: "Plan of record for the credit seam, awaiting the owner's ruling on order and split.", kind: "project" },
          { content: "A sibling entry with a kind that exists, which still lands.", kind: "fact" },
          { content: "A third entry whose kind is not a word the kinds know at all.", kind: "vibe" },
        ],
      }),
    );
    const outcomes = body["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    expect(outcomes[0]?.["readAs"]).toContainEqual({ field: "kind", sent: "project", readAs: "entity" });
    expect(s.counterpart.store.row(outcomes[0]?.["id"] as string)?.kind).toBe("entity");
    expect(outcomes[1]?.["stored"]).toBe(true);
    expect(outcomes[1]?.["malformed"]).toBeUndefined();
    expect(outcomes[2]?.["stored"]).toBe(true);
    const dropped = outcomes[2]?.["dropped"] as Record<string, unknown>[];
    expect(dropped[0]).toMatchObject({ field: "kind", reason: "kind-unknown", sent: "vibe" });
    expect(String(dropped[0]?.["note"])).toContain("self, person, entity, skill, place, fact");
  });

  test("the mechanism behind the credential claim actually fires: redacted, and a bare credential is refused", async () => {
    const s = server();
    const stored = await s.call("remember", {
      text: "The staging deploy key is ghp_ABCDEFGHIJKLMNOPQRSTUV0123456789 and it rotates every month.",
    });
    expect(payload(stored)["stored"]).toBe(true);
    const doc = s.counterpart.store.readProse(payload(stored)["id"] as string);
    expect(doc.body).not.toContain("ghp_ABCDEFGHIJKLMNOPQRSTUV0123456789");
    expect(doc.body).toContain("REDACTED");

    const bare = await s.call("remember", { text: "ghp_ABCDEFGHIJKLMNOPQRSTUV0123456789" });
    expect(payload(bare)["stored"]).toBe(false);
    // A note that was nothing but a credential is empty once the credential is
    // gone, and the battery says exactly that rather than "stored, redacted".
    expect(payload(bare)["gate"]).toBe("empty-after-redaction");
  });

  test("the mechanism behind the duplicate claim actually fires", async () => {
    const s = server();
    const text = "The reservoir path floods after heavy rain and the loop has to go the long way.";
    expect(payload(await s.call("remember", { text }))["stored"]).toBe(true);
    const again = payload(await s.call("remember", { text }));
    expect(again["stored"]).toBe(false);
    expect(again["reason"]).toBe("duplicate-content");
  });
});

// ── note ────────────────────────────────────────────────────────────────────

describe("note — the ambient exception", () => {
  test("the note's own words ride the buffer as a span the deposit claims", async () => {
    const s = server();
    const text = "Decided the interpreter seat stays on the strongest tier, since the fallback carries the day.";
    const result = await s.call("remember", { text });
    expect(payload(result)["stored"]).toBe(true);
    // The jot's span is COVERED by the deposit, which is what stops the
    // end-of-session sweep from minting the same words a second time.
    const spans = s.counterpart.spans.spans("/scope/one");
    const jot = spans.find((span) => span.kind === "jot" && span.text === text);
    expect(jot).toBeDefined();
    expect(s.counterpart.spans.coverageReport("/scope/one").uncovered).toBe(0);
    expect(s.events("mcp.remember")[0]?.data?.["covers"]).toBeGreaterThanOrEqual(1);
  });

  test("a stub is refused: a note has to say something", async () => {
    const s = server();
    const result = payload(await s.call("remember", { text: "TODO" }));
    expect(result["stored"]).toBe(false);
    expect(result["gate"]).toBe("content-stub");
  });

  test("a missing or non-string text is the tool's own answer, not a protocol error", async () => {
    const s = server();
    expect(payload(await s.call("remember", {}))["reason"]).toBe("text-required");
    expect(payload(await s.call("remember", { text: "  " }))["reason"]).toBe("text-required");
    // Trim PR 2: the field no longer says which side operations stand in for text; the refusal does.
    expect(String(payload(await s.call("remember", {}))["detail"])).toContain("`settle`, `feelingsNow`, `remark`, `core` or `remove` alone");
    // Changed 2026-11-13: a salience that is not a number is dropped and said
    // beside the memory (it was refused `salience-not-a-number`).
    const loose = payload(await s.call("remember", { text: "The retry loop backs off for ninety seconds.", salience: "high" }));
    expect(loose["stored"]).toBe(true);
    expect(loose["dropped"]).toContainEqual(expect.objectContaining({ field: "salience", reason: "not-a-number", sent: "high" }));
  });
});

// ── recall ──────────────────────────────────────────────────────────────────

describe("recall — deliberate retrieval", () => {
  test("a handle expands exactly that memory; a near-miss is not-found, never a fuzzy search", async () => {
    const s = server();
    seed(s.counterpart);
    const id = s.counterpart.store.put({
      type: "memory",
      kind: "skill",
      title: "Sourdough starter",
      body: "The sourdough starter died after two weeks of neglect and needs daily feeding.",
    });

    const byId = payload(await s.call("recall", { handle: id }));
    expect(byId["reason"]).toBe("expanded");
    // ADJUSTED 2026-09-04: the payload field is `excerpt`, not `body`. The old
    // field shipped every body at full length and overflowed the host's
    // tool-result ceiling on 3 of 3 real calls; the bound is the fix, and the
    // rename is what makes "this may be less than the whole thing" visible.
    expect((byId["memories"] as { excerpt: string }[])[0]?.excerpt).toContain("sourdough");

    const byTitle = payload(await s.call("recall", { handle: "sourdough starter" }));
    expect(byTitle["reason"]).toBe("expanded");

    // The near miss is the whole point: a fuzzy search would have found it.
    const nearMiss = payload(await s.call("recall", { handle: "sourdough" }));
    expect(nearMiss["reason"]).toBe("handle-unknown");
    expect((nearMiss["memories"] as unknown[]).length).toBe(0);
  });

  test("exactly one argument: neither and both are refusals, not a best guess", async () => {
    const s = server();
    expect(payload(await s.call("recall", {}))["reason"]).toBe("no-argument");
    expect(payload(await s.call("recall", { handle: "x", question: "y" }))["reason"]).toBe(
      "both-arguments",
    );
    // `ids` is a THIRD path, under the same rule.
    expect(payload(await s.call("recall", { question: "y", ids: ["mem_x"] }))["reason"]).toBe(
      "both-arguments",
    );
    expect(payload(await s.call("recall", { ids: "mem_x" }))["reason"]).toBe(
      "ids-not-a-string-array",
    );
  });

  test("a question takes a mode, facts when none is sent, and an address takes none (Release B, 2026-10-03; #847)", async () => {
    const s = server();
    seed(s.counterpart);
    const id = s.counterpart.store.put({
      type: "memory",
      kind: "skill",
      title: "Sourdough starter",
      body: "The sourdough starter died after two weeks of neglect and needs daily feeding.",
    });
    // No mode: a facts search, and the answer names the other mode.
    const bare = await s.call("recall", { question: "what happened to my sourdough starter" });
    expect(bare.isError).toBeUndefined();
    expect(payload(bare)["mode"]).toBe("facts");
    expect(payload(bare)["ids"]).toContain(id);
    expect(String(payload(bare)["modeDefaulted"])).toContain('"meaning"');
    // An unknown mode: refused by name.
    const odd = await s.call("recall", { question: "sourdough", mode: "vibes" });
    expect(odd.isError).toBe(true);
    expect(payload(odd)["reason"]).toBe("mode-unknown");
    expect(String(payload(odd)["modes"])).toContain('"facts"');
    expect(String(payload(odd)["modes"])).toContain('"meaning"');
    // A bad page is refused too.
    expect(payload(await s.call("recall", { question: "sourdough", mode: "facts", page: 0 }))["reason"]).toBe(
      "page-not-a-positive-integer",
    );
    // facts answers with labeled lines.
    const facts = payload(await s.call("recall", { question: "what happened to my sourdough starter", mode: "facts" }));
    expect(facts["path"]).toBe("question");
    expect(facts["mode"]).toBe("facts");
    expect(facts["reason"]).toBe("answered");
    expect(facts["ids"]).toContain(id);
    expect(String(facts["answer"])).toContain(id);
    // meaning is its own path, answered by meaning.ts.
    const meaning = payload(await s.call("recall", { question: "what has the starter been to me", mode: "meaning" }));
    expect(meaning["path"]).toBe("question");
    expect(meaning["mode"]).toBe("meaning");
    expect(typeof meaning["answer"]).toBe("string");
    // A mode beside an address is ignored, and the result says so.
    const byId = payload(await s.call("recall", { ids: [id], mode: "facts" }));
    expect(byId["reason"]).toBe("expanded");
    expect(String(byId["modeIgnored"])).toContain("question only");
    const byHandle = payload(await s.call("recall", { handle: id, mode: "meaning" }));
    expect(byHandle["reason"]).toBe("expanded");
    expect(byHandle["modeIgnored"]).toBeDefined();
  });

  test("the result is bounded: excerpts in a list, and it says how to read one whole", async () => {
    // MEASURED 2026-09-04: three real `recall` calls returned 7, 8 and 12 full
    // bodies — 73,000 to 122,000 characters — and every one overflowed the
    // host's tool-result ceiling. The bound is the fix; this is its floor.
    const s = server();
    seed(s.counterpart);
    const long = "Sourdough notes. ".repeat(600); // ~10 KB, the shape of a hub
    for (let i = 0; i < 6; i++) {
      s.counterpart.store.put({
        type: "memory",
        kind: "skill",
        title: `Sourdough ${i}`,
        body: `${long} Entry ${i}: the sourdough starter died after neglect.`,
      });
    }
    const result = payload(await s.call("recall", { question: "my sourdough starter died", mode: "facts" }));
    const ids = result["ids"] as string[];
    expect(ids.length).toBeGreaterThan(0);
    const answer = String(result["answer"]);
    // No body shipped whole: every line is bounded, and the whole answer is
    // under the list budget.
    // LC1: a result's excerpt runs to FACTS_WHOLE_CHARS (700; was RECALL_EXCERPT_CHARS, 300).
    // 2026-12-22: past it by a bounded amount to finish a sentence, and the note of what is left out (it was 720).
    for (const line of answer.split("\n")) expect(line.length).toBeLessThanOrEqual(mostShown(FACTS_WHOLE_CHARS) + 90);
    expect(answer).not.toContain(long);
    expect(result["chars"] as number).toBeLessThanOrEqual(RECALL_RESULT_CHARS);
    expect(JSON.stringify(result).length).toBeLessThan(RECALL_RESULT_CHARS + 4000);
    // An excerpt names its own remedy.
    expect(answer).toContain("read any whole with ids");
    // The header counts what matched.
    expect(answer.split("\n")[0]).toMatch(/^\d+ match · showing \d+/);
    expect(result["matched"] as number).toBeGreaterThanOrEqual(ids.length);
  });

  test("ids expands a few of those in full, capped, and refuses one past the cap", async () => {
    const s = server();
    seed(s.counterpart);
    const bodies = [
      "The sourdough starter died after two weeks of neglect and needs daily feeding.",
      "The rye levain doubles in four hours at twenty-four degrees.",
      "The banneton needs rice flour or the dough welds itself to the cloth.",
      "The oven spring collapses when the score is too shallow.",
    ];
    const ids = bodies.map((body, i) =>
      s.counterpart.store.put({ type: "memory", kind: "skill", title: `Bread ${i}`, body }),
    );

    const three = payload(await s.call("recall", { ids: ids.slice(0, 3) }));
    expect(three["reason"]).toBe("expanded");
    expect(three["path"]).toBe("handle");
    const got = three["memories"] as { id: string; excerpt: string; truncated: boolean }[];
    expect(got.map((m) => m.id).sort()).toEqual([...ids.slice(0, 3)].sort());
    // FULL bodies on this path — that is what asking by id buys.
    for (const m of got) expect(m.truncated).toBe(false);
    expect(got.map((m) => m.excerpt).join("")).toContain("banneton");

    // One past the cap is a refusal by name, not a silent slice.
    const extra = Array.from({ length: RECALL_MAX_IDS + 1 - ids.length }, (_, i) =>
      s.counterpart.store.put({ type: "memory", kind: "skill", title: `Crumb ${i}`, body: `A crumb, number ${i}.` }),
    );
    const four = payload(await s.call("recall", { ids: [...ids, ...extra] }));
    expect(four["reason"]).toBe("ids-too-many");
    expect((four["memories"] as unknown[]).length).toBe(0);
    expect(four["refused"] as string).toContain(String(RECALL_MAX_IDS));

    // An unresolvable id is stated per id rather than folded into a total.
    const mixed = payload(await s.call("recall", { ids: [ids[0] as string, "mem_notreal"] }));
    expect(mixed["reason"]).toBe("expanded");
    expect(mixed["perId"]).toEqual([
      { id: ids[0] as string, reason: "expanded" },
      { id: "mem_notreal", reason: "handle-unknown" },
    ]);
  });

  test("even the id path stays under the wire budget", async () => {
    const s = server();
    seed(s.counterpart);
    const huge = "Long-form migrated material. ".repeat(2000); // ~58 KB each
    const ids = [0, 1, 2].map((i) =>
      s.counterpart.store.put({ type: "memory", kind: "fact", title: `Hub ${i}`, body: `${huge} ${i}` }),
    );
    const result = payload(await s.call("recall", { ids }));
    expect(result["chars"] as number).toBeLessThanOrEqual(RECALL_ID_RESULT_CHARS);
    expect(textOfResult(await s.call("recall", { ids })).length).toBeLessThan(RECALL_ID_RESULT_CHARS * 1.3);
    expect(result["truncated"]).toBe(true);
    for (const m of result["memories"] as { excerpt: string }[]) {
      expect(m.excerpt.length).toBeLessThanOrEqual(RECALL_BODY_CHARS);
    }
  });

  test("by id, a long body is read whole in parts (build B, 2026-09-28): the parts join back into the body, and the result names the next", async () => {
    const s = server();
    seed(s.counterpart);
    const body = Array.from({ length: 900 }, (_, i) => `Sentence ${i} of a long journal.`).join(" ");
    const id = s.counterpart.store.put({ type: "memory", kind: "fact", title: "A long one", body });
    const first = payload(await s.call("recall", { ids: [id] }));
    const [m1] = first["memories"] as { excerpt: string; part: number; parts: number; bodyChars: number }[];
    expect(m1?.part).toBe(1);
    expect(m1?.bodyChars).toBe(body.length);
    const parts = m1?.parts ?? 1;
    expect(parts).toBe(Math.ceil(body.length / RECALL_BODY_CHARS));
    expect(first["budget"] as string).toContain("part: 2");
    let whole = m1?.excerpt ?? "";
    for (let k = 2; k <= parts; k += 1) {
      const r = payload(await s.call("recall", { ids: [id], part: k }));
      whole += (r["memories"] as { excerpt: string }[])[0]?.excerpt ?? "";
    }
    expect(whole).toBe(body);
    const bad = await s.call("recall", { ids: [id], part: 0 });
    expect(bad.isError).toBe(true);
  });

  test("by id, ids past the result's room wait, named, rather than being cut", async () => {
    const s = server();
    seed(s.counterpart);
    const big = "x".repeat(RECALL_BODY_CHARS);
    const ids = Array.from({ length: 7 }, (_, i) => s.counterpart.store.put({ type: "memory", kind: "fact", title: `Big ${i}`, body: `${big}${i}` }));
    const r = payload(await s.call("recall", { ids }));
    const got = (r["memories"] as { id: string }[]).map((m) => m.id);
    const waiting = r["waiting"] as string[];
    expect(got.length).toBeGreaterThan(0);
    expect(waiting.length).toBeGreaterThan(0);
    expect([...got, ...waiting]).toEqual(ids);
    expect(r["more"] as string).toContain(waiting[0] as string);
  });

  test("a chapter comes back, and comes back LABELED journal — on every path (I14)", async () => {
    // The ruling of 2026-09-04: a chapter about the lighthouse conversation may
    // rightly come to mind, so nothing here is filtered out. What changes is
    // that the row says what it is, at the door the model reads.
    const s = server();
    seed(s.counterpart);
    const chapter = s.counterpart.store.put({
      type: "episode",
      kind: "self",
      title: "The lighthouse conversation",
      body: "## the lighthouse conversation\n\nWe talked for an hour about the lighthouse at Fernbrook Point and why it stopped turning.",
      source: "episode",
    });
    const memory = s.counterpart.store.put({
      type: "memory",
      kind: "fact",
      title: "Fernbrook Point",
      body: "The lighthouse at Fernbrook Point stopped turning in 1974 when the keeper left.",
    });

    // The question path: both rows come back, the chapter flagged.
    const asked = payload(await s.call("recall", { question: "the lighthouse at Fernbrook Point", mode: "facts" }));
    const ids = asked["ids"] as string[];
    expect(ids).toContain(chapter);
    expect(ids).toContain(memory);
    const lines = String(asked["answer"]).split("\n");
    const chapterLine = lines.find((l) => l.includes(chapter));
    const memoryLine = lines.find((l) => l.includes(memory));
    expect(chapterLine).toContain("[journal]");
    expect(memoryLine).not.toContain("[journal]");
    // The word is glossed once in the answer, so the mark is not one the
    // reader has to guess the meaning of.
    expect(String(asked["answer"])).toContain(FACTS_JOURNAL_GLOSS);

    // And the exact-address path says the same thing about the same row.
    const expanded = payload(await s.call("recall", { handle: chapter }));
    expect((expanded["memories"] as { journal: boolean }[])[0]?.journal).toBe(true);
    expect(String(expanded["journal"])).toContain("not a memory");
  });

  test("an address may name ONE chapter, epi_…#N: that chapter's words, its address and its moments", async () => {
    const s = server();
    seed(s.counterpart);
    const first = payload(await s.call("chapter", { session: SESSION, text: "We fixed the kiln thermostat together." }));
    const episode = first["episodeId"] as string;
    expect(s.counterpart.episodeAsk(SESSION, { turns: 40, bytes: 40_000 }).asked).toBe(true);
    const second = payload(await s.call("chapter", { session: SESSION, text: "Later we glazed the twelve bowls in celadon." }));
    expect(second["chapter"]).toBe(2);

    const byHandle = payload(await s.call("recall", { handle: `${episode}#2` }));
    expect(byHandle["reason"]).toBe("expanded");
    const [m] = byHandle["memories"] as { id: string; address: string; excerpt: string; moments: string[]; journal: boolean }[];
    expect(m?.id).toBe(episode);
    expect(m?.address).toBe(`${episode}#2`);
    expect(m?.excerpt).toContain("celadon");
    expect(m?.excerpt).not.toContain("thermostat");
    expect(Array.isArray(m?.moments)).toBe(true);
    expect(m?.journal).toBe(true);
    // The same through ids; a chapter that is not there is not-found, by name.
    const byIds = payload(await s.call("recall", { ids: [`${episode}#1`, `${episode}#9`] }));
    expect(byIds["perId"]).toEqual([
      { id: `${episode}#1`, reason: "expanded" },
      { id: `${episode}#9`, reason: "handle-unknown" },
    ]);
    expect((byIds["memories"] as { excerpt: string }[])[0]?.excerpt).toContain("thermostat");
  });

  test("a facts answer gives each result its labeled lines, and has no tiers", async () => {
    const s = server();
    seed(s.counterpart);
    const id = s.counterpart.store.put({
      type: "memory",
      kind: "skill",
      title: "Sourdough starter",
      body: "The sourdough starter died after two weeks of neglect and needs daily feeding.",
      salience: { relevance: 0.6, emotional: 0.2, predictive: 0.4 },
    });
    const result = payload(await s.call("recall", { question: "my sourdough starter died again", mode: "facts" }));
    expect(result["reason"]).toBe("answered");
    expect(result["ids"]).toContain(id);
    const answer = String(result["answer"]);
    // Who said it, its status and its event date — unknown on a row the
    // writer did not fill — and whether it still holds.
    expect(answer).toContain("speaker unknown");
    expect(answer).toContain("no event date");
    expect(answer).toContain("CURRENT");
    expect(answer).toMatch(/· words/);
    // No tiers any more (Release B): the order is match strength.
    expect(answer).not.toMatch(/\b(vivid|dim)\b/);
    expect(result["page"]).toBe(1);
    expect(result["pages"]).toBe(1);
  });

  test("the FIRST note is recallable by question, on a store of one", async () => {
    // The cold-stranger path, exactly: a fresh store with no identity core, one
    // memory through the `note` door, one question that plainly matches it.
    const s = server();
    const note = payload(
      await s.call("remember", {
        text: "The sourdough starter died after two weeks of neglect and needs daily feeding.",
      }),
    );
    const id = note["id"] as string;
    expect(note["stored"]).toBe(true);

    const result = payload(await s.call("recall", { question: "what happened to my sourdough starter", mode: "facts" }));
    expect(result["reason"]).toBe("answered");
    expect(result["ids"] as string[]).toContain(id);

    // The `handle` path agrees.
    const byHandle = payload(await s.call("recall", { handle: id }));
    expect(byHandle["reason"]).toBe("expanded");
  });

  test("I13 — REVISING the first note does not make it dark again", async () => {
    // The same cold-stranger store one step further on: the head is superseded
    // and archived. The successor answers; the superseded head is not delivered.
    const s = server();
    const first = payload(
      await s.call("remember", {
        text: "The sourdough starter died after two weeks of neglect and needs daily feeding.",
      }),
    )["id"] as string;
    const successor = s.counterpart.store.supersede(first, {
      type: "memory",
      kind: "fact",
      body: "The sourdough starter recovered after a week of daily feeding and is healthy.",
      // In reach (2026-10-10): a successor that claims nothing stands at 0.
      salience: { claimed: 0.5 },
    });

    const result = payload(
      await s.call("recall", { question: "what happened to my sourdough starter", mode: "facts" }),
    );
    expect(result["reason"]).toBe("answered");
    const ids = result["ids"] as string[];
    expect(ids).toContain(successor);
    expect(ids).not.toContain(first);
  });

  test("N=2 and N=3 at the note door: the first note keeps answering as the store grows", async () => {
    // A REGRESSION GUARD: the first note keeps answering as the store grows.
    const s = server();
    const first = payload(
      await s.call("remember", { text: "The sourdough starter died after two weeks of neglect." }),
    )["id"] as string;
    const second = payload(
      await s.call("remember", { text: "Bought hiking boots that finally fit properly." }),
    )["id"] as string;
    const ask = async (question: string): Promise<string[]> =>
      (payload(await s.call("recall", { question, mode: "facts" }))["ids"] ?? []) as string[];

    expect(await ask("what happened to my sourdough starter")).toContain(first);
    expect(await ask("are the new hiking boots comfortable")).toContain(second);

    const third = payload(await s.call("remember", { text: "The library closes early on Sundays now." }))[
      "id"
    ] as string;
    expect(await ask("what happened to my sourdough starter")).toContain(first);
    expect(await ask("when does the library close")).toContain(third);
  });

  test("a question nothing answers comes back empty rather than reaching for something", async () => {
    const s = server();
    seed(s.counterpart);
    const result = payload(
      await s.call("recall", { question: "zygomorphic bryophyte taxonomy fieldwork", mode: "facts" }),
    );
    expect(result["reason"]).toBe("nothing-came");
    expect((result["ids"] as unknown[]).length).toBe(0);
    expect(String(result["answer"])).toContain("Nothing matched");
  });

  test("the retired confidential mark (2026-10-21): a direct lookup and a list answer a non-owner like any other", async () => {
    const s = server({});
    seed(s.counterpart);
    const id = s.counterpart.store.put({
      type: "memory",
      kind: "person",
      title: "Clinic appointment",
      body: "The clinic appointment about the recurring migraines is on the fourteenth.",
      salience: { relevance: 0.7, emotional: 0.5, predictive: 0.5 },
      meta: { confidential: true },
    });

    const direct = payload(await s.call("recall", { handle: id }));
    expect(direct["reason"]).toBe("expanded");
    expect(direct["withheld"]).toBeUndefined();
    expect((direct["memories"] as unknown[]).length).toBe(1);

    const listed = payload(await s.call("recall", { question: "the clinic appointment migraines", mode: "facts" }));
    expect(listed["ids"] as string[]).toContain(id);
    expect(JSON.stringify(listed)).not.toContain("withheld");
  });

  test("recall and status deposit nothing and train nothing — G4, asserted directly", async () => {
    // NARROWED TWICE, AND THE SECOND TIME BY F5 (E2, 2026-09-20).
    //
    // It used to fingerprint `operational.sqlite` and claim recall wrote
    // NOTHING. That proved nothing either way: box 2 has been in WAL mode since
    // F1, so a write sits in the `-wal` and the file this walked was unchanged
    // — which is how the one telemetry row per call that E2 adds slipped past
    // it silently. On the v6 floor the point is sharper still: bodies, versions
    // and the journal are ROWS in `counterparts.sqlite`, so `prose/` and
    // `versions/` are v5 markers a v6 store does not have at all, and a file
    // fingerprint over box 1 would now hash an empty set.
    //
    // So there is no fingerprint here. The guarantee is §9.1 G4 — "ranking is
    // not recording; this path trains nothing and deposits nothing" — asserted
    // as itself, on content the store reads back: the same ids, the same
    // bodies, the same versions, the same `uses`, no `recall.decision` row, and
    // exactly the two telemetry rows.
    const s = server();
    seed(s.counterpart);
    await s.call("remember", { text: "The sourdough starter needs feeding every day or it dies off." });
    const readAll = (): string[] =>
      s.counterpart.store
        .list({ archived: false })
        .map((id) => `${id}:${s.counterpart.store.read(id).doc.body}`);
    const before = readAll();
    const beforeIds = s.counterpart.store.list({ archived: false });
    const beforeUses = beforeIds.map((id) => s.counterpart.store.physicsOf(id).uses);
    const beforeVersions = beforeIds.map((id) => s.counterpart.store.versions(id).length);
    const rowsOf = (name: string): number =>
      s.counterpart.store.eventLog({ name, limit: 100 }).length;
    const beforeRecallRows = rowsOf("recall.decision");

    await s.call("recall", { question: "sourdough starter feeding", mode: "facts" });
    await s.call("recall", { handle: "Sourdough" });
    await s.call("status", {});

    // EVERY BODY, READ BACK: identical. WAL-proof, and it is the thing the old
    // fingerprint was reaching for.
    expect(readAll()).toEqual(before);
    expect(beforeIds.map((id) => s.counterpart.store.versions(id).length)).toEqual(beforeVersions);
    expect(s.counterpart.store.list({ archived: false })).toEqual(beforeIds);
    expect(beforeIds.map((id) => s.counterpart.store.physicsOf(id).uses)).toEqual(beforeUses);
    // The ambient path's own record is NOT written by the deliberate one:
    // `build()` is the pure half and `recall()` is the half that records.
    expect(rowsOf("recall.decision")).toBe(beforeRecallRows);
    // BOX 2: exactly the two telemetry rows, one per recall call. `status`
    // writes none — its ring emit is all it has ever had.
    expect(rowsOf("mcp.recall")).toBe(2);
  });

  test("the deliberate look leaves ONE durable row per call — counts and verdicts, never the question", async () => {
    // `docs/recall-surfacing-diagnosis-2026-09-18.md`: the whole MCP tool
    // surface wrote no durable row, so the fired view could only call the
    // mechanism blind. E2 closes that for recall.
    const s = server();
    seed(s.counterpart);
    const id = s.counterpart.store.put({
      type: "memory",
      kind: "skill",
      title: "Sourdough starter",
      body: "The sourdough starter died after two weeks of neglect and needs daily feeding.",
    });
    const secret = "pangolin-vellichor-quotidian";
    await s.call("recall", { question: `what happened to my sourdough starter ${secret}`, mode: "facts" });
    await s.call("recall", { handle: id });
    await s.call("recall", { handle: "no such memory anywhere" });

    const rows = s.counterpart.store.eventLog({ name: "mcp.recall", limit: 20 });
    expect(rows.length).toBe(3);
    const p = rows.map((r) => JSON.parse(r.payload ?? "{}") as Record<string, unknown>);

    // NOT ONE BYTE OF THE QUESTION, anywhere in any row — only its length.
    expect(JSON.stringify(rows)).not.toContain(secret);
    expect(p[0]?.["queryChars"]).toBe(`what happened to my sourdough starter ${secret}`.length);
    expect(p[0]?.["path"]).toBe("question");
    // THE IDS IT DELIVERED (2026-10-11), bounded, and the session it served:
    // what a look-up opened and what an answer showed — nothing for an
    // address that answered nothing.
    expect(p[1]?.["ids"]).toEqual([id]);
    expect(p[1]?.["idCount"]).toBe(1);
    expect(p[0]?.["ids"] as string[]).toContain(id);
    expect(p[0]?.["idCount"]).toBe((p[0]?.["ids"] as string[]).length);
    expect(p[2]?.["ids"]).toEqual([]);
    expect(p[2]?.["idCount"]).toBe(0);
    for (const row of p) expect(row["session"]).toBe(SESSION);

    // The expansion path counts what it opened; the question path counts what
    // its answer showed, and neither claims the other's number.
    expect(p[1]?.["expanded"]).toBe(1);
    expect(p[1]?.["surfaced"]).toBe(0);
    expect(p[0]?.["expanded"]).toBe(0);
    // A question's row says its mode, how many matched and how many it showed.
    expect(p[0]?.["mode"]).toBe("facts");
    expect(p[0]?.["matched"] as number).toBeGreaterThanOrEqual(1);
    expect(p[0]?.["surfaced"] as number).toBeGreaterThanOrEqual(1);
    expect(p[0]?.["surfaced"] as number).toBeLessThanOrEqual(p[0]?.["matched"] as number);
    expect(p[0]?.["page"]).toBe(1);
    expect(typeof p[0]?.["blockedBy"]).toBe("object");

    // WHAT WAS PREVENTED. An address that answers nothing says so by name.
    expect((p[2]?.["blockedBy"] as Record<string, number>)["handle-unknown"]).toBe(1);
  });

  test("a recall row names every id it delivered, and an unbound server writes no session", async () => {
    const s = server({ session: undefined });
    seed(s.counterpart);
    const ids = Array.from({ length: RECALL_MAX_IDS }, (_, i) =>
      s.counterpart.store.put({ type: "memory", kind: "fact", title: `Note ${String(i)}`, body: `Numbered note ${String(i)} about the garden.` }),
    );
    const out = payload(await s.call("recall", { ids }));
    const delivered = (out["memories"] as { id: string }[]).map((m) => m.id);
    expect(delivered.length).toBeGreaterThan(0);
    const row = s.counterpart.store.eventLog({ name: "mcp.recall", limit: 5 })[0];
    const p = JSON.parse(row?.payload ?? "{}") as Record<string, unknown>;
    expect(p["ids"]).toEqual(delivered);
    expect(p["idCount"]).toBe(delivered.length);
    // No sentinel: a reader falls back on its own guess, not on "unbound".
    expect("session" in p).toBe(false);
  });

  test("boundedIds keeps distinct ids in order, at most ROW_IDS_MAX, with the true count", () => {
    const many = Array.from({ length: ROW_IDS_MAX + 5 }, (_, i) => `mem_${String(i)}`);
    const out = boundedIds([...many, "mem_0", "mem_1", ""]);
    expect(out.ids).toEqual(many.slice(0, ROW_IDS_MAX));
    expect(out.idCount).toBe(ROW_IDS_MAX + 5);
    expect(boundedIds([])).toEqual({ ids: [], idCount: 0 });
  });

  test("an observer session writes no recall row at all", async () => {
    // The stand-down is the store's own (observer-mode G7), so this is really a
    // check that the row went through `noteAdapterEvent` and not around it.
    const owner = server();
    seed(owner.counterpart);
    const watcher = server({ observer: true });
    await watcher.call("recall", { question: "sourdough starter feeding", mode: "facts" });
    expect(owner.counterpart.store.eventLog({ name: "mcp.recall", limit: 5 }).length).toBe(0);
  });
});

// ── status ──────────────────────────────────────────────────────────────────

describe("status — the census", () => {
  test("the journal is counted APART from the memories, and the census says so", async () => {
    // An episode neither decays nor exits (`sleep/types.ts#isJournal`), so
    // counting it as a memory would report as "held" a row that can never
    // leave — and a count that quietly excludes something is worse.
    const s = server();
    s.counterpart.store.put({
      type: "memory",
      kind: "self",
      body: "What that day taught, which is a different thing from the account of it.",
    });
    s.counterpart.store.put({
      type: "episode",
      kind: "self",
      body: "## chapter 1 — lived day 0\n\nThe account itself.\n",
      source: "episode",
    });
    const census = payload(await s.call("status", {}));
    expect(census["live"]).toBe(1);
    expect(census["journal"]).toBe(1);
    expect((census["byKind"] as Record<string, number>)["self"]).toBe(1);
    expect(String(census["counts"])).toContain("MEMORIES");
  });


  test("counts by kind and band, symmetry counters, and what was removed — no ids, bodies or hashes", async () => {
    const s = server();
    seed(s.counterpart);
    const removed = s.counterpart.store.put({
      type: "memory",
      kind: "person",
      body: "An acquaintance from the climbing gym who moved away last spring.",
    });
    const secret = "a body that must never appear in a census";
    const kept = s.counterpart.store.put({ type: "memory", kind: "place", body: secret });
    s.counterpart.store.appendRemovalRecord({ memoryId: removed, stage: "requested", actor: "owner" });
    s.counterpart.store.appendRemovalRecord({ memoryId: removed, stage: "complete", actor: "owner" });

    const census = payload(await s.call("status", {}));
    const text = JSON.stringify(census);

    expect(census["live"] as number).toBeGreaterThan(0);
    expect((census["byKind"] as Record<string, number>)["fact"]).toBe(FILLER.length);
    expect((census["byBand"] as Record<string, number>)["episodic"]).toBeGreaterThan(0);
    const removals = census["removed"] as Record<string, unknown>;
    expect(removals["count"]).toBe(1);
    expect((removals["kinds"] as Record<string, number>)["person"]).toBe(1);
    expect((removals["dates"] as string[])[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Symmetry (CONTRACT §7 OQ2): born versus left, per kind.
    const symmetry = census["symmetry"] as Record<string, Record<string, number>>;
    expect(symmetry["created"]?.["person"]).toBe(1);
    expect(symmetry["exited"]?.["person"]).toBe(1);

    // Content-by-reference, checked rather than promised: no bodies, no ids,
    // no content hashes anywhere in the payload (scar §2.20).
    expect(text).not.toContain(secret);
    expect(text).not.toContain(removed);
    expect(text).not.toContain(kept);
    expect(text).not.toContain(s.counterpart.store.read(kept).contentHash);
  });
});

// ── session_end ─────────────────────────────────────────────────────────────

describe("session_end — the memories half of the Stop ask's return channel", () => {
  test("the dump lands as authored memory, one entry at a time", async () => {
    const s = server();
    const result = payload(
      await s.call("session_end", {
        session: SESSION,
        memories: [
          { content: "The flow-walk fix arc closed with the accommodation firing at the 0.52 bar.", kind: "fact" },
          { content: "Mike prefers the decision talked through in chat, not filed in a document.", kind: "person" },
        ],
      }),
    );
    expect(result["deposited"]).toBe(2);
    expect(result["refused"]).toBe(0);
    const ids = (result["outcomes"] as { id?: string }[]).map((o) => o.id);
    for (const id of ids) {
      expect(s.counterpart.store.has(id as string)).toBe(true);
    }
  });

  test("it is bound to one session: another session's id is refused", async () => {
    const s = server();
    const result = payload(
      await s.call("session_end", {
        session: "sess_someone_else",
        memories: [{ content: "Something learned in a session this server never saw." }],
      }),
    );
    expect(result["reason"]).toBe("session-mismatch");
    expect(s.counterpart.store.list().length).toBe(0);
  });

  test("an unbound server refuses a bare dump — a claim with no id is not a wildcard", async () => {
    const s = server({ session: undefined });
    const result = payload(
      await s.call("session_end", { memories: [{ content: "A dump with no day to belong to." }] }),
    );
    expect(result["reason"]).toBe("session-required");
    // The refusal tells the model what to do about it, which is the whole
    // difference between a refusal and a dead end.
    expect(String(result["detail"])).toContain("session");
    expect(s.counterpart.store.list().length).toBe(0);
  });

  test("entries are isolated: one refused entry does not take its siblings down", async () => {
    const s = server();
    const result = payload(
      await s.call("session_end", {
        session: SESSION,
        memories: [
          { content: "ghp_ABCDEFGHIJKLMNOPQRSTUV0123456789" },
          { content: "The migration has to run before the container boots, or it comes up empty." },
          { content: "TODO" },
        ],
      }),
    );
    expect(result["deposited"]).toBe(1);
    expect(result["refused"]).toBe(2);
    const outcomes = result["outcomes"] as { stored: boolean; gate?: string }[];
    expect(outcomes[0]?.stored).toBe(false);
    expect(outcomes[1]?.stored).toBe(true);
    expect(outcomes[2]?.gate).toBe("content-stub");
  });
});

// ── the lazy bind ───────────────────────────────────────────────────────────

/**
 * The bind matrix. This host launches its MCP servers from a static config, so
 * `--session` never arrives and every dump for the first run was refused; the
 * lazy bind is the answer, and its whole safety argument is that the id is
 * CORROBORATED against host state the model cannot write.
 *
 * Every row here writes the registry through `recordSession` — the same function
 * the hooks call — rather than hand-rolling JSON, so a change to the record
 * shape cannot pass this suite while breaking the hooks.
 */
describe("the lazy session bind", () => {
  const dump = (session?: string): Record<string, unknown> => ({
    ...(session === undefined ? {} : { session }),
    memories: [{ content: "The MCP server learns its session from the hooks' registry, not from the model." }],
  });

  function live(sessionId: string, scope: string, phase: "start" | "boundary" | "end" = "start"): void {
    expect(recordSession(dir, { sessionId, scope, phase })).not.toBeNull();
  }

  test("a valid claim binds the server, and the deposit lands under the claimed session", async () => {
    live("sess_live_1", "/proj/alpha");
    const s = server({ session: undefined, scope: "/proj/alpha" });
    const result = payload(await s.call("session_end", dump("sess_live_1")));
    expect(result["session"]).toBe("sess_live_1");
    expect(result["deposited"]).toBe(1);
    expect(s.session).toBe("sess_live_1");
    expect(s.events("mcp.session.bound")[0]?.data?.["source"]).toBe("registry");
  });

  test("the bind is for the life of the process: a second, different id is refused", async () => {
    live("sess_live_1", "/proj/alpha");
    live("sess_live_2", "/proj/alpha");
    const s = server({ session: undefined, scope: "/proj/alpha" });
    expect(payload(await s.call("session_end", dump("sess_live_1")))["deposited"]).toBe(1);
    const second = payload(await s.call("session_end", dump("sess_live_2")));
    expect(second["reason"]).toBe("session-mismatch");
    // The first session's memory stands; the second session's does not exist.
    expect(s.counterpart.store.list().length).toBe(1);
  });

  test("an id nobody recorded is refused — the registry is the corroboration", async () => {
    const s = server({ session: undefined, scope: "/proj/alpha" });
    const result = payload(await s.call("session_end", dump("sess_invented")));
    expect(result["reason"]).toBe("session-unknown");
    expect(s.session).toBeNull();
    expect(s.counterpart.store.list().length).toBe(0);
  });

  test("an ENDED session is refused: its memories belong to the sweep now", async () => {
    live("sess_over", "/proj/alpha");
    live("sess_over", "/proj/alpha", "end");
    const s = server({ session: undefined, scope: "/proj/alpha" });
    const result = payload(await s.call("session_end", dump("sess_over")));
    expect(result["reason"]).toBe("session-not-live");
    expect(s.events("mcp.session.unbound").at(-1)?.data?.["reason"]).toBe("ended");
  });

  test("a session silent past the TTL is refused, and the TTL is the only thing that decides it", async () => {
    live("sess_stale", "/proj/alpha");
    const stale = server({ session: undefined, scope: "/proj/alpha", now: () => Date.now() + SESSION_TTL_MS + 1_000 });
    expect(payload(await stale.call("session_end", dump("sess_stale")))["reason"]).toBe("session-not-live");
    expect(stale.events("mcp.session.unbound").at(-1)?.data?.["reason"]).toBe("stale");
    // The same record, one second inside the window: bound.
    const fresh = server({ session: undefined, scope: "/proj/alpha", now: () => Date.now() + SESSION_TTL_MS - 1_000 });
    expect(payload(await fresh.call("session_end", dump("sess_stale")))["deposited"]).toBe(1);
  });

  test("a live session in ANOTHER project is refused — a dump belongs to the project that lived it", async () => {
    live("sess_elsewhere", "/proj/beta");
    const s = server({ session: undefined, scope: "/proj/alpha" });
    const result = payload(await s.call("session_end", dump("sess_elsewhere")));
    expect(result["reason"]).toBe("scope-mismatch");
    expect(s.counterpart.store.list().length).toBe(0);
  });

  test("scope comparison is PHYSICAL: a symlinked path and its target are the same project", async () => {
    const realProject = mkdtempSync(join(tmpdir(), "counterparts-proj-"));
    const links = mkdtempSync(join(tmpdir(), "counterparts-link-"));
    const linked = join(links, "link-to-project");
    try {
      symlinkSync(realProject, linked);
      live("sess_symlink", linked);
      // The server's own scope names the target; the hook recorded the link.
      const s = server({ session: undefined, scope: realProject });
      expect(payload(await s.call("session_end", dump("sess_symlink")))["deposited"]).toBe(1);
    } finally {
      rmSync(links, { recursive: true, force: true });
      rmSync(realProject, { recursive: true, force: true });
    }
  });

  test("an explicit --session still wins: the registry is never consulted, and a bad claim is a mismatch", async () => {
    // A registry that says something ELSE about both ids. The launched server
    // does not care: being told is the preferred path and it is unchanged.
    live("sess_other", "/proj/beta");
    const s = server({ scope: "/proj/alpha" });
    expect(s.launchedSession).toBe(SESSION);
    expect(payload(await s.call("session_end", dump(SESSION)))["deposited"]).toBe(1);
    expect(payload(await s.call("session_end", dump("sess_other")))["reason"]).toBe("session-mismatch");
    expect(s.events("mcp.session.bound")).toEqual([]);
  });

  test("a session id is a FILENAME, and the claim comes from a model: traversal is not looked up", async () => {
    const s = server({ session: undefined, scope: "/proj/alpha" });
    for (const bad of ["../../etc/passwd", "..", "sess/../other", "sess one"]) {
      expect(payload(await s.call("session_end", dump(bad)))["reason"]).toBe("session-unknown");
    }
    expect(s.session).toBeNull();
  });

  test("once bound, the session id reaches the other tools too — no more literal \"mcp\"", async () => {
    live("sess_gate", "/proj/alpha");
    const s = server({ session: undefined, scope: "/proj/alpha" });
    await s.call("session_end", dump("sess_gate"));
    expect(s.session).toBe("sess_gate");
    // `note` and `recall` both read `this.session`, so both stop borrowing the
    // shared "mcp" gate-state row the moment the bind lands (INTERFACE-GAPS §6).
    const noted = payload(await s.call("remember", { text: "A note written after the bind rides the same session as the dump." }));
    expect(noted["stored"]).toBe(true);
    expect(payload(await s.call("recall", { question: "what binds this server?", mode: "facts" }))["path"]).toBeDefined();
    expect(s.counterpart.store.row(noted["id"] as string)?.origin_scope).toBe("/proj/alpha");
  });
});

describe("the scope default", () => {
  test("no --scope means this process's working directory, not the store dir", () => {
    const s = server({ scope: undefined });
    expect(s.scope).toBe(process.cwd());
    expect(s.scopeSource).toBe("cwd");
    // Reported at startup: which default won is on the record from event one.
    expect(s.events("mcp.scope")[0]?.data?.["source"]).toBe("cwd");
  });

  test("an explicit scope wins, and the store dir is the last resort only", () => {
    expect(resolveScope("/proj/alpha", "/data")).toEqual({ scope: "/proj/alpha", source: "flag" });
    expect(resolveScope(undefined, "/data").source).toBe("cwd");
    // The one case the store fallback exists for: no working directory at all.
    const cwd = process.cwd;
    try {
      process.cwd = (): string => {
        throw new Error("ENOENT");
      };
      expect(resolveScope(undefined, "/data")).toEqual({ scope: "/data", source: "store" });
    } finally {
      process.cwd = cwd;
    }
  });

  test("a memory authored through the server is stamped with the PROJECT, not the store path", async () => {
    const s = server({ scope: "/proj/alpha" });
    const body = payload(await s.call("remember", { text: "Origin scope is the project the session ran in, never the store's own directory." }));
    const id = body["id"] as string;
    expect(s.counterpart.store.row(id)?.origin_scope).toBe("/proj/alpha");
    expect(s.counterpart.store.row(id)?.origin_scope).not.toBe(dir);
  });
});

// ── `updates` as a field ────────────────────────────────────────────────────

describe("`updates` is a field on `note`, not prose", () => {
  test("a declared id that resolves is written to meta as the RESOLVED id", async () => {
    const s = server();
    const first = payload(
      await s.call("remember", { text: "Deploys go out at 4pm on Thursdays, after the migration window closes." }),
    );
    const target = first["id"] as string;
    const second = payload(
      await s.call("remember", {
        text: "Deploys moved to 10am on Tuesdays, because the Thursday window collided with the finance batch.",
        updates: target,
      }),
    );
    expect(second["stored"]).toBe(true);
    expect(s.counterpart.store.readProse(second["id"] as string).meta[UPDATES_META_KEY]).toBe(target);
  });

  test("an unresolvable declaration lands UNLINKED — never refused", async () => {
    const s = server();
    const body = payload(
      await s.call("remember", {
        text: "The retro moved to Fridays, which is a real thing to remember whatever it revises.",
        updates: "mem_that_never_existed",
      }),
    );
    expect(body["stored"]).toBe(true);
    expect(
      s.counterpart.store.readProse(body["id"] as string).meta[UPDATES_META_KEY],
    ).toBeUndefined();
  });

  test("a declaration naming a REMOVED memory lands UNLINKED too — the call does not fail", async () => {
    const s = server();
    const first = payload(await s.call("remember", { text: "The boiler service is booked for the first week of November." }));
    const gone = first["id"] as string;
    s.counterpart.store.appendRemovalRecord({ memoryId: gone, stage: "requested", actor: "owner", reason: "test" });
    s.counterpart.store.appendRemovalRecord({ memoryId: gone, stage: "dark", actor: "owner", reason: "test" });
    const res = await s.call("remember", {
      text: "The boiler service moved to the second week of November after the engineer called.",
      updates: gone,
      how: "changed",
    });
    const body = payload(res);
    expect(res.isError ?? false).toBe(false);
    expect(body["stored"]).toBe(true);
    expect(s.counterpart.store.readProse(body["id"] as string).meta[UPDATES_META_KEY]).toBeUndefined();
    // Reported as not landing: nothing was settled against the removed memory.
    expect(body["settled"]).toMatchObject({ ok: false, applied: false, path: "none", reason: "target-removed" });
  });

  test("a REMOVED target never falls back to content matching: a live near-copy is not updated in its place (review of #422)", async () => {
    const s = server();
    const twin = payload(await s.call("remember", { text: "The boiler service is booked for the first week of November with the usual engineer." }))["id"] as string;
    const gone = payload(await s.call("remember", { text: "The boiler service is booked for the first week of November." }))["id"] as string;
    s.counterpart.store.appendRemovalRecord({ memoryId: gone, stage: "requested", actor: "owner", reason: "test" });
    s.counterpart.store.appendRemovalRecord({ memoryId: gone, stage: "dark", actor: "owner", reason: "test" });
    const res = await s.call("remember", {
      text: "The boiler service is booked for the second week of November with the usual engineer.",
      updates: gone,
      how: "changed",
    });
    const body = payload(res);
    expect(res.isError ?? false).toBe(false);
    expect(body["stored"]).toBe(true);
    expect(s.counterpart.store.readProse(body["id"] as string).meta[UPDATES_META_KEY]).toBeUndefined();
    // The writer learns it was REMOVED, not merely unfound; the twin is untouched.
    expect(body["settled"]).toMatchObject({ ok: false, applied: false, reason: "target-removed" });
    expect(String((body["settled"] as { detail: string }).detail)).toContain("removed");
    expect(s.counterpart.store.row(twin)?.archived).toBe(0);
    expect((s.counterpart.store.contradictionsOf([twin]).get(twin) ?? []).length).toBe(0);
    // Without a `how`, the removal is still said.
    const bare = payload(await s.call("remember", { text: "The boiler service is booked for the third week of November.", updates: gone }));
    expect(bare["settled"]).toMatchObject({ ok: false, reason: "target-removed" });
  });

  test("the schema OFFERS the field — the ask tells the model it is a field, so it has to exist", () => {
    const props = (toolSpec("remember")?.inputSchema as { properties: Record<string, unknown> }).properties;
    expect(props["updates"]).toBeDefined();
    const entry = (
      (toolSpec("session_end")?.inputSchema as { properties: Record<string, { items?: { properties?: Record<string, unknown> } }> })
        .properties["memories"]?.items?.properties ?? {}
    );
    expect(entry["updates"]).toBeDefined();
  });
});

// ── observer ────────────────────────────────────────────────────────────────

describe("observer stands down over the wire", () => {
  test("every tool that writes stands down and SAYS so, recall reads, and nothing durable moves", async () => {
    // An observer no longer mints an absent store (cli INTERFACE-GAPS §7).
    Store.open({ dir }).close();
    const s = server({ observer: true });
    const before = fingerprint(dir);

    const calls: [string, Record<string, unknown>][] = [
      ["note", { text: "An instrument must not deposit this." }],
      ["status", {}],
      ["session_end", { session: SESSION, memories: [{ content: "Nor this." }] }],
      ["chapter", { session: SESSION, text: "Nor an instrument's own first-person reflection." }],
    ];
    for (const [name, args] of calls) {
      const result = await s.call(name, args);
      const body = payload(result);
      expect(body["stoodDown"]).toBe(true);
      expect(body["stance"]).toBe("observer");
      expect(result.isError).toBe(true);
    }
    // `recall` READS under observer (2026-12-31; `test/observer-recall.test.ts`
    // holds every door and the whole data dir): answered, marked as an
    // observer's read, and nothing written.
    const read = await s.call("recall", { question: "anything at all", mode: "facts" });
    expect(payload(read)["stoodDown"]).toBeUndefined();
    expect(payload(read)["path"]).toBe("question");
    expect(typeof payload(read)["observerRead"]).toBe("string");
    expect(read.isError).toBeUndefined();
    expect(fingerprint(dir)).toBe(before);
    // A stood-down tool is DISTINGUISHABLE from a broken one (scar §2.4): the
    // telemetry says which tool stood down, every time. And an observer's
    // read is told from an ordinary one.
    expect(s.events("mcp.observer.standdown").length).toBe(calls.length);
    expect(s.events("mcp.observer.read").length).toBe(1);
  });

});

// ── dependency direction ────────────────────────────────────────────────────

describe("the core imports nothing from this adapter", () => {
  test("no file under src/core mentions adapters/mcp", () => {
    const root = join(import.meta.dir, "..", "src", "core");
    const offenders: string[] = [];
    const walk = (path: string): void => {
      for (const name of readdirSync(path)) {
        const full = join(path, name);
        if (statSync(full).isDirectory()) {
          walk(full);
          continue;
        }
        if (!name.endsWith(".ts")) continue;
        if (readFileSync(full, "utf8").includes("adapters/mcp")) offenders.push(full);
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });

  test("a Store opened straight at the temp dir sees what the tools wrote — the tools compose, they do not re-wire", async () => {
    const s = server();
    await s.call("remember", { text: "Composition means the store is the same store, not a private one." });
    const direct = Store.open({ dir });
    open.push(direct);
    expect(direct.list({ archived: false }).length).toBe(1);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// The deliberate ask embeds IN LINE — the half of the ruling that may
// ═══════════════════════════════════════════════════════════════════════════
/**
 * The ruling of 2026-09-04 splits the two retrieval paths on latency, not on
 * principle: the ambient hook may not embed (a 1200 ms budget, a person
 * mid-sentence, and a synchronous pass that ABORTS rather than degrades), and
 * the deliberate ask may (someone typed a question and is waiting).
 *
 * Before this, `answerQuestion` built its turn with no vector at all, so the
 * tool that exists to look harder looked with one channel of three.
 */
describe("the recall tool embeds the question when it can, and SAYS SO when it cannot", () => {
  /** The narrow face the server takes. A test supplies its own; production
   *  supplies `claude-code/embed-client.ts`'s `LiveEmbedder`, opened by the
   *  entry point that holds the credential. */
  function embedder(vector: number[] | null): { vector(text: string): Promise<number[] | null>; asked: string[] } {
    const asked: string[] = [];
    return {
      asked,
      vector: async (text: string) => {
        asked.push(text);
        return vector;
      },
    };
  }

  test("a question is embedded once, and the answer names the channel that ran", async () => {
    const emb = embedder([0.1, 0.2, 0.3]);
    const s = server({ embedder: emb });
    seed(s.counterpart);
    const out = await s.call("recall", { question: "What did we decide about the storage split?", mode: "facts" });
    expect(emb.asked).toEqual(["What did we decide about the storage split?"]);
    expect(out.structuredContent["semantic"]).toBe("in-line");
    expect(s.events("mcp.recall")[0]?.data?.["semantic"]).toBe("in-line");
  });

  test("no embedder ⇒ the ask still answers, LEXICALLY, and says which channel was dark", async () => {
    const s = server();
    seed(s.counterpart);
    const out = await s.call("recall", { question: "What did we decide about the storage split?", mode: "facts" });
    // Degraded, not failed: guarantee 1 is "degrade to lexical-only rather than
    // fail", and the caller is told rather than handed a quietly thinner answer.
    expect(out.structuredContent["semantic"]).toBe("embedder-off");
    expect(out.isError).toBeUndefined();
  });

  test("an embedder that refuses is `embed-failed`, not silence", async () => {
    const s = server({ embedder: embedder(null) });
    seed(s.counterpart);
    const out = await s.call("recall", { question: "What did we decide about the storage split?", mode: "facts" });
    expect(out.structuredContent["semantic"]).toBe("embed-failed");
  });

  test("the HANDLE path embeds nothing — an exact address needs no vector", async () => {
    const emb = embedder([0.1, 0.2, 0.3]);
    const s = server({ embedder: emb });
    seed(s.counterpart);
    const out = await s.call("recall", { handle: "nothing-by-this-name" });
    expect(emb.asked).toEqual([]);
    expect(out.structuredContent["semantic"]).toBe("none");
  });

  test("an OBSERVER opens no socket, whatever the host handed it (scar E7)", async () => {
    const emb = embedder([0.1, 0.2, 0.3]);
    // An observer refuses to open a store that does not exist, so the dir is
    // initialized by an ordinary session first — as it would be in life.
    server().counterpart.close();
    const s = server({ observer: true, embedder: emb });
    await s.call("recall", { question: "Anything at all?", mode: "facts" });
    expect(emb.asked).toEqual([]);
  });
});
