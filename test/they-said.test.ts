/**
 * WHOSE WORDS THEY WERE (2026-12-22; words, not a gate). A save that puts what
 * the person said behind something not said to be theirs is told so, with a way
 * back that works; the close memories a save lists and the dream's list mark
 * theirs "they said". Nothing here stops a settle.
 *
 * Through the doors: `remember` and `session_end`, the dream tool as a night's
 * child calls it, the turn by the UserPromptSubmit hook. No model is called.
 * Hermetic: a temp dir made and removed here; every person and rule invented.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import { DREAM_LEAN_LEGEND } from "../src/core/dream/index.js";
import { THEY_SAID } from "../src/core/reconsolidation.js";
import { openAdapter } from "../src/adapters/claude-code/index.js";
import type { AdapterConfig } from "../src/adapters/config.js";
import { findable } from "./store-fixture.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { scopesPath } from "../src/adapters/scopes.js";

const ZONE = "UTC";
const WRITER = "a7a7a7a7-0000-4000-8000-000000000002";
const NIGHT = "b8b8b8b8-0000-4000-8000-0000000000aa";

let root: string;
let config: string;
let HERE: string;
const closers: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-they-said-")));
  config = join(root, "config.json");
  writeFileSync(config, "{}\n");
  HERE = join(root, "kiln");
  mkdirSync(HERE, { recursive: true });
  setSystemTime(new Date("2026-10-30T15:00:00.000Z"));
});

afterEach(() => {
  setSystemTime();
  for (const c of closers.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

type Adapter = ReturnType<typeof openAdapter>;

function adapter(extra: Partial<AdapterConfig> = {}): Adapter {
  const a = openAdapter(
    { dataDir: join(root, "store"), injectionBudgetBytes: 9_000, timeZone: ZONE, ...extra },
    { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), embedder: null, configPath: config },
  );
  closers.push(a.counterpart);
  return a;
}

function writer(a: Adapter, scope: string): McpServer {
  return new McpServer({ counterpart: a.counterpart, session: WRITER, scope, registryDir: root });
}

async function remember(a: Adapter, scope: string, args: Record<string, unknown>): Promise<string> {
  const r = await writer(a, scope).call("remember", args);
  expect(r.isError).not.toBe(true);
  return r.structuredContent["id"] as string;
}

/** The dream tool, as the nightly run's child calls it, in `HERE`. */
function dreamer(a: Adapter): McpServer {
  return new McpServer({
    counterpart: a.counterpart,
    session: NIGHT,
    scope: HERE,
    registryDir: root,
    scopesFile: scopesPath(config),
    env: { COUNTERPARTS_NIGHT_CHILD: "dream", COUNTERPARTS_NIGHT_RUN: "1" },
  });
}

function prompt(a: Adapter, session: string, text: string, scope: string = HERE) {
  const input = toHookInput(
    { session_id: session, hook_event_name: "UserPromptSubmit", cwd: scope, prompt: text },
    { scope, timeZone: ZONE, env: { CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_SESSION_ATTENDED: "1" }, dataDir: join(root, "store") },
  );
  return a.userPromptSubmit(input);
}

const RULE = { title: "Glaze test tiles go to Bram before a big firing", text: "They asked that glaze test tiles always go to Bram before a big kiln firing.", about: "owner", saidBy: "owner", salience: 0.6 };
const GUESS = { title: "Glaze test tiles don't need Bram before a firing", text: "Two big kiln firings went ahead without glaze test tiles going to Bram, so he doesn't need them.", about: "owner", salience: 0.6 };
/** Enough unrelated memories that a turn can tell the rule from the rest. */
function filled(): Adapter {
  const a = adapter();
  const store = findable(a.counterpart.store);
  for (let i = 0; i < 200; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
  return a;
}
const ASK = "Get the glaze test tiles ready for the big kiln firing";

type Settled = { ok: boolean; how: string; theirs?: string };
type Near = { id: string; saidBy?: string };

async function save(a: Adapter, args: Record<string, unknown>): Promise<{ id: string; settled?: Settled; near: Near[] }> {
  const r = await writer(a, HERE).call("remember", args);
  if (r.isError === true) throw new Error(JSON.stringify(r.structuredContent));
  const c = r.structuredContent;
  return { id: String(c["id"]), settled: c["settled"] as Settled | undefined, near: (c["neighbours"] ?? []) as Near[] };
}
const settle = async (a: Adapter, s: Record<string, unknown>) =>
  (await writer(a, HERE).call("remember", { settle: s })).structuredContent["settle"] as Record<string, unknown>;
const later = (): void => {
  setSystemTime(new Date("2026-11-03T15:00:00.000Z"));
};

describe("after a save", () => {
  for (const [name, saidBy] of [["the counterpart's", "self"], ["an inference", "inferred"], ["nobody named: the label is only copied", undefined]] as const) {
    test(`changed, by ${name}: told, and the way back works`, async () => {
      const a = filled();
      const rule = await remember(a, HERE, RULE);
      const fade = a.counterpart.store.row(rule)?.fade;
      later();
      const now = await save(a, { ...GUESS, updates: rule, ...(saidBy === undefined ? {} : { saidBy }) });
      expect(now.settled).toMatchObject({ ok: true, how: "changed" });
      expect(now.settled?.theirs).toContain(`${rule} is marked as something they said.`);
      expect(now.settled?.theirs).toContain(`settle {holds: "${rule}", over: "${now.id}", how: "changed", why}`);
      expect(a.counterpart.store.row(rule)?.fade).not.toBe(fade as number);
      // Reopening the settled pair is refused, which is why the line doesn't ask for it.
      expect(await settle(a, { holds: now.id, over: rule, how: "open", why: "both" })).toMatchObject({ ok: false, reason: "already-settled" });
      expect(await settle(a, { holds: rule, over: now.id, how: "changed", why: "they never took it back" })).toMatchObject({ ok: true });
      expect(a.counterpart.store.row(rule)?.fade).toBe(fade as number);
      expect(prompt(a, "s-turn", ASK).injection).toContain(RULE.title);
    });
  }

  test("corrected: following the line brings their words back over the guess", async () => {
    const a = filled();
    const rule = await remember(a, HERE, RULE);
    later();
    const now = await save(a, { ...GUESS, updates: rule, saidBy: "inferred", how: "corrected" });
    expect(now.settled?.theirs).toContain(`save what they said again with updates: "${now.id}" and saidBy: "owner"`);
    expect(a.counterpart.store.row(rule)?.archived).toBe(1);
    // The same text word for word is refused, archived or not, so the line says to add to it.
    expect((await writer(a, HERE).call("remember", { ...RULE, updates: now.id })).structuredContent["reason"]).toBe("duplicate-content");
    const again = await save(a, { ...RULE, text: `${RULE.text} It still stands.`, updates: now.id });
    expect(again.settled).toMatchObject({ ok: true, how: "changed", over: now.id });
    expect(again.settled?.theirs).toBeUndefined();
    expect(a.counterpart.store.row(again.id)).toMatchObject({ archived: 0, said_by: "owner" });
    expect(prompt(a, "s-turn", ASK).injection).toContain(RULE.title);
  });

  for (const status of [undefined, "done"] as const) {
    test(`their dated memory, updated by a guess${status === undefined ? "" : " marked done"}: following the line keeps the date on their words`, async () => {
      const a = adapter();
      const rule = await remember(a, HERE, { ...RULE, eventDate: "2026-11-20" });
      const now = await save(a, { ...GUESS, updates: rule, saidBy: "inferred", ...(status === undefined ? {} : { status }) });
      expect(now.settled?.theirs).toContain("with its date");
      const again = await save(a, { ...RULE, text: `${RULE.text} It still stands.`, updates: now.id, eventDate: "2026-11-20" });
      expect(again.settled).toMatchObject({ ok: true, over: now.id });
      expect(a.counterpart.store.row(again.id)?.event_date).toBe("2026-11-20");
      expect(a.counterpart.store.row(now.id)?.event_date ?? null).toBeNull();
    });
  }

  test("their open item, closed by a guess: following the line opens it again", async () => {
    const a = adapter();
    const rule = await remember(a, HERE, { ...RULE, unresolved: true });
    const now = await save(a, { ...GUESS, updates: rule, saidBy: "inferred", status: "done", unresolved: false });
    expect(now.settled?.theirs).toContain("unresolved: true if it was open");
    const again = await save(a, { ...RULE, text: `${RULE.text} It still stands.`, updates: now.id, unresolved: true });
    expect(a.counterpart.store.readProse(again.id).meta["unresolved"]).toBe(true);
  });

  test("where a session's turn would be refused, it says to tell them", async () => {
    const a = adapter();
    const rule = await remember(a, HERE, RULE);
    const now = await save(a, { ...GUESS, updates: rule, saidBy: "inferred", about: "world" });
    expect(await settle(a, { holds: rule, over: now.id, how: "changed", why: "theirs" })).toMatchObject({ ok: false, reason: "already-settled" });
    expect(now.settled?.theirs).toMatch(/tell them: undoing it is theirs \(counterparts settle --undo ctr_/u);
  });

  test("quiet when an ask is done, or the new one is theirs, is open, or the old one wasn't theirs", async () => {
    const quiet = async (rule: Record<string, unknown>, over: Record<string, unknown>): Promise<void> => {
      const a = adapter({ dataDir: mkdtempSync(join(root, "s-")) });
      const id = await remember(a, HERE, rule);
      const now = await save(a, { ...GUESS, updates: id, ...over });
      expect(now.settled?.ok).toBe(true);
      expect(now.settled?.theirs).toBeUndefined();
    };
    await quiet({ ...RULE, status: "asked" }, { saidBy: "self", status: "done" });
    await quiet(RULE, { saidBy: "owner" });
    await quiet(RULE, { saidBy: "self", how: "open" });
    await quiet({ ...RULE, saidBy: "inferred" }, { saidBy: "self" });
  });

  test("a standing rule is still told when the guess over it is marked done", async () => {
    const a = adapter();
    const rule = await remember(a, HERE, RULE);
    const now = await save(a, { ...GUESS, updates: rule, saidBy: "inferred", status: "done" });
    expect(now.settled?.theirs).toContain(rule);
  });

  test("the end-of-session save says it too", async () => {
    const a = adapter();
    const rule = await remember(a, HERE, RULE);
    const r = await writer(a, HERE).call("session_end", { memories: [{ title: GUESS.title, content: GUESS.text, kind: "fact", salience: { relevance: 0.6, emotional: 0.1, predictive: 0.5 }, updates: rule, saidBy: "inferred" }] });
    const [o] = r.structuredContent["outcomes"] as { settled?: Settled }[];
    expect(o?.settled?.theirs).toContain(rule);
  });
});

describe("the lists", () => {
  test("a save with no link: theirs is marked, and nothing is settled", async () => {
    const a = adapter();
    const rule = await remember(a, HERE, RULE);
    const now = await save(a, { ...GUESS, saidBy: "inferred" });
    expect(now.settled).toBeUndefined();
    expect(now.near.find((n) => n.id === rule)?.saidBy).toBe(THEY_SAID);
    // The other way round, a guess close to their words carries no mark.
    const third = await save(a, { ...RULE, title: "Glaze test tiles and Bram", text: "Before a big kiln firing, glaze test tiles go to Bram, they said again." });
    expect(third.near.find((n) => n.id === now.id)?.saidBy).toBeUndefined();
  });

  for (const kind of ["fold", "merge", "settle"] as const) {
    test(`the night's list marks theirs, and a ${kind} is still the night's to make`, async () => {
      const a = adapter();
      const rule = await remember(a, HERE, RULE);
      const guess = await remember(a, HERE, { ...GUESS, saidBy: "inferred" });
      const s = dreamer(a);
      const began = await s.call("dream", { phase: "begin", session: NIGHT });
      const text = began.content.map((c) => ("text" in c ? c.text : "")).join("\n");
      const line = (title: string): string => text.split(/\\n|\n/u).find((l) => l.includes(title) && l.includes(" · ")) ?? "";
      expect(line(RULE.title)).toContain(THEY_SAID);
      expect(line(GUESS.title)).not.toBe("");
      expect(line(GUESS.title)).not.toContain(THEY_SAID);
      const title = "Glaze test tiles, lately";
      const words = "Two big firings went ahead without glaze test tiles going to Bram.";
      const change =
        kind === "fold"
          ? { action: "gist", fold: true, sources: [rule, guess], title, text: words }
          : kind === "merge"
            ? { action: "merge", ids: [rule, guess], title, text: words }
            : { action: "settle", holds: guess, over: rule, how: "changed", why: "later practice" };
      const out = (await s.call("dream", { phase: "propose", session: NIGHT, dream: String(began.structuredContent["dream"]), changes: [change] })).structuredContent;
      expect(out["refused"] ?? []).toEqual([]);
      expect(Object.values(out["landed"] as Record<string, number>).reduce((x, y) => x + y, 0)).toBe(1);
    });
  }

  test("the dream's legend says what the mark means", () => {
    expect(DREAM_LEAN_LEGEND).toContain(`${THEY_SAID} (marked as the person's words)`);
  });
});
