/**
 * THE PRE-SEND CHECK AND THE MARKS' LOOSER MATCHER (2026-12-21, PAGE-LAB v3
 * step 2, behind the SOURCED-PAGE lab switch, off by default).
 *
 *   1. The hook's own door: a PreToolUse payload to `bin/hook.ts` as a
 *      process. An outward tool's words that echo a cited page line bring that
 *      line's source; an uncited line's, its candidate source by the word
 *      matcher; a gh comment through Bash too. It never blocks (exit 0, no
 *      permission decision), stays under its byte cap, and says nothing with
 *      the switch off, for a tool that isn't outward, or for a bad payload.
 *   2. The wiring is opt-in: the default hooks block is as it was.
 *   3. The marks' matcher: an uncited line sharing two distinctive words with
 *      a memory shows "since changed" once it is corrected (DEL1's own
 *      thresholds, three words, would not), and a cited source's move outranks
 *      a word match under the cap.
 *
 * Hermetic: one temp dir per test, removed after it; the hook runs with HOME
 * set inside it and a named config. Invented examples only.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import { scopesPath, setScope, writeScopes } from "../src/adapters/scopes.js";
import { HOST_EVENTS, PRE_SEND_EVENT, preSendHooks, settingsBlock } from "../src/adapters/cli/install.js";
import { Counterpart } from "../src/core/counterpart.js";
import { MENTIONS_TUNABLES, mentionMatcher } from "../src/core/self/mentions.js";
import { claimKey } from "../src/core/self/page.js";
import { PRE_SEND_TUNABLES, outwardDraft, preSendMatcher } from "../src/core/self/pre-send.js";
import { SOURCED_PAGE_KEY, SOURCED_TUNABLES, markedPage } from "../src/core/self/sourced.js";
import type { SentenceSource } from "../src/core/self/sourced.js";
import type { PutInput } from "../src/core/store/index.js";

const HOOK = resolve(import.meta.dir, "../src/adapters/claude-code/bin/hook.ts");
const SESSION = "s-presend";
const SCOPE = "/proj/orchard";
const CEILING = 12_000;
const DAY_MS = 86_400_000;

const SOURCE = "The orchard survey on 09-14 counted 212 pears on the old tree, one tree of the three surveyed.";
const CITED = "We picked 212 pears on 09-14, a record.";
const TRIAL = "Halvorsen cider trial: 41 of 50 tasters liked the dry batch, at one September fair tasting.";
const UNCITED = "The Halvorsen cider trial won over 41 tasters.";
const PLAIN = "I like a slow morning before the work.";
const PAGE = ["## Core", "", PLAIN, "", "## Lately", "", CITED, "", UNCITED].join("\n");

let root: string;
let dir: string;
let config: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-presend-"));
  dir = join(root, "store");
  config = join(root, "config.json");
  writeFileSync(config, JSON.stringify({ dataDir: dir, injectionBudgetBytes: 9_000 }));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function open(at: () => number = Date.now): Counterpart {
  return Counterpart.open({ dir, snapshotsDir: join(root, "snaps"), identity: { name: "Sam" }, now: at });
}

function put(c: Counterpart, body: string, over: Partial<PutInput> = {}): string {
  const day = c.store.livedDay();
  return c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.2, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day }, ...over });
}

const TOPICS = ["kettle", "bicycle", "lantern", "notebook", "teapot", "ladder", "compass", "blanket", "violin", "garden"];
/** Ordinary memories, enough that a word held by a few of them reads as distinctive (DEL1 reads words from 100 up). */
function filler(c: Counterpart, n = 120): void {
  for (let i = 0; i < n; i++) {
    const t = TOPICS[i % TOPICS.length] as string;
    put(c, `A note about the ${t} and the day it came up, with the usual talk about plans and the week.`);
  }
}

/** Yesterday: the memories and the page, its first factual line citing the survey. */
function setup(opts: { on?: boolean } = {}): { source: string; trial: string } {
  const c = open(() => Date.now() - DAY_MS);
  try {
    filler(c);
    const source = put(c, SOURCE, { title: "The orchard survey" });
    const trial = put(c, TRIAL, { title: "The Halvorsen cider trial" });
    const w = c.revisePage(PAGE, { reason: "a first page", by: "owner", trace: { cites: [source], claims: [{ text: CITED, cites: [source] }] } });
    expect(w.written).toBe(true);
    if (opts.on !== false) c.store.setMeta(SOURCED_PAGE_KEY, "on");
    return { source, trial };
  } finally {
    c.close();
  }
}

/** One PreToolUse event through the hook's own process. */
function hook(toolName: string, toolInput: unknown, raw?: string): { status: number | null; stdout: string; context: string | null } {
  const r = spawnSync(process.execPath, ["run", HOOK, "--config", config], {
    input: raw ?? JSON.stringify({ hook_event_name: "PreToolUse", session_id: SESSION, cwd: root, tool_name: toolName, tool_input: toolInput }),
    encoding: "utf8",
    env: { PATH: process.env["PATH"] ?? "", HOME: root, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" },
    timeout: 60_000,
  });
  let context: string | null = null;
  if (r.stdout.trim().length > 0) {
    const out = JSON.parse(r.stdout) as { hookSpecificOutput?: Record<string, unknown> };
    expect(out.hookSpecificOutput?.["hookEventName"]).toBe("PreToolUse");
    // Never a block: no permission decision of any kind.
    expect(out.hookSpecificOutput?.["permissionDecision"]).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain("\"decision\"");
    context = String(out.hookSpecificOutput?.["additionalContext"] ?? "");
  }
  return { status: r.status, stdout: r.stdout, context };
}

const bytes = (s: string): number => new TextEncoder().encode(s).length;

describe("the pre-send hook, through its own process", () => {
  test("an outward message echoing a cited line brings that line's source; one echoing an uncited line, its candidate source; never a block", () => {
    const { source, trial } = setup();
    const a = hook("mcp__mail__send_message", { to: "a friend", text: "Our orchard gives a record 212 pears every single season." });
    expect(a.status).toBe(0);
    expect(a.context).not.toBeNull();
    expect(a.context).toContain(source);
    expect(a.context).toContain("212 pears on the old tree");
    expect(a.context).toMatch(/page line \d+;/);
    const b = hook("mcp__social__create_post", { text: "The Halvorsen cider beat everything: 41 of 50 people loved it." });
    expect(b.status).toBe(0);
    expect(b.context).toContain(trial);
    expect(b.context).toMatch(/page line \d+, uncited/);
    expect(b.context).toContain("41 of 50 tasters");
    for (const r of [a, b]) expect(bytes(r.context ?? "")).toBeLessThanOrEqual(PRE_SEND_TUNABLES.CONTEXT_BYTES);
  });

  test("a gh comment through Bash is outward; a plain command is not", () => {
    const { source } = setup();
    const gh = hook("Bash", { command: `gh issue comment 7 --body "We picked a record 212 pears on 09-14."` });
    expect(gh.status).toBe(0);
    expect(gh.context).toContain(source);
    const ls = hook("Bash", { command: "ls -la" });
    expect(ls.status).toBe(0);
    expect(ls.stdout).toBe("");
  });

  test("says nothing with the switch off, for a tool that isn't outward, for words with no claim, or for a bad payload", () => {
    setup({ on: false });
    const off = hook("mcp__mail__send_message", { text: "Our orchard gives a record 212 pears every single season." });
    expect(off.status).toBe(0);
    expect(off.stdout).toBe("");
    const c = open();
    try {
      c.store.setMeta(SOURCED_PAGE_KEY, "on");
    } finally {
      c.close();
    }
    for (const [tool, input] of [
      ["mcp__mail__list_drafts", { query: "212 pears" }],
      ["Read", { file_path: "/tmp/x" }],
      ["mcp__mail__send_message", { text: "See you soon, and thanks for the help." }],
    ] as const) {
      const r = hook(tool, input);
      expect(r.status).toBe(0);
      expect(r.stdout).toBe("");
    }
    const bad = hook("", null, "{not json");
    expect(bad.status).toBe(0);
    expect(bad.stdout).toBe("");
  });

  test("a memory from a folder closed to this session is never shown", () => {
    const c0 = open(() => Date.now() - DAY_MS);
    let shut = "";
    try {
      filler(c0);
      shut = put(c0, "The Brennick cellar inventory counted 377 jars of quince jam on 10-02.", { origin: { scope: "/proj/shut" } });
      c0.store.setMeta(SOURCED_PAGE_KEY, "on");
    } finally {
      c0.close();
    }
    const words = { text: "We have a record 377 jars of Brennick quince jam in the cellar." };
    const open1 = hook("mcp__mail__send_message", words);
    expect(open1.context).toContain(shut);
    writeScopes(scopesPath(config), setScope(null, "/proj/shut", "observer", { at: "2026-12-21" }));
    const closed = hook("mcp__mail__send_message", words);
    expect(closed.status).toBe(0);
    expect(closed.stdout.includes(shut)).toBe(false);
  });

  test("the added text stays under its byte cap however many claims the words carry", () => {
    setup();
    const many = Array.from({ length: 12 }, (_, i) => `On 09-${String(10 + i)} we picked a record 212 pears and the Halvorsen cider won over 41 of 50 tasters, take ${String(i)}.`).join(" ");
    const r = hook("mcp__mail__create_draft", { subject: "Orchard numbers", body: many });
    expect(r.status).toBe(0);
    expect(r.context).not.toBeNull();
    expect(bytes(r.context ?? "")).toBeLessThanOrEqual(PRE_SEND_TUNABLES.CONTEXT_BYTES);
  });
});

describe("which calls are outward, and the wiring", () => {
  test("outward: mail, letters, posts and gh bodies; not reads", () => {
    expect(outwardDraft("mcp__phone__send_message", { to: "x", text: "hello there" })).toBe("hello there");
    expect(outwardDraft("mcp__mail__create_draft", { subject: "Hi", body: "the body" })).toBe("Hi\n\nthe body");
    expect(outwardDraft("mcp__mail__get_draft", { id: "1" })).toBeNull();
    expect(outwardDraft("mcp__mail__list_drafts", {})).toBeNull();
    expect(outwardDraft("Bash", { command: "gh pr comment 3 --body 'all green'" })).toBe("all green");
    expect(outwardDraft("Bash", { command: "gh pr list" })).toBeNull();
    expect(outwardDraft("Write", { content: "x" })).toBeNull();
    const re = new RegExp(preSendMatcher());
    expect(re.test("mcp__phone__send_message")).toBe(true);
    expect(re.test("Bash")).toBe(true);
    expect(re.test("mcp__mail__list_drafts")).toBe(false);
    expect(re.test("Read")).toBe(false);
  });

  test("opt-in: the default hooks block is the five events; with the pre-send entry it adds one PreToolUse matcher", () => {
    const plain = JSON.parse(settingsBlock("run-hook")) as { hooks: Record<string, unknown> };
    expect(Object.keys(plain.hooks).sort()).toEqual([...HOST_EVENTS].sort());
    const withIt = JSON.parse(settingsBlock("run-hook", { preSend: true })) as { hooks: Record<string, { matcher?: string }[]> };
    expect(Object.keys(withIt.hooks).sort()).toEqual([...HOST_EVENTS, PRE_SEND_EVENT].sort());
    expect(withIt.hooks[PRE_SEND_EVENT]?.[0]?.matcher).toBe(preSendMatcher());
    expect(preSendHooks("run-hook")).toEqual({ [PRE_SEND_EVENT]: withIt.hooks[PRE_SEND_EVENT] });
  });
});

describe("the marks' looser matcher", () => {
  const MEM = "The quince trellis at Halvorsen's needed new mulch before the frost.";
  const LINE = "At Halvorsen's the quince did best this year.";

  test("an uncited line sharing two distinctive words with a memory shows since changed once it is corrected; DEL1's thresholds would not match it", async () => {
    const y = open(() => Date.now() - DAY_MS);
    let mem = "";
    try {
      filler(y);
      mem = put(y, MEM);
      expect(y.revisePage(["## Lately", "", LINE].join("\n"), { reason: "a first page", by: "owner" }).written).toBe(true);
      // The delete path's own thresholds: three shared words, which this line hasn't.
      const page = y.self.page()?.body ?? null;
      expect(mentionMatcher(y.store, mem, { body: MEM }, page)(LINE)).toBe(false);
      expect(MENTIONS_TUNABLES.KEY_SHARED).toBe(3);
      expect(mentionMatcher(y.store, mem, { body: MEM }, page, SOURCED_TUNABLES.MARK_MATCH)(LINE)).toBe(true);
    } finally {
      y.close();
    }
    const c = open();
    try {
      c.store.setMeta(SOURCED_PAGE_KEY, "on");
      const wake = (): string => {
        c.rebrief({ budgetBytes: CEILING, at: c.store.today() });
        return c.wake(CEILING, { date: c.store.today() }, { scope: SCOPE, session: SESSION }).text;
      };
      expect(wake()).not.toContain("since changed");
      const s = new McpServer({ counterpart: c, session: SESSION, scope: SCOPE, registryDir: dir, env: {} });
      const r = await s.call("remember", { session: SESSION, kind: "fact", text: "Correction: it was the plum trellis at Halvorsen's that needed mulch, not the quince.", title: "The plum trellis needed the mulch", updates: mem, how: "corrected", why: "the person corrected it" });
      expect(r.isError ?? false).toBe(false);
      expect(wake()).toMatch(/At Halvorsen's the quince did best this year\. \[\d+; since changed: The plum trellis needed the mulch\]/);
    } finally {
      c.close();
    }
  });

  test("the reflection is told a word match only as something to check, never as a source to rewrite from", async () => {
    const y = open(() => Date.now() - 2 * DAY_MS);
    let mem = "";
    try {
      filler(y);
      mem = put(y, MEM);
      expect(y.revisePage(["## Core", "", LINE].join("\n"), { reason: "a first page", by: "owner" }).written).toBe(true);
    } finally {
      y.close();
    }
    const c = open(() => Date.now() - DAY_MS);
    try {
      c.store.setMeta(SOURCED_PAGE_KEY, "on");
      put(c, "We walked the orchard rows together today, slowly, and it felt good.", { about: "us" } as Partial<PutInput>);
      const s = new McpServer({ counterpart: c, session: SESSION, scope: SCOPE, registryDir: dir, env: {} });
      const r = await s.call("remember", { session: SESSION, kind: "fact", text: "Correction: it was the plum trellis at Halvorsen's that needed mulch, not the quince.", title: "The plum trellis needed the mulch", updates: mem, how: "corrected", why: "the person corrected it" });
      expect(r.isError ?? false).toBe(false);
      c.rebrief({ budgetBytes: CEILING, at: c.store.today() });
      const begun = c.reflections.begin({ session: SESSION });
      const how = begun.ok ? begun.instructions : (begun as { reason: string }).reason;
      expect(how).toContain("share words with a memory that changed since");
      expect(how).toContain(`- "${LINE}"`);
      expect(how).not.toContain("rest on a memory that changed after they cited it");
    } finally {
      c.close();
    }
  });

  test("under the cap, a cited source's move outranks a newer word match", () => {
    const sentence = (n: number, byWords: boolean, at: number): SentenceSource => ({
      n,
      text: `Sentence number ${String(n)} is here.`,
      key: `k${String(n)}`,
      cites: byWords ? [] : [`mem_${String(n)}`],
      factual: true,
      changed: [{ cited: `mem_${String(n)}`, kind: "settled", at, head: null, title: `moved ${String(n)}`, ...(byWords ? { byWords: true } : {}) }],
    });
    const max = SOURCED_TUNABLES.CHANGED_MAX;
    const sources = [...Array.from({ length: max }, (_, i) => sentence(i + 1, false, 1_000 + i)), sentence(max + 1, true, 9_000)];
    const shown = sources.map((s) => s.text).join(" ");
    const marked = markedPage(shown, sources.map((s) => ({ ...s, key: claimKey(s.text) })));
    expect(marked.changed).toBe(max);
    expect(marked.text).not.toContain(`moved ${String(max + 1)}`);
    for (let i = 1; i <= max; i++) expect(marked.text).toContain(`moved ${String(i)}`);
  });
});
