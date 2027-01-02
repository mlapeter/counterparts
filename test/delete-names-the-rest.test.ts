/**
 * A DELETE SAYS WHAT STILL SAYS IT (2026-12-23). A night's merge keeps its originals, and a merge or a summary outlives
 * the memories it was written from. Deleting one leaves the others: the answer names them, with title and id, in chat
 * and at the console, and never takes them along. One told in confidence, or in a folder switched off, has its
 * id and no title.
 *
 * Through the real doors: `remember`, a dream's own changes, `remove`, `delete_memory`, the console.
 * Hermetic: one temp directory per test, removed after. Every word is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/adapters/cli/index.js";
import type { Io } from "../src/adapters/cli/index.js";
import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { stillSaidAsk } from "../src/adapters/mcp/server-words.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { stillSaid } from "../src/core/other-words.js";
import { heldList, holdForRemoval, releaseHold } from "../src/core/removal-hold.js";
import { JOIN_RECORD_PREFIX, SAME_SAID } from "../src/core/store/joined-copies.js";
import { SAME_SAID_SOURCES } from "../src/core/recall/standing.js";
import { REMOVAL_HOLD_MS, Store } from "../src/core/store/index.js";

const HERE = "/work/kiln";
const AWAY = "/work/orchard";
/** What the answer says of one it gives by id only, whatever the reason. */
const SHUT_ONE =
  "That yes doesn't cover the one not named here: say that it is in a folder that's off, or can't be named here for another reason. " +
  "Don't open or describe it, and delete it by its id only if the person, told that, asks for it.";
const LINES = [
  "Ottoline fires the kiln on Fridays.",
  "The kiln is Ottoline's job, at the end of the week.",
  "Every Friday evening Ottoline loads and lights the kiln.",
  "Friday is kiln day, and Ottoline does it.",
  "Ottoline lights the kiln weekly, before supper on Friday.",
];
const MERGED = "Ottoline runs the kiln every Friday evening.";
const STAYS = "What it said may also be in other memories, and isn't gone from here or from the backups until those are deleted too: ";
const STAYS_ONE = "What it said may also be in another memory, and isn't gone from here or from the backups until that one is deleted too: ";
const BACKUPS = /gone from our backups|until they rotate out/;

let root: string;
let dir: string;
let n = 0;
let s: McpServer;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-names-rest-")));
  dir = join(root, "store");
  s = server();
});
afterEach(() => {
  s.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});

function server(o: { scope?: string; host?: string; scopesFile?: string } = {}): McpServer {
  n += 1;
  return openServer({
    dir,
    env: {},
    scope: o.scope ?? HERE,
    session: `${String(n).padStart(8, "0")}-5555-4555-8555-555555555555`,
    ...(o.host === undefined ? {} : { host: o.host }),
    ...(o.scopesFile === undefined ? {} : { scopesFile: o.scopesFile }),
    lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) },
    manifestVersion: () => null,
  });
}
function reopen(o: Parameters<typeof server>[0] = {}): void {
  s.counterpart.close();
  s = server(o);
}
const sc = (r: { structuredContent?: Record<string, unknown> }): Record<string, unknown> => r.structuredContent ?? {};
async function save(words: string): Promise<string> {
  const r = sc(await s.call("remember", { text: words }));
  expect(r["stored"]).toBe(true);
  return String(r["id"]);
}
/** One night's change, by a dream of its own. */
function night(change: Record<string, unknown>): string {
  const d = s.counterpart.dreams;
  const session = `night-${String(n)}`;
  const b = d.begin({ session });
  if (!b.ok) throw new Error(`begin: ${b.reason}`);
  const id = b.bundle.dream;
  const out = d.propose({ dream: id, session, changes: [change] } as unknown as Parameters<typeof d.propose>[0]);
  if (!out.ok || out.results[0]?.ok !== true) throw new Error(JSON.stringify(out));
  d.journal({ dream: id, session, text: "A short dream of a warm kiln." });
  return String(out.results[0].id);
}
async function remove(id: string, more: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  await s.call("recall", { ids: [id] });
  const r = sc(await s.call("remember", { remove: { id, ...more } }))["remove"] as Record<string, unknown>;
  expect(r["ok"]).toBe(true);
  return r;
}
async function cli(args: string[], answer?: string): Promise<string> {
  const out: string[] = [];
  const io: Io = { out: (l) => out.push(l), err: (l) => out.push(l), ...(answer === undefined ? {} : { prompt: async () => answer }) };
  expect(await run([...args, "--dir", dir], { io })).toBe(0);
  return out.join("\n");
}

describe("in chat", () => {
  test("a merged memory: its originals are named, kept, and can be deleted on a yes", async () => {
    const ids = [await save(LINES[0]!), await save(LINES[1]!), await save(LINES[2]!)];
    const merged = night({ action: "merge", ids, text: MERGED });
    const r = await remove(merged);
    const note = String(r["note"]);
    expect(note).toBe(
      `Deleted: "${MERGED}". It's hidden now and erased at the first session after 24 hours; say "undo that" before then to bring it back. ` +
        `${STAYS}"${LINES[0]!}" (${ids[0]!}); "${LINES[1]!}" (${ids[1]!}); "${LINES[2]!}" (${ids[2]!}). About the deleted one: ` +
        "I only looked for places that cite it or quote its title; text that mentions it in other words isn't found yet. " +
        "Lines shown earlier in this conversation that named it are from before the delete. " +
        "Ask the person whether the other memories should go too. On a yes, delete each by its id.",
    );
    expect(note).not.toMatch(BACKUPS);
    const store = s.counterpart.store;
    expect(ids.map((i) => store.isHeld(i))).toEqual([false, false, false]);
    // On a yes: the ordinary delete, a hold and an undo of its own.
    const two = sc(await s.call("remember", { remove: { id: ids[0]! } }))["remove"] as Record<string, unknown>;
    expect(two["reason"]).toBe("held");
    expect(String(two["note"])).toMatch(BACKUPS);
    // Asked again about the first: one fewer is still here.
    expect(((await remove(merged))["stillHere"] as { named: { id: string }[] }).named.map((x) => x.id)).toEqual(ids.slice(1));
    sweepHeldRemovals(store, { now: Date.now() + REMOVAL_HOLD_MS + 60_000 });
    expect([merged, ...ids].map((i) => store.row(i)?.body !== "")).toEqual([false, false, true, true]);
  });

  test("the other way round: an original names the merged memory that still says it", async () => {
    const ids = [await save(LINES[0]!), await save(LINES[1]!)];
    const merged = night({ action: "merge", ids, text: MERGED });
    const note = String((await remove(ids[0]!))["note"]);
    expect(note).toContain(`${STAYS_ONE}"${MERGED}" (${merged}, deleting it also removes what came from other memories).`);
    expect(note).not.toMatch(BACKUPS);
    expect(s.counterpart.store.isHeld(merged)).toBe(false);
  });

  test("a gist, both ways, by delete_memory", async () => {
    const ids = [await save(LINES[0]!), await save(LINES[1]!)];
    const gist = night({ action: "gist", sources: ids, text: "Fridays belong to the kiln." });
    reopen({ host: CLAUDE_AI_HOST });
    await s.call("recall", { ids: [gist, ids[0]!] });
    let r = sc(await s.call("delete_memory", { id: gist }));
    expect(String(r["note"])).toContain(STAYS);
    expect((r["stillHere"] as { named: { id: string }[] }).named.map((x) => x.id)).toEqual(ids);
    await s.call("delete_memory", { id: gist, undo: true });
    r = sc(await s.call("delete_memory", { id: ids[0]! }));
    expect(String(r["note"])).toContain(`Fridays belong to the kiln." (${gist}, deleting it also removes what came from other memories)`);
  });

  test("many: a few named, the rest counted", async () => {
    const ids: string[] = [];
    for (const l of LINES) ids.push(await save(l));
    const merged = night({ action: "merge", ids, text: MERGED });
    const r = await remove(merged);
    expect(String(r["note"])).toContain(`"${LINES[2]!}" (${ids[2]!}); 2 more (${ids[3]!}, ${ids[4]!}).`);
    expect(r["stillHere"]).toMatchObject({ more: ids.slice(3), unnamed: [] });
    // Nobody can agree to an id alone.
    expect(String(r["note"])).toEndWith("Ask the person whether the other memories should go too. Look up those given only by id and say what they are first: a yes covers only what the person was told. On a yes, delete each by its id.");
  });

  test("told in confidence: its id, and no title or reason", async () => {
    const plain = await save(LINES[0]!);
    const held = await save("Ottoline is selling the kiln in May. Please don't mention it to Bram.");
    const merged = night({ action: "merge", ids: [plain, held], text: MERGED });
    const said = JSON.stringify(await remove(merged));
    expect(said).toContain(`; 1 not named here (${held}).`);
    expect(said).toContain(plain);
    expect(said).toContain(`Ask the person whether the other memory should go too. On a yes, delete it by its id. ${SHUT_ONE}`);
    expect(said).not.toMatch(/confidence|switched off/);
    expect(said).not.toContain("selling");
  });

  test("a later request that covers one: its id, no title", async () => {
    const plain = await save(LINES[0]!);
    const covered = await save("Ottoline is selling the kiln and the workshop in May.");
    await save("Please don't mention the workshop to anyone, that Ottoline is selling.");
    const merged = night({ action: "merge", ids: [plain, covered], text: MERGED });
    const said = JSON.stringify(await remove(merged));
    expect(said).toContain(`; 1 not named here (${covered})`);
    expect(said).not.toContain("workshop");
  });

  test("a folder switched off: its id, no title", async () => {
    reopen({ scope: AWAY });
    const away = await save(LINES[1]!);
    reopen();
    const here = await save(LINES[0]!);
    const merged = night({ action: "merge", ids: [here, away], text: MERGED });
    const on = stillSaid(s.counterpart.store, merged, [], { on: (f) => f !== AWAY, here: HERE });
    expect(on.named.map((x) => x.id)).toEqual([here]);
    expect(on.unnamed).toEqual([away]);
    expect(on.said).toContain(`"${LINES[0]!}" (${here}); 1 not named here (${away}).`);
    // The same words as for one told in confidence: they give no reason away, and the yes isn't for it.
    expect(stillSaidAsk(on)).toEndWith(SHUT_ONE);
    // Nothing nameable: said, and still no title.
    const none = stillSaid(s.counterpart.store, merged, [], { on: () => false });
    expect(none.said).toBe(`${STAYS}2 not named here (${here}, ${away}).`);
  });

  test("one not named: deleted by the id the answer gave, in that conversation only, and never named", async () => {
    const plain = await save(LINES[0]!);
    const held = await save("Ottoline is selling the kiln in May. Please don't mention it to Bram.");
    // A new conversation: it was shown neither.
    reopen();
    const ask = async (a: Record<string, unknown>): Promise<Record<string, unknown>> => sc(await s.call("remember", { remove: a }))["remove"] as Record<string, unknown>;
    expect((await ask({ id: held }))["reason"]).toBe("not-shown");
    const merged = night({ action: "merge", ids: [plain, held], text: MERGED });
    const first = String((await remove(merged))["note"]);
    expect(first).toEndWith(SHUT_ONE);
    // What the answer gave opens nothing else.
    expect((sc(await s.call("remember", { remark: { id: held, about: "work", why: "a try" } }))["remark"] as Record<string, unknown>)["reason"]).toBe("not-shown-or-gone");
    const quiet = await ask({ id: held });
    expect(quiet).toMatchObject({ ok: true, reason: "held", id: held });
    expect(String(quiet["note"])).toStartWith("Deleted. It's hidden now and erased at the first session after 24 hours;");
    const back = await ask({ id: held, undo: true });
    expect(back).toMatchObject({ ok: true, reason: "released" });
    expect(String(back["note"])).toStartWith("Back: it is a memory again");
    for (const said of [quiet, back]) expect(JSON.stringify(said)).not.toMatch(/selling|Bram|"title"|"written"/);
    // The merge's question isn't put twice.
    const again = String((await remove(merged, { now: true }))["note"]);
    expect(again).toContain(STAYS);
    expect(again).not.toContain("Ask the person");
    // Another conversation wasn't given it.
    reopen();
    expect((await ask({ id: held }))["reason"]).toBe("not-shown");
  });

  // The word list was loosened on 2026-12-31 for a few false alarms; each of these is a secret of nearly the same words.
  for (const told of [
    "Ottoline has got a surprise party planned for Bram at the boathouse.",
    "We had a surprise trip booked for Bram.",
    "I'm getting a surprise gift for Bram.",
    "It's a surprise: Bram thinks it's the dentist.",
    "Planning the surprise this week for Bram.",
    "Ottoline has bought Bram a dinghy. He won't know till we tell him on Saturday.",
    "Bram can't know until I've told her mum.",
    "I'd rather Bram not know until I tell him myself.",
    "Ottoline has a secret key to Bram's flat.",
    "Her client secret is that the firm is going under.",
    "It was a secret token of love.",
    "She keeps a secret gist of Bram's mistakes.",
    "Ottoline is selling the kiln. Don't tell Bram or share it online.",
    "Ottoline is expecting a baby. It's not public yet.",
    "Ottoline is selling the kiln. That's private, even from Bram.",
  ]) {
    test(`still not named after a delete: ${told}`, async () => {
      const secret = await save(told);
      const plain = await save(LINES[0]!);
      const merged = night({ action: "merge", ids: [plain, secret], text: MERGED });
      expect(((await remove(merged))["stillHere"] as { unnamed: string[] }).unnamed).toEqual([secret]);
    });
  }

  for (const why of ["told in confidence", "a folder switched off"] as const) {
    test(`one not named (${why}): another chat's list and undo don't name it either, and the owner's console does`, async () => {
      const scopesFile = join(root, "scopes.json");
      let secret: string;
      if (why === "told in confidence") secret = await save("Ottoline is selling the kiln in May. Please don't mention it to Bram.");
      else {
        reopen({ scope: AWAY });
        secret = await save("Ottoline is selling the kiln in May.");
        writeScopes(scopesFile, setScope(setScope(null, HERE, "on", { at: "2026-12-23" }), AWAY, "off", { at: "2026-12-23" }));
      }
      const chat = (): void => reopen(why === "told in confidence" ? {} : { scopesFile });
      const ask = async (a: Record<string, unknown>): Promise<Record<string, unknown>> => sc(await s.call("remember", { remove: a }))["remove"] as Record<string, unknown>;
      const secretWords = /selling|in May|Bram|"title"/;
      chat();
      const plain = await save(LINES[0]!);
      const merged = night({ action: "merge", ids: [plain, secret], text: MERGED });
      chat();
      expect(((await remove(merged))["stillHere"] as { unnamed: string[] }).unnamed).toEqual([secret]);
      expect(await ask({ id: secret })).toMatchObject({ ok: true, reason: "held" });

      // Another chat: the list has its id and dates, and the named one's title.
      chat();
      const listed = await s.call("recall", { handle: "deleted" });
      const list = sc(listed);
      const items = list["items"] as Record<string, unknown>[];
      expect(list["total"]).toBe(2);
      expect(items.find((i) => i["id"] === merged)?.["title"]).toBe(MERGED);
      expect(Object.keys(items.find((i) => i["id"] === secret) ?? {}).sort()).toEqual(["deleted", "erasedAfter", "id"]);
      expect(JSON.stringify(listed)).not.toMatch(/selling|in May|Bram/);
      expect(String(list["note"])).toContain("don't open or describe it");
      // By its id it says nothing.
      expect(JSON.stringify(await s.call("recall", { ids: [secret] }))).not.toMatch(/selling|in May|Bram/);
      // Asked again there, then undone: neither names it.
      const again = await ask({ id: secret });
      expect(again).toMatchObject({ ok: true, reason: "already-held" });
      const back = await ask({ id: secret, undo: true });
      expect(back).toMatchObject({ ok: true, reason: "released" });
      expect(String(back["note"])).toStartWith("Back: it is a memory again");
      for (const said of [again, back]) expect(JSON.stringify(said)).not.toMatch(secretWords);

      // Listed, and even brought back, is not shown: nothing else can be done with it here.
      expect((sc(await s.call("remember", { remark: { id: secret, about: "work", why: "a try" } }))["remark"] as Record<string, unknown>)["reason"]).toBe("not-shown-or-gone");

      // Held again, the console still finishes it: it is the owner's own.
      expect(await ask({ id: secret })).toMatchObject({ ok: true, reason: "held" });
      s.counterpart.close();
      expect(await cli(["remove", secret])).toContain("held — deleted in chat and hidden since");
      expect(await cli(["remove", secret, "--confirm"], secret)).not.toContain("refused");
      s = server();
      expect(s.counterpart.store.row(secret)?.body).toBe("");
    });
  }

  test("a refused yes for an id nobody was shown doesn't say to open it, and says how to go on", async () => {
    const plain = await save(LINES[0]!);
    const secret = await save("Ottoline is selling the kiln in May. Please don't mention it to Bram.");
    const merged = night({ action: "merge", ids: [plain, secret], text: MERGED });
    reopen();
    await remove(merged);
    reopen();
    const ask = async (a: Record<string, unknown>): Promise<Record<string, unknown>> => sc(await s.call("remember", { remove: a }))["remove"] as Record<string, unknown>;
    const no = await ask({ id: secret });
    expect(no["reason"]).toBe("not-shown");
    expect(String(no["detail"])).toContain("don't open or describe it");
    expect(String(no["detail"])).not.toMatch(/Recall it|tell the person which/);
    // The way it gives works, and nothing was named on it.
    await s.call("recall", { handle: "deleted" });
    expect(await ask({ id: merged })).toMatchObject({ ok: true, reason: "already-held" });
    const yes = await ask({ id: secret });
    expect(yes).toMatchObject({ ok: true, reason: "held" });
    expect(JSON.stringify(yes)).not.toMatch(/selling|Bram|"title"/);
  });

  test("a joined copy of one not named: one hold, one undo, and no title if it is ever listed alone", async () => {
    const store = s.counterpart.store;
    const body = "Ottoline is selling the kiln in May.";
    const [main, copy] = [store.put({ type: "memory", kind: "fact", body }), store.put({ type: "memory", kind: "fact", body })];
    store.archive(copy, "merged");
    store.setMeta(`${JOIN_RECORD_PREFIX}${copy}`, JSON.stringify({ originalId: main, day: 1, reason: "identical-content-hash" }));
    expect(holdForRemoval(store, main, { unnamed: true })).toMatchObject({ ok: true, copies: [copy] });
    expect(heldList(store).map((h) => [h.id, h.title])).toEqual([[main, null]]);
    expect(releaseHold(store, main)).toMatchObject({ ok: true, copies: [copy] });
    expect(heldList(store)).toEqual([]);
    // The memory alone brought back, as a version that doesn't know copies would: the copy is listed, still with no title.
    holdForRemoval(store, main, { unnamed: true });
    store.appendRemovalRecord({ memoryId: main, stage: "released", actor: "self", reason: "asked in chat" });
    expect(heldList(store).map((h) => [h.id, h.title])).toEqual([[copy, null]]);
  });

  test("deleting one that isn't named names nothing beside it", async () => {
    const ids = [await save(LINES[0]!), await save(LINES[1]!)];
    const merged = night({ action: "merge", ids, text: MERGED });
    const still = stillSaid(s.counterpart.store, merged, [], { quiet: true });
    expect(still).toMatchObject({ named: [], more: [], unnamed: ids });
    expect(still.said).not.toContain("Ottoline");
    expect(stillSaidAsk(still)).toBe("Tell the person that the other memories are in a folder that's off, or can't be named here for another reason. Don't open or describe them, and delete one by its id only if the person, told that, asks for it.");
  });

  test("more than ten by id: ten, and how many others", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 15; i++) ids.push(await save(`Ottoline packs crate number ${String(i)} for the kiln.`));
    const merged = night({ action: "merge", ids, text: MERGED });
    const still = stillSaid(s.counterpart.store, merged, []);
    expect(still.said).toContain(`; 12 more (${still.more.slice(0, 10).join(", ")} and 2 others).`);
  });

  for (const how of [undefined, "changed", "corrected"] as const) {
    test(`the memory it updated (${how ?? "no word on how"}) is named, and stays as it was after the erase`, async () => {
      const x = await save(LINES[0]!);
      const r = sc(await s.call("remember", { text: "Ottoline fires the kiln on Mondays.", updates: x, ...(how === undefined ? {} : { how }) }));
      const y = String(r["id"]);
      const store = s.counterpart.store;
      const before = [store.row(x)?.archived, store.row(x)?.archived_reason, store.row(x)?.fade];
      const note = String((await remove(y))["note"]);
      expect(note).toContain(`${STAYS_ONE}"${LINES[0]!}" (${x}, ${how === "corrected" ? "corrected, and no longer shown" : "an earlier version"}).`);
      expect(note).not.toMatch(BACKUPS);
      sweepHeldRemovals(store, { now: Date.now() + REMOVAL_HOLD_MS + 60_000 });
      expect(store.row(y)?.body).toBe("");
      expect([store.row(x)?.archived, store.row(x)?.archived_reason, store.row(x)?.fade]).toEqual(before);
      // And its words can go too, by the id the answer gave.
      expect((sc(await s.call("remember", { remove: { id: x } }))["remove"] as Record<string, unknown>)["ok"]).toBe(true);
    });
  }

  test("a merge's own pairs are not corrections, by the same list recall reads", () => {
    expect([...SAME_SAID].sort()).toEqual([...SAME_SAID_SOURCES].sort());
  });

  test("a plain memory's answer is as it was", async () => {
    const id = await save(LINES[0]!);
    const r = await remove(id);
    expect(String(r["note"])).toMatch(BACKUPS);
    expect(r["stillHere"]).toBeUndefined();
  });
});

describe("at the console", () => {
  test("the plan and the report say the same, and the originals stay", async () => {
    const ids = [await save(LINES[0]!), await save(LINES[1]!)];
    const merged = night({ action: "merge", ids, text: MERGED });
    s.counterpart.close();
    const line = `${STAYS}"${LINES[0]!}" (${ids[0]!}); "${LINES[1]!}" (${ids[1]!}). Each can be removed by its own id.`;
    expect(await cli(["remove", merged])).toContain(`STILL HERE after it — ${line}`);
    expect(await cli(["remove", merged, "--confirm"], merged)).toContain(`still here: ${line}`);
    const at = Store.open({ dir, observer: true });
    expect(ids.map((i) => at.row(i)?.body)).toEqual([LINES[0]!, LINES[1]!]);
    at.close();
    s = server();
  });
});

// A BELIEF TAKEN UP FROM A DREAM (2027-01-02): written in the memory's words, and nothing links the two.
test("a belief that says it is named, and a yes deletes it by its id; one that doesn't say it isn't", async () => {
  const call = async (name: "remember" | "dream" | "reflect", args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const r = await s.call(name, args);
    expect([name, args["phase"], r.isError === true ? r.structuredContent : false]).toEqual([name, args["phase"], false]);
    return r.structuredContent;
  };
  const other = s.counterpart.store.put({ type: "memory", kind: "fact", body: "The ferry leaves at seven.", salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } });
  const dream = String((await call("dream", { phase: "begin" }))["dream"]);
  const change = (text: string): Record<string, unknown> => ({ action: "belief-candidate", subject: "us", text, sources: [other] });
  await call("dream", { phase: "propose", dream, changes: [change("We both know that Ottoline fires the kiln on Fridays."), change("We like to leave with the early boat together.")] });
  await call("dream", { phase: "journal", dream, title: "A yard", text: "Lamps over a yard." });
  const reflection = String((await call("reflect", { phase: "begin", dream }))["reflection"]);
  await call("reflect", { phase: "finish", reflection, entry: "I like the mornings.", beliefs: { adopt: [{ candidate: `${dream}#1` }, { candidate: `${dream}#2` }] } });
  const beliefs = s.counterpart.store.list({ type: "schema", archived: false }).filter((id) => /kiln|boat/.test(s.counterpart.store.row(id)?.body ?? ""));
  expect(beliefs).toHaveLength(2);
  const says = String(beliefs.find((id) => s.counterpart.store.row(id)?.body.includes("kiln")));

  const id = String((await call("remember", { text: LINES[0] }))["id"]);
  await s.call("recall", { ids: [id] });
  const gone = (await call("remember", { remove: { id } }))["remove"] as Record<string, unknown>;
  expect(JSON.stringify(gone)).toContain(`\\"We both know that Ottoline fires the kiln on Fridays.\\" (${says})`);
  expect(JSON.stringify(gone)).not.toContain("early boat");
  expect(s.counterpart.store.isHeld(says)).toBe(false);
  expect(((await call("remember", { remove: { id: says } }))["remove"] as Record<string, unknown>)["ok"]).toBe(true);
  expect(s.counterpart.store.isHeld(says)).toBe(true);
});

test("a belief that rests on the deleted memory and says something else is not named", async () => {
  const call = async (name: "remember" | "dream" | "reflect", args: Record<string, unknown>): Promise<Record<string, unknown>> => (await s.call(name, args)).structuredContent;
  const id = s.counterpart.store.put({ type: "memory", kind: "fact", body: LINES[0]!, salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } });
  const dream = String((await call("dream", { phase: "begin" }))["dream"]);
  await call("dream", { phase: "propose", dream, changes: [{ action: "belief-candidate", subject: "us", text: "We both like a week that has a shape to it.", sources: [id] }] });
  await call("dream", { phase: "journal", dream, title: "A yard", text: "Lamps over a yard." });
  const reflection = String((await call("reflect", { phase: "begin", dream }))["reflection"]);
  await call("reflect", { phase: "finish", reflection, entry: "I like the mornings.", beliefs: { adopt: [{ candidate: `${dream}#1` }] } });
  const belief = s.counterpart.store.list({ type: "schema", archived: false }).find((x) => s.counterpart.store.row(x)?.body.includes("has a shape"));
  expect(s.counterpart.store.supportOf(String(belief)).map((r) => r.memoryId)).toContain(id);
  expect(stillSaid(s.counterpart.store, id, [])).toMatchObject({ said: null, named: [], more: [], unnamed: [] });
});

// A MEMORY THAT SAYS IT, WITH NOTHING BETWEEN THE TWO (2027-01-02): an update can carry an earlier memory's title along.
test("an ordinary memory whose title or words say it is named once; one on the same subject that doesn't say it isn't", () => {
  const store = s.counterpart.store;
  const keep = (body: string, title?: string): string => store.put({ type: "memory", kind: "fact", body, ...(title === undefined ? {} : { title }), salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } });
  const id = keep("Ottoline keeps the spare kiln key under the blue flowerpot.");
  const titled = keep("It has moved twice since then.", "Ottoline keeps the spare kiln key under the blue flowerpot");
  const near = keep("The spare kiln key, as Ottoline keeps it, is under that blue flowerpot by the steps.");
  keep("Ottoline fired the kiln twice in May and sold the blue bowls at the market.");
  const open = stillSaid(store, id, []);
  expect(open.named.map((n) => n.id).sort()).toEqual([titled, near].sort());
  expect(open.more).toEqual([]);
});

test("in writing without spaces too", () => {
  const store = s.counterpart.store;
  const keep = (body: string, title?: string): string => store.put({ type: "memory", kind: "fact", body, ...(title === undefined ? {} : { title }), salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } });
  const id = keep("窯の合鍵は青い植木鉢の下に置いてある。");
  const titled = keep("その後二度動いた。", "窯の合鍵は青い植木鉢の下に置いてある");
  keep("青い皿を市場で売った。");
  expect(stillSaid(store, id, []).named.map((n) => n.id)).toEqual([titled]);
});

test("the title an update carried along, through the real doors: named in chat and at the console, and a yes deletes it", async () => {
  const call = async (name: "remember" | "dream" | "reflect", args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const r = await s.call(name, args);
    expect([name, r.isError === true ? r.structuredContent : false]).toEqual([name, false]);
    return r.structuredContent;
  };
  const other = await save("The ferry leaves at seven.");
  const dream = String((await call("dream", { phase: "begin" }))["dream"]);
  await call("dream", { phase: "journal", dream, title: "A yard", text: "Lamps over a yard." });
  const reflection = String((await call("reflect", { phase: "begin", dream }))["reflection"]);
  await call("reflect", { phase: "finish", reflection, title: "Ottoline fires the kiln on Fridays", entry: "I like the mornings.", cites: [other] });
  const entry = s.counterpart.store.reflection(reflection)!.entry_id!;
  const updated = await call("remember", { text: "I like the mornings, and the evenings too by now.", kind: "self", updates: entry, how: "changed" });
  const carried = String(updated["id"]);
  expect(s.counterpart.store.row(carried)?.title).toBe("Reflected: Ottoline fires the kiln on Fridays");

  const id = await save("Ottoline fires the kiln on Fridays, and nobody else may.");
  s.counterpart.close();
  const plan = await cli(["remove", id]);
  expect(plan).toContain(`"Reflected: Ottoline fires the kiln on Fridays" (${carried})`);
  s = server();
  await s.call("recall", { ids: [id] });
  const gone = (await call("remember", { remove: { id } }))["remove"] as Record<string, unknown>;
  const said = JSON.stringify(gone);
  expect(said).toContain(`(${carried})`);
  expect(said).not.toContain(other);
  expect(((await call("remember", { remove: { id: carried } }))["remove"] as Record<string, unknown>)["ok"]).toBe(true);
  expect(s.counterpart.store.isHeld(carried)).toBe(true);
});

// WHAT AN ERASE LEAVES ON PURPOSE (2027-01-02): the words beside a feeling, and what would settle an open item.
test("the words beside a feeling, and what would settle an item, are named with where they stand; a feeling about something else isn't", async () => {
  const call = async (args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const r = await s.call("remember", args);
    expect(r.isError === true ? r.structuredContent : false).toBe(false);
    return r.structuredContent;
  };
  const felt = await save("We sat in the yard until dark.");
  const calm = await save("The train was late again.");
  const words = "Ottoline fires the kiln on Fridays";
  await s.call("recall", { ids: [felt, calm] });
  await call({ feelingsNow: [{ id: felt, core: "calm", emotion: "relieved", strength: 0.9, carried_by: `${words}, and I was glad of it.` }, { id: calm, core: "calm", emotion: "relieved", strength: 0.5, carried_by: "Nobody minded." }] });
  const open = String((await call({ text: "Ask the potter about the new blue glaze.", unresolved: true, settlesWhen: `${words} and the glaze is in` }))["id"]);
  const id = await save(`${words}, and nobody else may.`);

  s.counterpart.close();
  // Not the list below it, of ids whose text overlaps.
  const plan = (await cli(["remove", id])).split("\n").find((l) => l.includes("STILL HERE"))!;
  s = server();
  const said = String((await remove(id))["note"]);
  for (const answer of [plan, said]) {
    expect(answer).toContain(`(${felt}, in the words beside a feeling)`);
    expect(answer).toContain(`(${open}, in what would settle it)`);
    expect(answer).not.toContain(calm);
    expect(answer).toContain("Where it is only in the words beside a feeling or in what would settle it, deleting removes that whole memory, not just those words.");
  }
  // Put away since: no longer named for its feeling, as it wouldn't be for its words.
  s.counterpart.store.archive(felt, "test");
  const later = stillSaid(s.counterpart.store, id, []);
  expect(later.named.map((x) => x.id)).toEqual([open]);
  expect(later.said).toContain("Where it is only in what would settle it, deleting removes");
});

// ONE YES FOR ALL OF THEM (2027-01-02), so none that has nothing to do with it.
test("a title of six words or more counts as one of its sentences, until three others have it", () => {
  const store = s.counterpart.store;
  const P = { salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } };
  const title = "Zebulon sold the quagga saddle to the vet";
  const id = store.put({ type: "memory", kind: "fact", body: "He told me at the gate, and laughed.", title, ...P });
  const memory = store.put({ type: "memory", kind: "fact", body: `The stable is empty. ${title}.`, ...P });
  const belief = store.put({ type: "schema", kind: "self", body: `${title}.`, meta: { role: "belief" }, ...P });
  expect(stillSaid(store, id, []).named.map((x) => x.id).sort()).toEqual([memory, belief].sort());
  for (const x of ["Snow fell.", "The bell rang."]) store.put({ type: "memory", kind: "fact", body: `${x} ${title}.`, ...P });
  expect(stillSaid(store, id, [])).toMatchObject({ named: [], shared: true });
});

test("a long text that many others hold: what else says it is found with few searches of the store", () => {
  const store = s.counterpart.store;
  const P = { salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } };
  const pasted = Array.from({ length: 240 }, (_, i) => `word${String(i)}x${i % 12 === 11 ? "." : ""}`).join(" ");
  for (let i = 0; i < 15; i++) store.put({ type: "memory", kind: "fact", body: `Stall ${String(i)} was swept. ${pasted}`, ...P });
  const id = store.put({ type: "memory", kind: "fact", body: pasted, ...P });
  const db = store["ops"];
  const all = db.all.bind(db);
  let searches = 0;
  Object.assign(db, { all: (sql: string, ...a: never[]) => ((searches += sql.includes("body LIKE ? OR title LIKE ?") ? 1 : 0), all(sql, ...a)) });
  const still = stillSaid(store, id, []);
  expect(still.named).toEqual([]);
  expect(still.shared).toBe(true);
  expect(searches).toBeLessThanOrEqual(2);
});

test("a phrase everybody uses names no memory about something else, in chat and at the console", async () => {
  const phrase = "We will see how it goes.";
  const others = [
    await save(`The sourdough came out flat again, so less water next time. ${phrase}`),
    await save(`Bram has had a cold since Sunday and stays in bed. ${phrase}`),
    await save(`The roof over the shed leaks at the north corner. ${phrase}`),
    await save(`The new fence posts are in, the gate comes later. ${phrase}`),
  ];
  const id = await save(phrase);
  s.counterpart.close();
  const plan = await cli(["remove", id]);
  expect(plan).not.toContain("STILL HERE");
  // Said, in one sentence, with no id.
  const said = "Several other memories use some of the same words.";
  expect(plan.split("\n")).toContain(`  ${said}`);
  s = server();
  const gone = await remove(id);
  expect(gone["stillHere"]).toBeUndefined();
  expect(String(gone["note"])).toEndWith(said);
  for (const x of others) expect(JSON.stringify(gone)).not.toContain(x);
});

test("a real sentence that three others repeat is said to be elsewhere, apart from the question about the ones that are named", async () => {
  const words = "Ottoline’s kiln fires on Fridays, whatever the weather";
  for (const x of ["The shelves are new.", "Bram carries the clay.", "The yard was swept."]) await save(`${x} ${words}.`);
  const near = await save("The spare key hangs behind the blue door of the shed, says Bram.");
  const id = await save(`${words}. The spare key hangs behind the blue door of the shed.`);
  const note = String((await remove(id))["note"]);
  expect(note).toContain(`(${near})`);
  expect(note).toEndWith("Several other memories use some of the same words. Ask the person whether the other memory should go too. On a yes, delete it by its id.");
});

test("four memories with one sentence, deleted one after another: those deleted already don't count, and the last two are named", async () => {
  const words = "Ottoline fires the kiln on Fridays, whatever the weather";
  const ids: string[] = [];
  for (const x of ["The shelves are new.", "Bram carries the clay.", "The yard was swept.", "The gate is shut."]) ids.push(await save(`${x} ${words}.`));
  const answers: { named: string[]; several: boolean }[] = [];
  for (const id of ids) {
    const r = await remove(id);
    answers.push({ named: ((r["stillHere"] as { named: { id: string }[] } | undefined)?.named ?? []).map((n) => n.id).sort(), several: String(r["note"]).includes("Several other memories") });
  }
  expect(answers).toEqual([
    { named: [], several: true },
    { named: ids.slice(2).sort(), several: false },
    { named: ids.slice(3), several: false },
    { named: [], several: false },
  ]);
});

test("an undo makes one count again; one put away or replaced doesn't count, and isn't named", async () => {
  const words = "Ottoline fires the kiln on Fridays, whatever the weather";
  const ids: string[] = [];
  for (const x of ["The shelves are new.", "Bram carries the clay.", "The yard was swept.", "The gate is shut.", "The cups are blue.", "The door sticks."]) ids.push(await save(`${x} ${words}.`));
  const store = s.counterpart.store;
  store.archive(ids[4]!, "test");
  store["ops"].run("UPDATE memories SET superseded_by = ? WHERE id = ?", ids[4]!, ids[5]!);
  // Two others stand, and one is deleted already.
  await remove(ids[0]!);
  const before = await remove(ids[1]!);
  expect((before["stillHere"] as { named: { id: string }[] }).named.map((n) => n.id).sort()).toEqual(ids.slice(2, 4).sort());
  expect(String(before["note"])).not.toContain("Several other memories");
  for (const id of ids.slice(0, 2)) expect(releaseHold(store, id).ok).toBe(true);
  const after = await remove(ids[2]!);
  expect(after["stillHere"]).toBeUndefined();
  expect(String(after["note"])).toContain("Several other memories");
});

test("nothing is said of shared words when the deleted memory, or any that shares them, isn't to be named", async () => {
  const words = "Ottoline is selling the kiln in May, before the fair";
  const store = (): Store => s.counterpart.store;
  const sharing: string[] = [];
  for (const x of ["The shelves are new.", "Bram carries the clay.", "The yard was swept."]) sharing.push(await save(`${x} ${words}.`));
  const id = await save(`${words}.`);
  expect(stillSaid(store(), id, []).shared).toBe(true);
  expect(stillSaid(store(), id, [], { quiet: true }).shared).toBe(false);
  // One of them from a folder that's off.
  reopen({ scope: AWAY });
  const away = await save(`The gate is shut. ${words}.`);
  reopen();
  expect(stillSaid(store(), id, [], { on: () => true, here: HERE }).shared).toBe(true);
  expect(stillSaid(store(), id, [], { on: (f) => f !== AWAY, here: HERE }).shared).toBe(false);
  expect(stillSaid(store(), away, [], { on: (f) => f !== AWAY, here: HERE }).shared).toBe(false);
});

test("a later request not to mention the deleted memory: chat and console say nothing of shared words", async () => {
  const words = "Ottoline is selling the kiln and the workshop in May";
  for (const x of ["The shelves are new.", "The clay is here.", "The yard was swept."]) await save(`${x} ${words}.`);
  const id = await save(`${words}.`);
  await save("Please don't mention the workshop to Bram, that Ottoline is selling.");
  s.counterpart.close();
  expect(await cli(["remove", id])).not.toContain("Several other memories");
  s = server();
  expect(String((await remove(id))["note"])).not.toContain("Several other memories");
});

test("three told in confidence share its words: chat and console say nothing of it", async () => {
  const words = "Ottoline is selling the kiln in May before the fair";
  for (const x of ["The shelves are new.", "The clay is here.", "The yard was swept."]) await save(`${x} ${words}. Please don't mention it to Bram.`);
  const id = await save(`${words}.`);
  s.counterpart.close();
  expect(await cli(["remove", id])).not.toContain("Several other memories");
  s = server();
  expect(String((await remove(id))["note"])).not.toContain("Several other memories");
});

test("in writing without spaces, shared words are noticed too", () => {
  const store = s.counterpart.store;
  const keep = (body: string): string => store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } });
  const words = "窯の合鍵は青い植木鉢の下に置いてある";
  for (const x of ["棚は新しい。", "庭を掃いた。", "皿を売った。"]) keep(`${x}${words}。`);
  expect(stillSaid(store, keep(`${words}。`), [])).toMatchObject({ named: [], shared: true });
});

test("a title names only the newer version that carried it along, not a memory that has the same one", async () => {
  const tell = async (args: Record<string, unknown>): Promise<string> => String(sc(await s.call("remember", args))["id"]);
  const id = await tell({ text: "Glazes, sponges and a new kiln shelf.", title: "For the market stall" });
  const same = await tell({ text: "Two lanterns and the long tablecloth.", title: "For the market stall" });
  const worded = await tell({ text: "Ottoline painted a sign for the market stall on Tuesday." });
  const newer = await tell({ text: "Only the sponges are left to get.", updates: id, how: "changed" });
  expect(s.counterpart.store.row(newer)?.title).toBe("For the market stall");
  const note = String((await remove(id))["note"]);
  expect(note).toContain(`"For the market stall" (${newer})`);
  for (const x of [same, worded]) expect(note).not.toContain(x);
});

test("a feeling an update copied from the deleted memory isn't named for it: its words go with the erase", () => {
  const store = s.counterpart.store;
  const P = { salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } };
  const id = store.put({ type: "memory", kind: "fact", body: LINES[0]!, ...P });
  const copy = store.put({ type: "memory", kind: "fact", body: "A note on something else.", ...P });
  const feel = (at: string, memory: string): void =>
    store["ops"].run("INSERT INTO feelings (id, memory_id, whose, core, emotion, strength, carried_by, created_at, updated_at) VALUES (?, ?, 'me', 'calm', 'relieved', 0.5, ?, 1, 1)", at, memory, LINES[0]!);
  feel("f1", copy);
  expect(stillSaid(store, id, []).named.map((x) => [x.id, x.how])).toEqual([[copy, "feels"]]);
  feel("f2", id);
  expect(stillSaid(store, id, []).named).toEqual([]);
});
