/**
 * TWO MEMORIES THAT LIVED APART BECOME ONE (`core/sync/merge/`, builder C): two
 * real stores, written through the memory server's own tools with sync off,
 * then read into the log and applied on each other. Invented people and text.
 * Hermetic: fresh folders per test, no network.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openDb } from "../src/core/store/db.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { notSameKey } from "../src/core/schemas/tags.js";
import { envelope, queueRows } from "../src/core/sync/merge/queue.js";
import { openServer } from "../src/adapters/mcp/index.js";
import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { draftsOf, isLaterPart, madeHereWords, readRows } from "../src/core/sync/merge/rows.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { settleDeletes } from "../src/core/sync/deletes.js";
import { supersede, undo } from "../src/core/reconsolidation.js";
import type { QueuedRows } from "../src/core/sync/merge/queue.js";
import type { AnyAction, Ref } from "../src/core/sync/types.js";
import { computer, picture } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const HOUR = 3_600_000;
/** No round has reached the account since the delete's 24 hours (these tests have none): it is erased by this computer alone after two weeks (`delete-state.ts#ALONE_MS`). */
const LONG_ALONE = 16 * 24 * HOUR;
let root: string;
let log: FakeLog;
let open: Computer[];
let priorEnv: string | undefined;

beforeEach(() => {
  priorEnv = process.env["COUNTERPARTS_DATA_DIR"];
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-c-"));
  process.env["COUNTERPARTS_DATA_DIR"] = join(root, "never");
  open = [];
  log = new FakeLog(() => Math.max(NOON, ...open.map((c) => c.now)));
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  if (priorEnv === undefined) delete process.env["COUNTERPARTS_DATA_DIR"];
  else process.env["COUNTERPARTS_DATA_DIR"] = priorEnv;
  rmSync(root, { recursive: true, force: true });
});

/** A store that has never synced. */
async function lived(name: string, now = NOON): Promise<Computer> {
  const c = await computer(root, name, log, now);
  c.store.syncStep((t) => t.turnOff());
  open.push(c);
  return c;
}
const save = async (c: Computer, args: Record<string, unknown>): Promise<Ref> => String((await c.remember(args))["id"]);

/** Both turn sync on, queue what they have, and read each other's. */
async function firstMerge(...who: Computer[]): Promise<QueuedRows[]> {
  const out = who.map((c) => {
    c.store.syncStep((t) => void t.turnOn());
    return queueRows(c.store);
  });
  await exchange(...who);
  return out;
}
async function exchange(...who: Computer[]): Promise<void> {
  for (const c of who) await c.send();
  for (const c of who) await c.receive();
  // What applying itself had to say (a twin of a deleted memory).
  for (const c of who) await c.send();
  for (const c of who) await c.receive();
}
const unlanded = (c: Computer): unknown[] => (c.store.syncRead((t) => [...t.aside(), ...t.waiting()]) ?? []).map((x) => [x.kind, x.state, x.reason]);
const refused = (c: Computer): unknown[] => c.store.syncRead((t) => t.db.all("SELECT action_id, reason FROM sync_queue WHERE state = 'refused'")) ?? [];
const clashes = (c: Computer): string[] => (c.store.syncRead((t) => t.clashes()) ?? []).map((x) => x.what);
/** Every wording a store holds of anything, standing or kept as a version. */
function everyWording(c: Computer): Set<string> {
  const out = new Set<string>();
  for (const id of c.store.list()) {
    const row = c.store.row(id)!;
    out.add(row.body);
    if (row.title !== null) out.add(row.title);
    for (const v of c.store.versions(id)) {
      out.add(v.body);
      if (v.title !== null) out.add(v.title);
    }
  }
  return out;
}
const liveSaying = (c: Computer, text: string): Ref[] => c.store.list({ type: "memory", archived: false }).filter((id) => c.store.row(id)!.body === text && c.store.holdState(id) === null);

/** Two lives with a person, some of it told to both. */
async function twoLives(): Promise<{ laptop: Computer; phone: Computer; subjects: { laptop: Ref; phone: Ref; sameWords: boolean }[] }> {
  const laptop = await lived("laptop");
  const phone = await lived("phone", NOON + 2 * HOUR);
  await save(laptop, { title: "The kiln flue", text: "The glaze kiln needs a new flue; the landlord said yes in writing.", tags: ["pottery"], people: ["Odile"], feelings: [{ whose: "owner", core: "happy", emotion: "relieved", strength: 0.6, carried_by: "a yes after three weeks" }] });
  const old = await save(laptop, { title: "Ferry time", text: "The ferry leaves at six on weekdays." });
  await save(laptop, { title: "Ferry time, corrected", text: "The ferry leaves at seven on weekdays.", updates: old });
  await save(phone, { title: "Choir on Thursdays", text: "Choir practice moved to Thursdays at the old library.", eventDate: "2026-12-10", tags: ["choir"] });
  await save(phone, { title: "Odile's allergy", text: "Odile can't eat walnuts.", people: ["Odile"], saidBy: "owner" });
  const both = "The spare key is with the neighbour at number nine.";
  const same = { laptop: await save(laptop, { title: "Spare key", text: both, tags: ["house"] }), phone: await save(phone, { title: "Where the spare key is", text: both, tags: ["keys"], feelings: [{ whose: "self", core: "happy", emotion: "pleased", strength: 0.3, carried_by: "being trusted with it" }] }), sameWords: true };
  const told = { laptop: await save(laptop, { title: "New bicycle", text: "Bought a green touring bicycle from the shop by the canal." }), phone: await save(phone, { title: "The bike", text: "There is a new bike, a green tourer, from the canal shop." }), sameWords: false };
  const again = { laptop: await save(laptop, { title: "Tea", text: "No milk in the tea, ever, not even in the morning." }), phone: await save(phone, { title: "Tea order", text: "Drinks tea black, with nothing added to the cup." }), sameWords: false };
  return { laptop, phone, subjects: [same, told, again] };
}

describe("two memories that lived apart", () => {
  test("become one on both sides, and no wording of either is lost", async () => {
    const { laptop, phone, subjects } = await twoLives();
    const had = [...everyWording(laptop), ...everyWording(phone)];
    const before = new Set([laptop, phone].flatMap((c) => c.store.list({ type: "memory", archived: false })));
    await firstMerge(laptop, phone);
    for (const c of [laptop, phone]) {
      expect({ on: c.name, unlanded: unlanded(c), refused: refused(c) }).toEqual({ on: c.name, unlanded: [], refused: [] });
      const has = everyWording(c);
      expect(had.filter((w) => !has.has(w))).toEqual([]);
      // DOUBLES: one thing told on both sides that is two live memories after. Here: told in other words, 2 of 3.
      const doubles = subjects.filter((s) => {
        const [x, y] = [s.laptop, s.phone].map((id) => c.store.syncRead((t) => t.here(id)) ?? id);
        return x !== y && [x, y].every((id) => c.store.row(id as string)?.archived === 0);
      });
      expect(doubles.map((d) => d.sameWords)).toEqual([false, false]);
      expect(c.store.list({ type: "memory", archived: false })).toHaveLength(before.size - 1);
    }
  });

  test("the one saved on both in the same words has both titles, tags and feelings", async () => {
    const { laptop, phone, subjects } = await twoLives();
    await firstMerge(laptop, phone);
    for (const c of [laptop, phone]) {
      const [id, ...others] = liveSaying(c, "The spare key is with the neighbour at number nine.");
      expect(others).toEqual([]);
      expect([subjects[0]!.laptop, subjects[0]!.phone]).toContain(id!);
      // The first written names it.
      expect(c.store.row(id!)!.title).toBe("Spare key");
      expect(c.store.versions(id!).map((v) => v.title)).toContain("Where the spare key is");
      expect(c.store.tagsOf(id!).map((t) => (typeof t === "string" ? t : (t as { tag: string }).tag)).sort()).toEqual(expect.arrayContaining(["house", "keys"]));
      expect(c.store.feelingsFor(id!)).toHaveLength(1);
      expect(c.store.row(id!)!.created_at).toBe(laptop.store.row(subjects[0]!.laptop)!.created_at ?? laptop.store.row(subjects[0]!.phone)!.created_at);
    }
  });

  test("a correction made before the merge still stands over what it corrected", async () => {
    const { laptop, phone } = await twoLives();
    await firstMerge(laptop, phone);
    expect(liveSaying(phone, "The ferry leaves at seven on weekdays.")).toHaveLength(1);
    // The old one leaves recall when the laptop's own night says so; what the correction names came with it.
    const live = (c: Computer): Ref[] => liveSaying(c, "The ferry leaves at six on weekdays.");
    expect(live(phone)).toEqual(live(laptop));
    const now = liveSaying(phone, "The ferry leaves at seven on weekdays.")[0]!;
    expect(phone.store.readProse(now).meta["updates"]).toBe(laptop.store.readProse(now).meta["updates"]);
    const r = (await phone.server.call("recall", { question: "When does the ferry leave on weekdays?" })).structuredContent;
    expect(JSON.stringify(r)).toContain("leaves at seven");
  });

  test("running it twice changes nothing", async () => {
    const { laptop, phone } = await twoLives();
    await firstMerge(laptop, phone);
    const was = [laptop, phone].map(picture);
    const head = (await log.identity()).head;
    // The one memory that was in both has a second title in its history now, and my card another name: each side says them once more.
    expect((await firstMerge(laptop, phone)).map((r) => r.queued)).toEqual([2, 2]);
    expect((await log.identity()).head).toBe(head + 4);
    expect([laptop, phone].map(picture)).toEqual(was);
    expect((await firstMerge(laptop, phone)).map((r) => r.queued)).toEqual([0, 0]);
    expect([laptop, phone].map(picture)).toEqual(was);
  });

  test("a log that was reset fills again from the rows, and changes nothing", async () => {
    const { laptop, phone } = await twoLives();
    await firstMerge(laptop, phone);
    const was = [laptop, phone].map((c) => ({ said: [...everyWording(c)].sort(), live: c.store.list({ archived: false }) }));
    const sent = (await log.identity()).head;
    log = new FakeLog(() => Math.max(...open.map((c) => c.now)));
    const fresh = (await log.identity()).log;
    for (const c of [laptop, phone]) {
      c.store.syncStep((t) => t.follow(fresh));
      expect(queueRows(c.store, { again: true }).queued).toBeGreaterThan(0);
    }
    for (const c of [laptop, phone]) await sendTo(c);
    for (const c of [laptop, phone]) await receiveFrom(c);
    expect((await log.identity()).head).toBeGreaterThan(sent / 2);
    expect([laptop, phone].map((c) => ({ said: [...everyWording(c)].sort(), live: c.store.list({ archived: false }) }))).toEqual(was);
    // A third computer that joins from the new log alone has the lot.
    const third = await computer(root, "third", log, NOON + 9 * HOUR);
    open.push(third);
    await third.receive();
    expect(unlanded(third)).toEqual([]);
    const has = everyWording(third);
    expect([...everyWording(laptop)].filter((w) => !has.has(w))).toEqual([]);
  });

  test("an interrupted merge carries on where it stopped, and ends the same", async () => {
    const { laptop, phone } = await twoLives();
    for (const c of [laptop, phone]) {
      c.store.syncStep((t) => void t.turnOn());
      queueRows(c.store);
    }
    await laptop.send();
    // Cut after a page of two; then the whole of it is asked for again, rows and all.
    const page = await log.read((await log.identity()).log, 0, 2);
    const { applyIncoming } = await import("../src/core/sync/apply.js");
    if (!page.ok) throw new Error(page.reason);
    expect(applyIncoming(phone.store, page).ok).toBe(true);
    queueRows(phone.store);
    await exchange(laptop, phone);
    expect(unlanded(phone)).toEqual([]);
    const has = everyWording(phone);
    expect([...everyWording(laptop)].filter((w) => !has.has(w))).toEqual([]);
    expect(liveSaying(phone, "The spare key is with the neighbour at number nine.")).toHaveLength(1);
  });
});

/** The fixture's own hold the log they were made with. */
async function sendTo(c: Computer): Promise<void> {
  const queued = c.store.syncRead((t) => t.unsent(10_000)) ?? [];
  const r = await log.append((await log.identity()).log, queued.map((q) => JSON.parse(q.action)));
  if (!r.ok) throw new Error(r.reason);
  c.store.syncStep((t) => r.receipts.forEach((x, i) => void (x.state === "refused" ? t.markRefused(x.id, x.reason, c.now) : t.markSent(x.id, queued[i]!.rev, x.seq, c.now))));
}
async function receiveFrom(c: Computer): Promise<void> {
  const { applyIncoming } = await import("../src/core/sync/apply.js");
  const page = await log.read((await log.identity()).log, c.store.syncRead((t) => t.cursor()) ?? 0, 100_000);
  if (!page.ok) throw new Error(page.reason);
  const r = applyIncoming(c.store, page);
  if (!r.ok) throw new Error(r.reason);
}

describe("a whole life", () => {
  /** Everything a store keeps that travels, made through its tools, or its own door where no tool makes it alone. */
  async function whole(c: Computer): Promise<{ stays: [Ref, string][]; corrected: Ref; folded: Ref }> {
    const { store, server } = c;
    const call = async (tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
      c.now += 60_000;
      return (await server.call(tool, args)).structuredContent;
    };
    store.syncStep((t) => t.setAddress(`/work/${c.name}`, "github.com/someone/kiln", c.now));
    const boat = await save(c, { title: "Boat", text: "The boat is moored at the north pier.", tags: ["boat"] });
    await save(c, { title: "Boat", text: "The boat is moored at the south pier.", updates: boat, how: "corrected" });
    await save(c, { title: "Harbour office", text: "Call the harbour office about the winter berth.", event_date: "2026-12-05", remind: "plain" });
    await save(c, { title: "Kiln shelves", text: "Ottoline brought the spare kiln shelves round on Saturday.", people: ["Ottoline"] });
    await call("chapter", { text: "We spent the morning on the flue, and I liked how patient the work was.", title: "The flue", summary: "A patient morning fitting the kiln's flue." });
    await call("chapter", { text: "Later the draught was wrong and we took it apart again." });
    await call("session_end", { handoff: "Next: refit the flue collar, then test the draught." });
    await call("session_end", { handoff: "Next: test the draught; the collar is on." });
    const x = await save(c, { title: "Opening hours", text: "The pottery opens at nine on Mondays." });
    const y = await save(c, { title: "Monday hours", text: "The pottery opens at ten on Mondays, they said." });
    store.flagContradiction({ id: "ctr_0123456789ab", x, y, source: "night", day: store.livedDay() });
    const one = await save(c, { title: "The heron", text: "A heron nests by the mill pond every April." });
    const two = await save(c, { title: "Heron again", text: "There's a heron at the pond by the mill each spring." });
    store.linkSame(two, one, "night" as never);
    const pier = await save(c, { title: "Pier tickets", text: "Pier tickets cost four pounds this season." });
    store.supersede(pier, { type: "memory", kind: "semantic", title: "Pier tickets", body: "Pier tickets cost five pounds this season.", salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0 } } as never);
    const folded = await save(c, { title: "Old note", text: "A note a night had already folded into another." });
    store.archive(folded, "pruned");
    const put = await save(c, { title: "Parked", text: "A memory the person took out of recall themselves." });
    store.archive(put, "deleted-mention");
    store.setMeta("onboarding.done", "1");
    return { stays: [[folded, "librarian:pruned"]], corrected: boat, folded };
  }

  test("is read into actions that are all well made, and only what should stay does", async () => {
    const { payloadFault, readEnvelope } = await import("../src/core/sync/kinds.js");
    const { strayIn } = await import("../src/core/sync/travel.js");
    const c = await lived("a");
    const { stays } = await whole(c);
    const { drafts, left } = readRows(c.store, { computer: "cmp_invented" });
    for (const d of drafts) {
      const a = JSON.parse(JSON.stringify(envelope(d, "cmp_invented", c.now)));
      expect([d.id, readEnvelope(a).ok, payloadFault(d.kind, a.payload), strayIn(a.payload)]).toEqual([d.id, true, null, null]);
    }
    expect(new Set(drafts.map((d) => d.id)).size).toBe(drafts.length);
    const kinds = new Set(drafts.map((d) => d.kind));
    for (const k of ["save", "card.save", "handoff.write", "supersede", "archive", "same", "flag", "settle", "setting"]) expect([k, kinds.has(k as never)]).toEqual([k, true]);
    const starters = left.filter((l) => l.why === "starter").length;
    expect(left.filter((l) => l.why !== "starter").map((l) => [l.id, l.why])).toEqual(stays);
    expect(starters).toBe(c.store.list().filter((id) => c.store.row(id)!.source === "told").length);
  });

  test("what its folder keeps here stays, with the card only it names and the night that quotes it", async () => {
    const c = await lived("a");
    const SECRET = "Casimir is being let go at the end of the month.";
    const fenced = await save(c, { title: "Work", text: SECRET, people: ["Casimir", "Odile"] });
    const open_ = await save(c, { title: "Walnuts", text: "Odile can't eat walnuts.", people: ["Odile"] });
    const night = (id: string, journal: string, shown: Ref[] = [open_]): void => {
      c.store.openDream({ id, day: c.store.livedDay(), date: "2026-12-01", shown });
      c.store.updateDream(id, { state: "journaled", title: "A night", journal });
    };
    night("drm_aaaaaaaaaaaa", `I thought of this: ${SECRET} It stayed with me.`);
    night("drm_bbbbbbbbbbbb", "Walnuts, and who can't have them.");
    night("drm_cccccccccccc", "Somebody loses his job, and nobody has told him.", [fenced, open_]);
    night("drm_dddddddddddd", "A long corridor.", []);
    const { drafts, left } = readRows(c.store, { computer: "cmp_invented", heldBack: (id) => (id === fenced ? "fenced" : null) });
    const all = JSON.stringify(drafts);
    for (const no of [fenced, "Casimir", "let go at the end", "drm_cccccccccccc", "drm_dddddddddddd"]) expect([no, all.includes(no)]).toEqual([no, false]);
    for (const yes of [open_, "drm_bbbbbbbbbbbb", "Odile"]) expect([yes, all.includes(yes)]).toEqual([yes, true]);
    expect(left.filter((l) => l.why !== "starter").map((l) => l.why).sort()).toEqual(["fenced", "made-from-not-known", "made-from-what-stays", "named-by-what-stays", "quotes-what-stays"]);
    expect(madeHereWords(left)).toBe(
      "1 memory, dream or reflection stays on this computer, because a night made it from a memory you keep here. 1 dream or reflection stays too, because it doesn't say what it was made from, and it may be a memory you keep here.",
    );
    // Nothing kept here: every night goes, the one that says nothing of its making too.
    expect(readRows(c.store, { computer: "cmp_invented", heldBack: () => null }).left.filter((l) => l.why.startsWith("made-"))).toEqual([]);
    // Deleted, its id does go: it may have travelled before the folder was fenced.
    c.now += 1_000;
    await c.server.call("recall", { handle: fenced });
    await c.server.call("remember", { remove: { id: fenced } });
    expect(c.store.holdState(fenced)).not.toBeNull();
    expect(readRows(c.store, { computer: "cmp_invented", heldBack: (id) => (id === fenced ? "fenced" : null) }).drafts.filter((d) => d.kind === "hold")).toHaveLength(1);
  });

  test("what a night made before sync from a memory kept here stays, and what was made of that, and nothing done to it later sends it", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    const KEPT = "The merger with Quillfeather closes at noon on the last day of March.";
    const kept = await save(a, { title: "Work", text: KEPT });
    const other = openServer({ dir: a.dir, session: "sess_open", scope: "/work/open", storeNow: () => a.now, timeZone: "UTC" });
    const inOpen = async (text: string): Promise<Ref> => String((await other.call("remember", { title: text.slice(0, 12), text })).structuredContent["id"]);
    const papers = await inOpen("The papers are with the notary on the square.");
    const ferry = await inOpen("The ferry leaves from the north pier on Sundays.");
    other.counterpart.close();
    const made = (body: string, meta: Record<string, unknown>): Ref => a.store.put({ type: "memory", kind: "fact", title: body.slice(0, 14), body, source: "authored", meta } as never);
    const merged = made("Quillfeather is done by noon at the end of March; papers at the notary's.", { dream: "drm_eeeeeeeeeeee", mergedFrom: [kept, papers] });
    const gist = made("A deal with a bird's name ends in spring.", { dream: "drm_ffffffffffff", dreamed: true, sources: [merged, ferry] });
    const fine = made("Papers, a notary and a ferry.", { dream: "drm_ffffffffffff", dreamed: true, sources: [papers, ferry] });
    const entry = made("I keep thinking of what ends in March.", { cites: [kept] });
    a.store.fenceWith((folder) => folder === "/work/a");
    b.store.fenceWith(() => false);
    const [r] = await firstMerge(a, b);
    expect(r!.left.filter((l) => l.why === "made-from-what-stays").map((l) => l.id).sort()).toEqual([merged, gist, entry].sort());
    for (const id of [papers, ferry, fine]) expect([id, b.store.row(id)?.body]).toEqual([id, a.store.row(id)!.body]);
    // A feeling, a tag, a correction: on this computer, and nowhere else.
    a.now += HOUR;
    a.server.counterpart.addFeelings(gist, [{ whose: "self", core: "calm", emotion: "calm", strength: 0.5, carriedBy: "the spring" }] as never);
    a.did(() => a.store.tagMemory(merged, ["quillfeather"], "owner"));
    a.did(() => a.store.revise(gist, { body: "A deal with a bird's name ends at the end of March.", reason: "corrected" }));
    await exchange(a, b);
    a.store.syncStep((t) => void t.set("rowsOwed", null));
    queueRows(a.store, { again: true });
    await exchange(a, b);
    const sent = JSON.stringify(a.store.syncRead((t) => t.db.all("SELECT * FROM sync_queue")));
    for (const no of ["Quillfeather", "quillfeather", "bird's name", "ends in March", merged, gist, entry]) expect([no, sent.includes(no)]).toEqual([no, false]);
    for (const id of [kept, merged, gist, entry]) expect(b.store.row(id)).toBeUndefined();
  });

  test("what was added while sync was off reaches the others, to a memory of one's own and to one that came; nothing else goes again", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    const ids = [await save(a, { title: "Boat", text: "The boat was repainted in the small harbour." }), await save(a, { title: "Lamp", text: "The jetty lamp was replaced by the ferryman." }), await save(a, { title: "Pier", text: "The north pier closes at eight in winter." }), await save(a, { title: "Heron", text: "The heron nests behind the boathouse." })] as const;
    await firstMerge(a, b);
    for (const c of [a, b]) c.store.syncStep((t) => t.turnOff());
    for (const c of [a, b]) c.now += HOUR;
    const feel = (c: Computer, id: Ref, by: string): void => void c.server.counterpart.addFeelings(id, [{ whose: "self", core: "calm", emotion: "calm", strength: 0.5, carriedBy: by }] as never);
    feel(a, ids[0], "the lamp");
    a.did(() => a.store.tagMemory(ids[1], ["pier"], "owner"));
    // To one that came from the other computer.
    feel(b, ids[1], "the light");
    b.did(() => b.store.setAbout(ids[2], "work", { by: "owner", why: "it is" }));
    const queued: string[][] = [];
    for (const c of [a, b]) {
      c.now += HOUR;
      c.store.syncStep((t) => void t.turnOn());
      const had = new Set((c.store.syncRead((t) => t.unsent(10_000)) ?? []).map((q) => q.action_id));
      queueRows(c.store);
      queued.push((c.store.syncRead((t) => t.unsent(10_000)) ?? []).filter((q) => !had.has(q.action_id)).map((q) => (JSON.parse(q.action) as { payload: { memory?: { id: string } } }).payload.memory?.id ?? q.action_id).sort());
    }
    expect(queued).toEqual([[ids[0], ids[1]].sort(), [ids[1], ids[2]].sort()]);
    await exchange(a, b);
    for (const c of [a, b]) {
      expect(c.store.feelingsFor(ids[0]).map((f) => f.carried_by)).toEqual(["the lamp"]);
      expect(c.store.feelingsFor(ids[1]).map((f) => f.carried_by)).toEqual(["the light"]);
      expect(c.store.tagsOf(ids[1]).map((t) => t.tag)).toContain("pier");
      expect(c.store.row(ids[2])?.about).toBe("work");
      expect(unlanded(c)).toEqual([]);
    }
  });

  test("a name only a kept memory says is nowhere in the card that goes: not among its other names, nor in an earlier wording", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    const kept = await save(a, { title: "Flue", text: "Odile, whom we call Zanzibarrow, fixed the flue.", people: ["Odile"] });
    const other = openServer({ dir: a.dir, session: "sess_open", scope: "/work/open", storeNow: () => a.now, timeZone: "UTC" });
    await other.call("remember", { title: "Walnuts", text: "Odile, or Ott, can't eat walnuts.", people: ["Odile"] });
    other.counterpart.close();
    const card = a.store.list({ type: "schema" }).find((id) => a.store.row(id)!.title === "Odile")!;
    const aliases = ["Zanzibarrow", "Ott"];
    for (const says of ["Asserts nothing yet.", "Mends kilns."]) a.store.revise(card, { body: `# Odile\n\n${says}\n\nAlso called: ${aliases.join(", ")}\n`, meta: { ...a.store.readProse(card).meta, aliases }, reason: "edit" } as never);
    a.store.fenceWith((folder) => folder === "/work/a");
    b.store.fenceWith(() => false);
    await firstMerge(a, b);
    const sent = JSON.stringify(await log.read((await log.identity()).log, 0, 10_000));
    expect([sent.includes("Zanzibarrow"), sent.includes("Also called: Ott")]).toEqual([false, true]);
    expect([b.store.row(kept), b.store.readProse(card).meta["aliases"]]).toEqual([undefined, ["Ott"]]);
    expect(a.store.readProse(card).meta["aliases"]).toEqual(aliases);
  });

  for (const [what, name, open_, body, left] of [
    ["inside a longer word of one that goes", "Zan", "Odile grows zantedeschia.", "# Odile\n\nAlso called: Zan\n", "# Odile"],
    ["in a line older than the list", "Zanzibarrow", "Odile, or Ott, can't eat walnuts.", "# Odile\n\nMends kilns.\n\nAlso called: Zanzibarrow, Ott\n", "# Odile\n\nMends kilns.\n\nAlso called: Ott\n"],
    ["in a sentence of the card: its text stays here, its plain name goes", "Zanzibarrow", "Odile can't eat walnuts.", "# Odile\n\nEveryone at the clinic says Zanzibarrow.\n", "# Odile\n"],
  ] as const) {
    test(`a name only a kept memory says, ${what}`, async () => {
      const [a, b] = [await lived("a"), await lived("b")];
      await save(a, { title: "Flue", text: `Odile, whom we call ${name}, fixed the flue.`, people: ["Odile"] });
      const other = openServer({ dir: a.dir, session: "sess_open", scope: "/work/open", storeNow: () => a.now, timeZone: "UTC" });
      await other.call("remember", { title: "Walnuts", text: open_, people: ["Odile"] });
      other.counterpart.close();
      const card = a.store.list({ type: "schema" }).find((id) => a.store.row(id)!.title === "Odile")!;
      const meta = (aliases: string[]) => ({ ...a.store.readProse(card).meta, aliases });
      a.store.revise(card, { body, meta: meta([name]), reason: "edit" } as never);
      // The list as it is now, which the line may not say.
      a.store.revise(card, { meta: meta(what.startsWith("in a line") ? ["Ott"] : [name]), reason: "alias-op" } as never);
      a.store.fenceWith((folder) => folder === "/work/a");
      b.store.fenceWith(() => false);
      await firstMerge(a, b);
      expect(b.store.row(card)?.title).toBe("Odile");
      expect(b.store.row(card)!.body.trim()).toBe(left.trim());
      // Then said once more, with sync on: its words with the list, its words alone, and the list alone.
      a.did(() => a.store.revise(card, { body: `# Odile\n\n${name} again.\n`, meta: meta([name]), reason: "edit" } as never));
      a.did(() => a.store.revise(card, { body: `# Odile\n\n${name} once more.\n`, reason: "edit" } as never));
      a.did(() => a.store.revise(card, { meta: meta([name, "Ott"]), reason: "alias-op" } as never));
      await exchange(a, b);
      const sent = JSON.stringify(await log.read((await log.identity()).log, 0, 10_000));
      expect(new RegExp(`\\b${name}\\b`).test(sent)).toBe(false);
      expect(unlanded(b)).toEqual([]);
      expect(a.store.row(card)!.body).toContain(`${name} once more`);
      expect(b.store.row(card)!.body.trim()).toBe(left.trim());
    });
  }

  test("what a night made from a memory kept here and only waits to go is taken back when the rows are read", async () => {
    const a = await lived("a");
    a.store.fenceWith((folder) => folder === "/work/a");
    a.store.syncStep((t) => void t.turnOn());
    const kept = await save(a, { title: "Work", text: "The merger with Quillfeather closes in March." });
    const made = a.did(() => a.store.put({ type: "memory", kind: "fact", body: "Quillfeather is done by spring.", source: "authored", meta: { dream: "drm_eeeeeeeeeeee", mergedFrom: [kept] } } as never));
    expect(queueRows(a.store).left.filter((l) => l.id === made).map((l) => l.why)).toEqual(["made-from-what-stays"]);
    expect(JSON.stringify(a.store.syncRead((t) => t.unsent(10_000)))).not.toContain("Quillfeather");
  });

  test("a tag or a name that looks like a path is a word: its memory goes, by a first merge and by an ordinary save, and so does what is said of the tag", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    const first = await save(a, { title: "Night job", text: "The night job is started by hand on Fridays.", tags: ["/loop", "~/dotfiles"], people: ["/loopy"] });
    a.store.recordTagMerge("/loops", "/loop", "owner");
    a.store.setMeta(notSameKey("/loop", "~/dotfiles"), "1");
    for (const c of [a, b]) c.store.fenceWith(() => false);
    const [r] = await firstMerge(a, b);
    expect(r!.left.filter((l) => l.why.startsWith("must-not-travel"))).toEqual([]);
    const tags = (id: Ref): string[] => b.store.tagsOf(id).map((t) => t.tag).sort();
    expect(tags(first)).toEqual(["/loop", "~/dotfiles"]);
    expect(b.store.list({ type: "schema" }).map((id) => b.store.readProse(id).meta["name"])).toContain("/loopy");
    expect([b.store.tagMerges().map((m) => [m.alias, m.tag]), b.store.getMeta(notSameKey("/loop", "~/dotfiles"))]).toEqual([[["/loops", "/loop"]], "1"]);
    // With sync on, through the same tool and the same doors.
    const second = await save(a, { title: "Day job", text: "The day job starts by itself at nine.", tags: ["/watch", "C:\\tools"] });
    a.did(() => void [a.store.untagMemory(first, ["~/dotfiles"]), a.store.recordTagMerge("/watches", "/watch", "owner"), a.store.setMeta(notSameKey("/watch", "/loop"), "1")]);
    await exchange(a, b);
    expect([tags(first), tags(second)]).toEqual([["/loop"], a.store.tagsOf(second).map((t) => t.tag).sort()]);
    expect([tags(second).length, b.store.tagMerges().length, b.store.getMeta(notSameKey("/watch", "/loop"))]).toEqual([2, 2, "1"]);
    a.did(() => a.store.undoTagMerge("/loops"));
    await exchange(a, b);
    expect(b.store.tagMerges().map((m) => m.alias)).toEqual(["/watches"]);
    for (const c of [a, b]) expect([c.name, unlanded(c), refused(c)]).toEqual([c.name, [], []]);
  });

  test("saved before sync in a folder that is off or observed: never queued, at the start or after a reset", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    const SECRET = "Casimir is being let go at the end of the month.";
    const id = await save(a, { title: "Work", text: SECRET, people: ["Casimir"] });
    a.store.fenceWith((folder) => folder === "/work/a");
    b.store.fenceWith(() => false);
    expect(draftsOf(a.store, id, { computer: "cmp_invented" })).toEqual([]);
    await save(b, { title: "Walnuts", text: "Odile can't eat walnuts.", people: ["Odile"] });
    for (let i = 0; i < 2; i += 1) {
      const [r] = await firstMerge(a, b);
      if (i === 0) expect(r!.left.filter((l) => l.why !== "starter").map((l) => l.why).sort()).toEqual(["fenced", "named-by-what-stays"]);
      queueRows(a.store, { again: true });
      await exchange(a, b);
    }
    expect(b.store.row(id)).toBeUndefined();
    expect(JSON.stringify(picture(b))).not.toContain("Casimir");
    const entries = JSON.stringify(await log.read((await log.identity()).log, 0, 10_000));
    expect([entries.length > 2_000, entries.includes("Casimir")]).toEqual([true, false]);
  });

  test("no action's id can be guessed back to a path or to words, and asked again it is the same", async () => {
    const { createHash } = await import("node:crypto");
    const c = await lived("a");
    await whole(c);
    await c.server.call("self_page", {});
    await c.server.call("self_page", { body: "I keep the garden notes.", reason: "kept up" });
    c.store.setMeta("onboarding.answers", "Call me Ottoline.");
    c.store.recordTagMerge("boats", "boat", "owner");
    const read = (): string[] => readRows(c.store, { computer: "cmp_invented" }).drafts.map((d) => String(d.id));
    const ids = read();
    expect(read()).toEqual(ids);
    const said = ["/work/a", "github.com/someone/kiln", "boats", "boat", "boats\0boat", "onboarding.answers\0Call me Ottoline.", "Call me Ottoline.", ...everyWording(c)];
    for (const w of said) for (const how of ["hex", "base64url"] as const) {
      const h = createHash("sha256").update(w).digest(how).slice(0, 12);
      expect([w, ids.filter((id) => id.includes(h))]).toEqual([w, []]);
    }
    for (const k of ["_page_", "_setting_", "_tags_"]) expect([k, ids.some((id) => id.includes(k))]).toEqual([k, true]);
  });

  test("one store into another that syncs: the address made up for a folder is nowhere after, and no path is queued", async () => {
    const { computerOf, mergeStores } = await import("../src/core/sync/merge/stores.js");
    const [a, b] = [await lived("a"), await lived("b", NOON + HOUR)];
    await a.server.call("session_end", { handoff: "Next: test the draught; the collar is on." });
    await save(a, { title: "Collar size", text: "The flue collar is six inches across." });
    b.store.syncStep((t) => void t.turnOn());
    const r = mergeStores(a.store, b.store, { computer: computerOf(a.store), backup: () => true });
    expect([r.ok, b.store.list().some((id) => b.store.row(id)!.body.startsWith("Next: test the draught"))]).toEqual([true, true]);
    for (const c of [a, b]) {
      const all = c.store.syncRead((t) => t.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map(({ name }) => JSON.stringify(t.db.all(`SELECT * FROM "${name}"`))).join("\n"))!;
      expect([c.name, all.includes("same-person.invalid")]).toEqual([c.name, false]);
    }
    const queued = b.store.syncRead((t) => t.unsent(10_000))!.map((q) => q.action);
    // What came in is for its other computers too.
    expect(queued.filter((q) => q.includes("The flue collar is six inches across."))).toHaveLength(1);
    expect(queued.filter((q) => q.includes("/work/"))).toEqual([]);
  });

  test("a topic, a tag pair or a project known only from a folder kept here doesn't go; the same ones known elsewhere do", async () => {
    const c = await lived("a");
    const { store } = c;
    const put = (i: number, tags: string[], scope: string): Ref => {
      const id = store.put({ type: "memory", kind: "fact", title: `Note ${i}`, body: `An invented note, number ${i}.`, origin: { scope, session: `s${i}`, spanHash: null, ref: null }, salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0 } } as never);
      store.tagMemory(id, tags, "write");
      return id;
    };
    for (let i = 0; i < 14; i += 1) {
      c.now += 24 * HOUR;
      store.advanceClock(store.today());
      put(i, ["pottery", "potting"], "/work/kept");
    }
    put(20, ["sailing", "sails"], "/work/a");
    expect(c.server.counterpart.schemas.birthsFromTags(store.livedDay()).born.length).toBeGreaterThan(0);
    store.recordTagMerge("potting", "pottery", "owner");
    store.recordTagMerge("sails", "sailing", "owner");
    store.setMeta("schemas.tags.notSame.glazing|pottery", "1");
    store.setMeta("schemas.tags.notSame.rowing|sailing", "1");
    const project = (name: string, folder: string): Ref => {
      const id = store.put({ type: "schema", kind: "entity", title: name, body: `${name}: a project.`, subjectKind: "project", meta: { role: "entity", name, aliases: [] }, salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0 } } as never);
      store.setFolderProject(folder, id, "owner");
      store.syncStep((t) => t.setAddress(folder, `github.com/someone${folder}`, c.now));
      return id;
    };
    project("Hushwork", "/work/kept");
    project("Openwork", "/work/a");
    const fenced = (f: string): boolean => f === "/work/kept";
    store.fenceWith(fenced);
    const { drafts, left } = readRows(store, { computer: "cmp_invented", heldBack: (id) => store.heldBack(id), folderFenced: (f) => store.folderFenced(f) });
    const all = JSON.stringify(drafts);
    for (const no of ["pottery", "potting", "Hushwork", "work/kept"]) expect([no, all.includes(no)]).toEqual([no, false]);
    for (const yes of ["sails", "rowing|sailing", "Openwork", "github.com/someone/work/a"]) expect([yes, all.includes(yes)]).toEqual([yes, true]);
    expect([...new Set(left.map((l) => l.why))].filter((w) => w !== "starter").sort()).toEqual(["fenced", "named-by-what-stays", "tag-of-what-stays", "topic"]);
    for (const id of store.topicCards().values()) expect(draftsOf(store, id, { computer: "cmp_invented" })).toEqual([]);
    // A file the person makes of everything still has them.
    expect(JSON.stringify(readRows(store, { computer: "cmp_invented" }).drafts)).toContain("a topic");
  });

  test("an earlier wording that quoted a memory erased since isn't read out again: of a memory, a handoff or my page", async () => {
    const { sweepHeldRemovals } = await import("../src/adapters/cli/removal.js");
    const { holdForRemoval } = await import("../src/core/removal-hold.js");
    const KEY = "The spare greenhouse key is under the blue watering can by the door.";
    const c = await lived("a");
    const { store } = c;
    store.syncStep((t) => {
      t.turnOn();
      t.setAddress("/work/a", "github.com/someone/a", c.now);
    });
    const gone = await save(c, { text: KEY });
    const other = await save(c, { text: `Odile waters the seedlings. ${KEY}` });
    c.now += 1_000;
    store.revise(other, { body: "Odile waters the seedlings at seven.", reason: "said better" });
    const page = async (body: string): Promise<void> => {
      c.now += 1_000;
      await c.server.call("self_page", {});
      expect((await c.server.call("self_page", { body, reason: "kept up" })).structuredContent["stored"]).toBe(true);
    };
    await page(`I look after the garden notes. ${KEY}`);
    await page("I look after the garden notes, gladly.");
    await c.server.call("wake", {});
    await c.server.call("session_end", { handoff: `Next: pot the tomatoes. ${KEY}` });
    c.now += HOUR;
    await c.server.call("session_end", { handoff: "Next: pot the tomatoes." });
    const read = (): ReturnType<typeof readRows> => readRows(store, { computer: "cmp_invented", heldBack: (id) => store.heldBack(id), folderFenced: (f) => store.folderFenced(f) });
    const before = read().drafts;
    for (const kind of ["save", "page.write", "handoff.write"]) expect([kind, before.filter((d) => d.kind === kind && JSON.stringify(d).includes("blue watering can")).length > 0]).toEqual([kind, true]);

    expect(holdForRemoval(store, gone).ok).toBe(true);
    c.now += 25 * HOUR;
    sweepHeldRemovals(store, { now: c.now });
    expect(store.isErased(gone)).toBe(true);
    const { drafts, left } = read();
    expect(JSON.stringify(drafts)).not.toContain("blue watering can");
    expect(left.filter((l) => l.why === "quoted-an-erased-memory").map((l) => l.id)).toContain(other);
    const again = drafts.find((d) => d.kind === "save" && d.payload.memory.id === other);
    expect(again?.kind === "save" ? [again.payload.memory.body, again.payload.memory.origin.spanHash] : null).toEqual(["Odile waters the seedlings at seven.", null]);
    expect(drafts.flatMap((d) => (d.kind === "page.write" ? [[d.payload.body, d.payload.saw]] : []))).toEqual([["I look after the garden notes, gladly.", ""]]);
    expect(drafts.flatMap((d) => (d.kind === "handoff.write" ? [[d.payload.memory.body, d.payload.rewrite]] : []))).toEqual([["Next: pot the tomatoes.", null]]);
  });

  test("put together with the word index left for the end: stopped before that, the next ordinary open finds both sides'", async () => {
    const { computerOf, mergeStores } = await import("../src/core/sync/merge/stores.js");
    const { DATABASE_FILE, Store, vacuumInto } = await import("../src/core/store/index.js");
    const [a, b] = [await lived("a"), await lived("b", NOON + HOUR)];
    await save(a, { title: "Kiln flue", text: "The glaze kiln needs a new flue before the winter." });
    await save(b, { title: "Choir", text: "Choir practice moved to Thursdays at the library." });
    for (const c of [a, b]) {
      mkdirSync(join(root, `${c.name}2`));
      vacuumInto(join(c.dir, DATABASE_FILE), join(root, `${c.name}2`, DATABASE_FILE));
    }
    const later = (n: string): Computer["store"] => Store.open({ dir: join(root, n), indexLater: true });
    const [from, into] = [later("a2"), later("b2")];
    expect(mergeStores(from, into, { computer: computerOf(from), backup: () => true }).ok).toBe(true);
    from.close();
    into.close();
    const cache = openDb(join(root, "b2", "cache", "cache.sqlite"));
    expect(cache.get<{ n: number }>("SELECT COUNT(*) AS n FROM doc_lens")?.n).toBe(0);
    cache.close();
    const c = await computer(root, "b2", log, NOON + 2 * HOUR, { keep: true });
    open.push(c);
    const found = async (question: string): Promise<string> => JSON.stringify((await c.server.call("recall", { question })).structuredContent);
    expect(await found("glaze kiln flue")).toContain("needs a new flue");
    expect(await found("choir practice library")).toContain("moved to Thursdays");
  });

  test("nothing in a merge reads the word index: left for the end or not, every table comes out the same", async () => {
    const { computerOf, mergeStores } = await import("../src/core/sync/merge/stores.js");
    const { DATABASE_FILE, Store, vacuumInto } = await import("../src/core/store/index.js");
    const { laptop, phone } = await twoLives();
    const outcome = (n: string, indexLater: boolean): Record<string, unknown[]> => {
      const at = (c: Computer): Computer["store"] => {
        mkdirSync(join(root, `${c.name}-${n}`));
        vacuumInto(join(c.dir, DATABASE_FILE), join(root, `${c.name}-${n}`, DATABASE_FILE));
        return Store.open({ dir: join(root, `${c.name}-${n}`), indexLater, now: () => NOON + 5 * HOUR });
      };
      const [from, into] = [at(laptop), at(phone)];
      expect(mergeStores(from, into, { computer: computerOf(from), backup: () => true }).ok).toBe(true);
      from.close();
      into.close();
      const db = openDb(join(root, `phone-${n}`, DATABASE_FILE));
      const all: Record<string, unknown[]> = {};
      for (const { name } of db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")) all[name] = JSON.parse(JSON.stringify(db.all(`SELECT * FROM "${name}" WHERE ${name === "sync_state" ? "key NOT IN ('merge.secret', 'index.lastDoor')" : "1"} ORDER BY rowid`)).replace(/\.m[0-9a-f]{24}/g, "")) as unknown[];
      db.close();
      return all;
    };
    const [as, later] = [outcome("as", false), outcome("later", true)];
    for (const t of Object.keys(as)) if (t !== "events" && t !== "sqlite_sequence") expect({ [t]: later[t] }).toEqual({ [t]: as[t] });
    // The one line more: that the index was built at the open.
    const names = (x: Record<string, unknown[]>): string[] => (x["events"] as { name: string }[]).map((e) => e.name).filter((e) => !e.startsWith("store.index."));
    expect(names(later)).toEqual(names(as));
  });

  for (const when of ["a minute apart", "at one instant"])
    test(`two computers that began as copies of one store, each correcting it since, ${when}: no wording is lost`, async () => {
      const { computerOf, mergeStores } = await import("../src/core/sync/merge/stores.js");
      const { DATABASE_FILE, vacuumInto } = await import("../src/core/store/index.js");
      const end = async (c: Computer, handoff: string): Promise<void> => {
        const r = (await c.server.call("session_end", { handoff })).structuredContent;
        expect((r["handoff"] as { written: boolean }).written).toBe(true);
      };
      const a = await lived("a");
      const id = await save(a, { title: "Ferry bell", text: "The ferry bell was cast in spring." });
      await end(a, "Next: oil the winch on the slip before the season.");
      // The same folder on the other computer.
      mkdirSync(join(root, "other", "a"), { recursive: true });
      expect(vacuumInto(join(a.dir, DATABASE_FILE), join(root, "other", "a", DATABASE_FILE)).ok).toBe(true);
      const b = await computer(join(root, "other"), "a", log, a.now, { keep: true });
      open.push(b);
      const online = await lived("online", a.now);
      // The store as it was, first: then what each made of it.
      const bring = (from: Computer): void => {
        const r = mergeStores(from.store, online.store, { computer: computerOf(from.store), backup: () => true });
        expect(r.ok && r.aside).toEqual([]);
      };
      expect(computerOf(a.store)).toBe(computerOf(b.store));
      bring(a);
      a.now += 60_000;
      b.now = a.now + (when === "at one instant" ? 0 : 60_000);
      a.store.revise(id, { body: "The ferry bell was cast in autumn.", reason: "said better" });
      b.store.revise(id, { body: "The ferry bell was cast in winter.", reason: "said better" });
      const next = b.now + 1_000;
      for (const [c, text] of [[a, "Next: sell the winch on the slip before the season."], [b, "Next: paint the winch on the slip before the season."]] as const) {
        c.now = next;
        await end(c, text);
      }
      for (const c of [a, b, a, b]) {
        online.now = c.now + 1_000;
        bring(c);
      }
      const words = [...everyWording(online)];
      for (const w of ["spring", "autumn", "winter"]) expect([w, words.some((x) => x.includes(`cast in ${w}`))]).toEqual([w, true]);
      for (const w of ["sell", "paint"]) expect([w, words.some((x) => x.includes(`${w} the winch`))]).toEqual([w, true]);
    });

  test("arrives whole on a side that lived its own", async () => {
    const [a, b] = [await lived("a"), await lived("b", NOON + HOUR)];
    const { corrected, folded } = await whole(a);
    b.store.syncStep((t) => t.setAddress("/home/b/kiln", "github.com/someone/kiln", NOON));
    await save(b, { title: "Choir on Thursdays", text: "Choir practice moved to Thursdays at the old library." });
    await firstMerge(a, b);
    expect(unlanded(b)).toEqual([]);
    expect(refused(a)).toEqual([]);
    const { asWritten } = await import("../src/core/sync/as-written.js");
    const { plain } = await import("./sync-d-fixture.js");
    for (const id of a.store.list()) {
      const row = a.store.row(id)!;
      if (id === folded || row.source === "told") continue;
      const there = b.store.row(id);
      expect([id, row.title, there?.body]).toEqual([id, row.title, row.body]);
      expect([id, there!.archived, there!.archived_reason, there!.superseded_by]).toEqual([id, row.archived, row.archived_reason, row.superseded_by]);
      // A handoff's title and folder are each computer's own.
      if (!row.title!.startsWith("Handoff")) expect(plain(asWritten(b.store, id))).toEqual(plain(asWritten(a.store, id)));
      expect(b.store.versions(id).map((v) => v.body)).toEqual(a.store.versions(id).map((v) => v.body));
    }
    expect(b.store.row(corrected)!.archived).toBe(1);
    expect(b.store.contradictions({ limit: 9 }).map((x) => x.id).sort()).toEqual(a.store.contradictions({ limit: 9 }).map((x) => x.id).sort());
    const hand = a.store.list().find((id) => a.store.row(id)!.body === "Next: test the draught; the collar is on.")!;
    expect(b.store.earlierHandoffs(hand).map((e) => b.store.row(e.id)!.body)).toEqual(["Next: refit the flue collar, then test the draught."]);
    const was = picture(b);
    await firstMerge(a, b);
    expect(picture(b)).toEqual(was);
  });
});

describe("two counterparts", () => {
  test("that each had a page: the later stands on both, and the other is in its history", async () => {
    const [a, b] = [await lived("a"), await lived("b", NOON + HOUR)];
    const write = async (c: Computer, body: string): Promise<void> => {
      await c.server.call("self_page", {});
      const r = (await c.server.call("self_page", { body, reason: "kept up" })).structuredContent;
      expect([c.name, r["stored"]]).toEqual([c.name, true]);
    };
    await write(a, "I keep the garden notes.");
    await write(a, "I keep the garden notes, and the gate.");
    await write(b, "I keep the kitchen accounts.");
    await firstMerge(a, b);
    for (const c of [a, b]) {
      expect([c.name, unlanded(c)]).toEqual([c.name, []]);
      expect(c.server.counterpart.self.page()?.body).toBe("I keep the kitchen accounts.");
      const history = c.server.counterpart.self.pageVersions().map((v) => v.body);
      expect(history).toContain("I keep the garden notes, and the gate.");
      expect(history).toContain("I keep the garden notes.");
    }
    const was = [a, b].map(picture);
    await firstMerge(a, b);
    expect([a, b].map(picture)).toEqual(was);
  });

  test("that each had a night on one date: both nights and both reflections are on both, and a second merge adds none", async () => {
    const [a, b] = [await lived("a"), await lived("b", NOON + HOUR)];
    for (const c of [a, b]) {
      const id = await save(c, { title: `The heron of ${c.name}`, text: `A heron nests by the mill pond near ${c.name}.` });
      const [dream, reflection] = [`drm_${c.name.repeat(12)}`, `rfl_${c.name.repeat(12)}`];
      c.store.openDream({ id: dream, day: c.store.livedDay(), date: "2026-12-01", shown: [id] });
      c.store.updateDream(dream, { state: "journaled", title: `A night of ${c.name}`, journal: `The pond was still, over at ${c.name}.` });
      c.store.openReflection({ id: reflection, dreamId: dream, day: c.store.livedDay(), date: "2026-12-01", questions: ["What stayed?"], shown: [id] });
      c.store.updateReflection(reflection, { state: "reflected", entry: `The stillness of ${c.name} stayed.` });
    }
    await firstMerge(a, b);
    const nights = (c: Computer): unknown => [
      c.store.dreams({ limit: 9 }).map((d) => [d.date, d.title, d.journal]).sort(),
      c.store.reflections({ limit: 9 }).map((r) => [r.date, r.dream_id, r.entry]).sort(),
    ];
    const both = [
      ["a", "b"].map((n) => ["2026-12-01", `A night of ${n}`, `The pond was still, over at ${n}.`]),
      ["a", "b"].map((n) => ["2026-12-01", `drm_${n.repeat(12)}`, `The stillness of ${n} stayed.`]),
    ];
    for (const c of [a, b]) expect([c.name, unlanded(c), nights(c)]).toEqual([c.name, [], both]);
    await firstMerge(a, b);
    for (const c of [a, b]) expect(nights(c)).toEqual(both);
  });

});

describe("the copy from before", () => {
  test("is made once, before anything arrives; when it can't be, nothing of sync has changed", async () => {
    const { copyFirst } = await import("../src/core/sync/merge/first.js");
    const { snapshot } = await import("../src/adapters/cli/snapshot.js");
    const c = await lived("laptop");
    expect(copyFirst(c.store, () => "nowhere")).toEqual({ is: "empty" });
    const id = await save(c, { title: "The garden gate", text: "The garden gate sticks when it rains." });
    const before = picture(c);
    expect(copyFirst(c.store, () => null)).toEqual({ is: "failed" });
    expect(copyFirst(c.store, () => { throw new Error("full"); })).toEqual({ is: "failed" });
    expect(picture(c)).toEqual(before);
    const target = join(root, "snapshots", "before");
    const copy = (): string | null => (snapshot(c.store, target).ok ? target : null);
    expect(copyFirst(c.store, copy)).toMatchObject({ is: "made", where: target });
    await save(c, { title: "The gate again", text: "The gate was planed and no longer sticks." });
    expect(copyFirst(c.store, () => { throw new Error("asked twice"); })).toMatchObject({ is: "had", where: target });
    const { Store } = await import("../src/core/store/index.js");
    const back = Store.open({ dir: target, observer: true });
    try {
      expect(back.list({ type: "memory" })).toEqual([id]);
    } finally {
      back.close();
    }
  });
});

describe("a long history", () => {
  test("too big for one entry goes in several, and every version arrives once", async () => {
    const [a, b] = [await lived("a"), await lived("b", NOON + HOUR)];
    const id = await save(a, { title: "The garden plan", text: "Plan 0: nothing is planted in the garden yet." });
    for (let i = 1; i <= 7; i += 1) {
      a.now += HOUR;
      a.store.revise(id, { body: `Plan ${String(i)}. ${"Beans along the south wall, then peas. ".repeat(6_000)}`, reason: "corrected" });
    }
    const words = a.store.versions(id).map((v) => v.body);
    await firstMerge(a, b);
    const sizes = a.store.syncRead((t) => readRows(a.store, { computer: t.computer()! }).drafts.filter((d) => JSON.stringify(d.payload).includes(id)).map((d) => [isLaterPart(d.id!), Buffer.byteLength(JSON.stringify(d))] as const))!;
    expect(sizes.length).toBeGreaterThan(1);
    expect(sizes.map(([later]) => later)).toEqual(sizes.map((_, i) => i > 0));
    expect(Math.max(...sizes.map(([, n]) => n))).toBeLessThan(1024 * 1024);
    expect(unlanded(b)).toEqual([]);
    expect(b.store.row(id)!.body).toBe(a.store.row(id)!.body);
    expect(b.store.versions(id).map((v) => v.body)).toEqual(words);
  }, 30_000);
});

describe("cards there is one of", () => {
  test("both sides' words about the person, about me and about one name are kept", async () => {
    const [a, b] = [await lived("a"), await lived("b", NOON + HOUR)];
    const made = [a, b].map((c, i) => {
      const said = ["Keeps bees and hates the telephone.", "Sings alto, and is never late."][i]!;
      const core = c.server.counterpart.self.ensureIdentityCore({ name: "Odile Marchetti", aliases: [["Odie"], ["Marchetti"]][i]! }).id!;
      c.now += HOUR;
      c.store.revise(core, { body: said, reason: "corrected" });
      const me = c.store.ensureSelfSubject();
      c.now += HOUR;
      c.store.revise(me, { body: `Me, as ${c.name} knew me.`, reason: "corrected" });
      const name = c.store.put({ type: "schema", kind: "entity" as never, title: "Bram", body: `Bram, as ${c.name} knew him.`, meta: { role: "entity", name: "Bram", aliases: [] }, subjectKind: "person" });
      return { core, me, name };
    });
    await firstMerge(a, b);
    for (const c of [a, b]) {
      expect(unlanded(c)).toEqual([]);
      const has = everyWording(c);
      for (const w of ["Keeps bees and hates the telephone.", "Sings alto, and is never late.", "Me, as a knew me.", "Me, as b knew me.", "Bram, as a knew him.", "Bram, as b knew him."]) expect([c.name, w, has.has(w)]).toEqual([c.name, w, true]);
      for (const k of ["core", "me", "name"] as const) {
        const live = made.map((m) => m[k]).filter((id) => c.store.row(id)?.archived === 0);
        expect([c.name, k, live.length]).toEqual([c.name, k, 1]);
        // The later-written stands on both.
        expect(c.store.row(live[0]!)!.body).toContain(k === "core" ? "Sings alto" : "b knew");
      }
      expect(clashes(c).filter((w) => w === "two-cards")).toHaveLength(3);
      const core = made.map((m) => m.core).find((id) => c.store.row(id)?.archived === 0)!;
      expect(c.store.readProse(core).meta["aliases"]).toEqual(expect.arrayContaining(["Odie", "Marchetti"]));
    }
  });
});

describe("one memory both stores already had", () => {
  async function shared(): Promise<{ a: Computer; b: Computer; id: Ref }> {
    const [a, b] = [await lived("a"), await lived("b", NOON + HOUR)];
    const id = await save(a, { title: "Roof", text: "The roofer comes in March." });
    await firstMerge(a, b);
    for (const c of [a, b]) c.store.syncStep((t) => t.turnOff());
    return { a, b, id };
  }
  test("corrected on one side: the correction stands on both", async () => {
    const { a, b, id } = await shared();
    b.now += HOUR;
    b.store.revise(id, { body: "The roofer comes in April.", reason: "corrected" });
    await firstMerge(a, b);
    for (const c of [a, b]) {
      expect(c.store.row(id)!.body).toBe("The roofer comes in April.");
      expect(c.store.versions(id).map((v) => v.body)).toEqual(["The roofer comes in March."]);
      expect(clashes(c)).toEqual([]);
    }
  });
  test("corrected on both: the later stands on both, the other is a version, and the pair is noted", async () => {
    const { a, b, id } = await shared();
    a.now = b.now + HOUR;
    a.store.revise(id, { body: "The roofer comes in May.", reason: "corrected" });
    b.now += 3 * HOUR;
    b.store.revise(id, { body: "The roofer comes in April.", reason: "corrected" });
    await firstMerge(a, b);
    for (const c of [a, b]) {
      expect(c.store.row(id)!.body).toBe("The roofer comes in April.");
      expect(new Set(c.store.versions(id).map((v) => v.body))).toEqual(new Set(["The roofer comes in March.", "The roofer comes in May."]));
      expect(clashes(c)).toEqual(["two-corrections"]);
    }
  });
});

describe("what was deleted", () => {
  const FACT = "Odile is moving to the coast in the spring.";
  /** Through the memory server: shown, then deleted. */
  async function remove(c: Computer, id: Ref): Promise<void> {
    c.now += 1_000;
    await c.server.call("recall", { handle: id });
    const r = (await c.server.call("remember", { remove: { id } })).structuredContent;
    if (c.store.holdState(id) === null) throw new Error(JSON.stringify(r));
  }
  const recalled = async (c: Computer): Promise<string> => JSON.stringify((await c.server.call("recall", { question: "Is Odile moving to the coast in the spring?" })).structuredContent);

  test("doesn't come back from the other side: on hold, and saved there on its own in the same words", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    const mine = await save(a, { title: "Odile's move", text: FACT });
    const theirs = await save(b, { title: "Odile and the coast", text: FACT });
    const other = await save(b, { title: "Odile's bread", text: "Odile bakes rye bread on Sundays." });
    a.now += HOUR;
    await remove(a, mine);
    const heldAt = a.store.holdState(mine)!.at;
    await firstMerge(a, b);
    for (const c of [a, b]) {
      // What the other telling says beside those words waits for an undo.
      expect([c.name, unlanded(c), refused(c)]).toEqual([c.name, c === a ? [["save", "waiting", "on-a-delete"]] : [], []]);
      expect([c.name, liveSaying(c, FACT)]).toEqual([c.name, []]);
      expect(await recalled(c)).not.toContain("moving to the coast");
      expect(c.store.row(other)?.archived).toBe(0);
    }
    // By the first ask's clock: the merge buys it no second day.
    expect(b.store.holdState(theirs)?.at).toBe(heldAt);
  });

  test("a copy the other side's night had joined to its own goes too", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    const mine = await save(a, { title: "Odile's move", text: FACT });
    const theirs = await save(b, { title: "Odile and the coast", text: FACT });
    const copy = b.store.put({ type: "memory", kind: "semantic", title: "Odile, again", body: FACT, salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0 } } as never);
    b.store.setMeta(`sleep.merged.${copy}`, JSON.stringify({ originalId: theirs, reason: "identical-content-hash", day: 1 }));
    b.store.archive(copy, "merged");
    a.now += HOUR;
    await remove(a, mine);
    await firstMerge(a, b);
    for (const id of [theirs, copy]) expect([id === copy, b.store.deniedIds().includes(id)]).toEqual([id === copy, true]);
  });

  test("an undo inside the day brings back both", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    const mine = await save(a, { title: "Odile's move", text: FACT });
    const theirs = await save(b, { title: "Odile and the coast", text: FACT });
    a.now += HOUR;
    await remove(a, mine);
    await firstMerge(a, b);
    a.now += HOUR;
    await a.server.call("remember", { remove: { id: mine, undo: true } });
    const { settleDeletes } = await import("../src/core/sync/deletes.js");
    await a.send();
    settleDeletes(a.store);
    await exchange(a, b);
    expect(a.store.holdState(mine)).toBeNull();
    expect(b.store.holdState(theirs)).toBeNull();
    for (const c of [a, b]) expect([c.name, liveSaying(c, FACT).length]).toEqual([c.name, 1]);
  });

  test("one already erased stays erased, and its id is barred on the other side", async () => {
    const { sweepHeldRemovals } = await import("../src/adapters/cli/removal.js");
    const [a, b] = [await lived("a"), await lived("b")];
    const id = await save(a, { title: "Odile's move", text: FACT });
    await firstMerge(a, b);
    for (const c of [a, b]) c.store.syncStep((t) => t.turnOff());
    a.now += HOUR;
    await remove(a, id);
    a.now += 25 * HOUR;
    sweepHeldRemovals(a.store, { now: a.now });
    expect(a.store.row(id)?.body ?? "").toBe("");
    b.now = a.now;
    await firstMerge(a, b);
    await firstMerge(b, a);
    for (const c of [a, b]) {
      expect([c.name, liveSaying(c, FACT)]).toEqual([c.name, []]);
      expect(await recalled(c)).not.toContain("moving to the coast");
    }
  });

  test("the same thing told again after the delete is a new memory, and stays", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    const mine = await save(a, { title: "Odile's move", text: FACT });
    await remove(a, mine);
    b.now = a.now + HOUR;
    const again = await save(b, { title: "Odile's move after all", text: FACT });
    await firstMerge(a, b);
    for (const c of [a, b]) expect([c.name, liveSaying(c, FACT)]).toEqual([c.name, [again]]);
  });
});

describe("what a settle did to the older memory is done once where both arrive", () => {
  const SAID = ["The ferry to the island leaves at nine.", "The ferry to the island leaves at ten.", "The ferry to the island leaves at noon."];
  const ferries = async (c: Computer): Promise<[Ref, Ref, Ref]> => {
    const ids: Ref[] = [];
    for (const text of SAID) ids.push(await save(c, { text }));
    return ids as [Ref, Ref, Ref];
  };
  const changed = (c: Computer, holds: Ref, over: Ref): string => {
    const r = c.did(() => supersede(c.store, { holds, over, how: "changed", source: "settle", actor: "owner" }));
    if (!r.ok) throw new Error(r.reason);
    return r.pair;
  };
  const back = (c: Computer, pair: string): void => expect(c.did(() => undo(c.store, { pair, actor: "owner" })).ok).toBe(true);
  const fades = (c: Computer, ids: readonly Ref[]): number[] => ids.map((id) => c.store.row(id)!.fade);

  test("an ordinary first merge: as weak as on the one that settled it, and as strong again on both once it is taken back", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    const [nine, ten] = await ferries(a);
    const pair = changed(a, ten, nine);
    expect(fades(a, [nine, ten])).toEqual([0.5, 1]);
    await firstMerge(a, b);
    expect(fades(b, [nine, ten])).toEqual([0.5, 1]);
    back(a, pair);
    await exchange(a, b);
    for (const c of [a, b]) expect([c.name, ...fades(c, [nine, ten])]).toEqual([c.name, 1, 1]);
  });

  test("two settles over one memory, one of them taken back, before the merge and after it", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    const [nine, ten, noon] = await ferries(a);
    const first = changed(a, ten, nine);
    const second = changed(a, noon, nine);
    expect(fades(a, [nine])).toEqual([0.25]);
    await firstMerge(a, b);
    expect(fades(b, [nine])).toEqual([0.25]);
    back(a, first);
    await exchange(a, b);
    expect([fades(a, [nine]), fades(b, [nine])]).toEqual([[0.5], [0.5]]);
    const c = await lived("c");
    await firstMerge(b, c);
    await exchange(a, b, c);
    expect(fades(c, [nine])).toEqual([0.5]);
    back(a, second);
    await exchange(a, b, c);
    for (const x of [a, b, c]) expect([x.name, ...fades(x, [nine])]).toEqual([x.name, 1]);
  });

  test("time and use after the settle stand on top of it", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    const [nine, ten] = await ferries(a);
    changed(a, ten, nine);
    for (const d of [3, 9]) {
      a.now = NOON + d * 24 * HOUR;
      const row = a.store.row(nine)!;
      a.did(() => a.store.updatePhysics(nine, { uses: row.uses + 1, reinforcedDays: row.reinforced_days + 1, lastUsedDay: a.store.livedDay() }));
    }
    b.now = a.now;
    await firstMerge(a, b);
    const of = (c: Computer): unknown => ((r) => [r.fade, r.uses, r.reinforced_days])(c.store.row(nine)!);
    expect(of(b)).toEqual(of(a));
  });

  test("the newer one stays on its computer: no settle is sent, and the older goes as weak as it is", async () => {
    const a = await lived("a");
    const [nine, ten] = await ferries(a);
    changed(a, ten, nine);
    const { drafts } = readRows(a.store, { computer: "cmp_invented", heldBack: (id) => (id === ten ? "fenced" : null) });
    expect(drafts.filter((d) => d.kind === "settle")).toEqual([]);
    const saved = drafts.find((d) => d.kind === "save" && (d.payload as { memory: { id: Ref } }).memory.id === nine);
    expect((saved?.payload as { strength: { fade: number } }).strength.fade).toBe(0.5);
  });

  test("days it was used on, told again to one that comes late, are counted once; a tag too", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    const [nine] = await ferries(a);
    a.did(() => a.store.tagMemory(nine, ["harbour"], "author"));
    await firstMerge(a, b);
    for (const d of [1, 2, 4]) {
      for (const c of [a, b]) c.now = NOON + d * 24 * HOUR;
      a.did(() => a.store.creditMark({ memoryId: nine, date: new Date(a.now).toISOString().slice(0, 10), tier: "referenced", at: a.now, computer: a.store.syncRead((t) => t.computer())!, session: null, cued: false }));
      await exchange(a, b);
    }
    const c = await lived("c", a.now);
    await firstMerge(a, c);
    const of = (x: Computer): unknown => ((r) => [r.uses, r.reinforced_days, x.store.tagsOf(nine).length, x.store.returnsOf(nine).length])(x.store.row(nine)!);
    expect(of(c)).toEqual(of(a));
  });
});

describe("a delete as the rows tell it", () => {
  const SAID = "Odile is moving to the coast in the spring.";
  const holdsOf = (c: Computer) => readRows(c.store, { computer: "cmp_invented" }).drafts.flatMap((d) => (d.kind === "hold" ? [d.payload as { id: Ref; heldAt: number; with: Ref | null }] : []));

  test("taken back, it goes again under another id, once: a computer that had erased it has something to fetch", async () => {
    const { releaseHold } = await import("../src/core/removal-hold.js");
    const { sweepHeldRemovals } = await import("../src/adapters/cli/removal.js");
    const [a, b] = [await lived("a"), await lived("b")];
    const id = await save(a, { title: "Odile's move", text: SAID });
    await firstMerge(a, b);
    const saves = (): string[] => readRows(a.store, { computer: "cmp_invented" }).drafts.filter((d) => d.kind === "save").map((d) => d.id as string);
    const was = saves();
    expect(queueRows(a.store).queued).toBe(0);
    a.now += HOUR;
    a.did(() => holdForRemoval(a.store, id));
    const [hold] = holdsOf(a);
    await exchange(a, b);
    a.now += HOUR;
    // Taken back with sync off, so that only the rows can tell it.
    a.store.syncStep((t) => t.turnOff());
    expect(releaseHold(a.store, id).ok).toBe(true);
    expect(saves()).not.toEqual(was);
    expect(saves()[0]!.endsWith(`_u${String(hold!.heldAt)}`)).toBe(true);
    a.store.syncStep((t) => t.turnOn());
    expect(queueRows(a.store).queued).toBeGreaterThan(0);
    expect(queueRows(a.store).queued).toBe(0);
    await a.send();
    // There it is erased alone, before it hears of the undo, which reached the account in time: it couldn't reach the account for two weeks.
    b.now = a.now + LONG_ALONE;
    sweepHeldRemovals(b.store, { now: b.now });
    expect(b.store.isErased(id)).toBe(true);
    await exchange(b, a);
    // That undo says the memory is to be fetched again (`deletes.ts`), and the log has an entry to fetch.
    const page = await log.read((await log.identity()).log, 0, 100);
    const has = page.ok ? page.entries.flatMap((e) => ((e.action as AnyAction | null)?.kind === "save" ? [(e.action as AnyAction).id] : [])) : [];
    expect(has).toHaveLength(2);
    expect(a.store.row(id)?.body).toBe(SAID);
  });

  test("two deletes of one memory that both stand are both told, and one that went with another says which", async () => {
    const [a, b, c] = [await lived("a"), await lived("b"), await lived("c")];
    const first = await save(a, { title: "Odile's move", text: SAID });
    // Saved in another folder too, and joined to it by the night.
    const there = openServer({ dir: a.dir, session: "sess_a2", scope: "/work/elsewhere", storeNow: () => a.now, timeZone: "UTC" });
    const copy = String((await there.call("remember", { text: SAID })).structuredContent["id"]);
    there.counterpart.close();
    a.now += 26 * HOUR;
    await runOnce({ config: { dataDir: a.dir, injectionBudgetBytes: 9000, snapshots: { daily: false } }, embedder: null, build: null, now: () => a.now } as Parameters<typeof runOnce>[0]);
    const [main, other] = [first, copy].sort((x, y) => a.store.row(x)!.archived - a.store.row(y)!.archived) as [Ref, Ref];
    expect([main === other, a.store.row(other)!.archived]).toEqual([false, 1]);
    const id = main;
    b.now = a.now;
    await firstMerge(a, b);
    a.now += HOUR;
    a.did(() => holdForRemoval(a.store, id));
    b.now = a.now + HOUR;
    b.did(() => holdForRemoval(b.store, id));
    await exchange(a, b);
    for (const x of [a, b]) {
      const told = holdsOf(x);
      expect(new Set(told.filter((h) => h.id === id).map((h) => h.heldAt)).size).toBe(2);
      expect(told.filter((h) => h.id === other).every((h) => h.with === id)).toBe(true);
    }
    c.now = b.now;
    await firstMerge(a, c);
    await exchange(a, b, c);
    for (const x of [a, b, c]) expect([x.name, liveSaying(x, SAID), ...[id, other].map((i) => x.store.holdState(i) !== null)]).toEqual([x.name, [], true, true]);
  });
});

test("a project joined to the home folder: nothing sent says that folder's own name, on a new card or one named so before", async () => {
  const { joinProject } = await import("../src/core/counterpart-projects.js");
  const prior = process.env["HOME"];
  const home = join(root, "zzaccount");
  process.env["HOME"] = home;
  try {
    for (const named of ["now", "before"]) {
      const c = await lived(named);
      await save(c, { text: "The kiln shelf goes on the left." });
      const r = joinProject(c.store, { folder: join(home, "kiln"), project: home, by: "owner" });
      if (!r.ok) throw new Error(r.reason);
      expect(r.project.name).toBe("Home");
      if (named === "before") c.store.revise(r.project.id, { title: "zzaccount", body: "zzaccount: a project.", meta: { ...c.store.readProse(r.project.id).meta, name: "zzaccount" }, reason: "edit" });
      await exchangeable(c);
      const sent = c.store.syncRead((t) => t.db.all<{ kind: string; action: string }>("SELECT kind, action FROM sync_queue"))!;
      expect(sent.length).toBeGreaterThan(0);
      expect(sent.filter((x) => x.action.includes("zzaccount")).map((x) => x.kind)).toEqual([]);
      expect(sent.some((x) => x.kind === "card.save" && x.action.includes(r.project.id))).toBe(named === "now");
    }
  } finally {
    if (prior === undefined) delete process.env["HOME"];
    else process.env["HOME"] = prior;
  }
});
/** Sync turned on as the command does it, and everything there queued; then something done to every card. */
async function exchangeable(c: Computer): Promise<void> {
  const { switchOn } = await import("../src/core/sync/merge/queue.js");
  switchOn(c.store);
  queueRows(c.store);
  for (const id of c.store.list({ type: "schema" })) if (/"role":"entity"/.test(c.store.row(id)!.meta)) c.did(() => c.store.revise(id, { meta: { ...c.store.readProse(id).meta, aliases: ["the shed"] }, reason: "alias-op" }));
}

describe("what comes for a memory that is on a delete here", () => {
  const OLD = "The ferry to the island leaves at nine.";
  const NEW = "The ferry to the island leaves at ten, since the summer.";
  /** Both have it and sync. The laptop, offline with sync off, changes it; the desk deletes it; then the laptop is back. */
  async function apart(change: (a: Computer, id: Ref) => void): Promise<{ a: Computer; b: Computer; id: Ref }> {
    const [a, b] = [await lived("a"), await lived("b")];
    const id = await save(a, { title: "Ferry", text: OLD, tags: ["island"] });
    await firstMerge(a, b);
    a.store.syncStep((t) => t.turnOff());
    a.now += HOUR;
    change(a, id);
    b.now = a.now + HOUR;
    b.did(() => holdForRemoval(b.store, id));
    await b.send();
    a.now = b.now;
    a.store.syncStep((t) => t.turnOn());
    queueRows(a.store);
    await a.send();
    await exchange(b, a);
    return { a, b, id };
  }
  const takeBack = async (b: Computer, a: Computer, id: Ref): Promise<void> => {
    const { releaseHold } = await import("../src/core/removal-hold.js");
    b.now += HOUR;
    a.now = b.now;
    releaseHold(b.store, id);
    await exchange(b, a);
    // The round's own steps: the account took the undo in time, so it counts; then what waited is looked at.
    settleDeletes(b.store);
    await exchange(b, a);
    await exchange(b, a);
  };

  const felt = { whose: "owner", core: "happy", emotion: "relieved", strength: 0.6, carriedBy: "an hour more" };
  const CHANGES: [string, (a: Computer, id: Ref) => void, (c: Computer, id: Ref) => unknown, unknown][] = [
    ["a correction", (a, id) => void a.store.revise(id, { body: NEW, reason: "corrected" }), (c, id) => [c.store.row(id)?.body, c.store.versions(id).map((v) => v.body)], [NEW, [OLD]]],
    ["a feeling", (a, id) => void a.store.addFeelings(id, [felt] as never), (c, id) => c.store.feelingsFor(id).map((f) => f.emotion), ["relieved"]],
    ["a tag", (a, id) => void a.store.tagMemory(id, ["summer"], "author"), (c, id) => c.store.tagsOf(id).map((t) => t.tag).sort(), ["island", "summer"]],
    ["a reminder", (a, id) => void a.store.revise(id, { eventDate: "2026-12-20", reason: "reminder" }), (c, id) => c.store.row(id)?.event_date, "2026-12-20"],
  ];
  for (const [what, change, read, want] of CHANGES) {
    test(`${what} waits, and lands when the delete is taken back`, async () => {
      const { a, b, id } = await apart(change);
      expect(b.store.holdState(id)).not.toBeNull();
      expect(unlanded(b)).toEqual([["save", "waiting", "on-a-delete"]]);
      await takeBack(b, a, id);
      for (const c of [a, b]) expect([c.name, c.store.holdState(id), unlanded(c), read(c, id)]).toEqual([c.name, null, [], want]);
    });
  }

  test("a replacement that names it waits, and lands after it", async () => {
    const { a, b, id } = await apart((c, old) => {
      c.store.revise(old, { body: NEW, reason: "corrected" });
      const by = c.store.put({ type: "memory", kind: "fact", title: "The ferry stopped", body: "There is no ferry to the island any more.", source: "authored" } as never) as unknown as Ref;
      c.store.supersedeInto(old, by, "supersede");
    });
    await takeBack(b, a, id);
    for (const c of [a, b]) expect([c.name, unlanded(c), c.store.row(id)?.body, c.store.row(id)?.superseded_by === null, clashes(c).filter((w) => w !== "undo.done")]).toEqual([c.name, [], NEW, false, []]);
  });

  test("erased: what waited goes with it, and none of its words is left", async () => {
    const { sweepHeldRemovals } = await import("../src/adapters/cli/removal.js");
    const { b, id } = await apart((a, x) => void a.store.revise(x, { body: NEW, reason: "corrected" }));
    b.now += LONG_ALONE;
    sweepHeldRemovals(b.store, { now: b.now });
    await b.receive();
    expect(b.store.isErased(id)).toBe(true);
    const all = b.store.syncRead((t) => ["sync_aside", "sync_queue", "memories", "versions"].map((x) => JSON.stringify(t.db.all(`SELECT * FROM ${x}`))).join("\n"))!;
    for (const w of [OLD, NEW]) expect(all).not.toContain(w);
    expect((b.store.syncRead((t) => t.waiting()) ?? []).map((r) => r.reason)).toEqual([]);
    // Why it didn't land is still said, without its words.
    expect(b.store.syncRead((t) => t.db.all<{ outcome: string }>("SELECT outcome FROM sync_applied WHERE action_id LIKE 'mrg_%' AND outcome NOT IN ('own', 'applied', 'already', 'row')").map((r) => r.outcome))).toEqual(["blank"]);
  });

  test("a card on a delete: another name and wording for it wait, and land with the undo", async () => {
    const [a, b] = [await lived("a"), await lived("b")];
    await save(a, { title: "Flue", text: "Odile fixed the flue.", people: ["Odile"] });
    await firstMerge(a, b);
    const card = a.store.list({ type: "schema" }).find((id) => a.store.row(id)!.title === "Odile")!;
    a.store.syncStep((t) => t.turnOff());
    a.now += HOUR;
    a.store.revise(card, { body: "# Odile\n\nMends kilns.\n", meta: { ...a.store.readProse(card).meta, aliases: ["Odie"] }, reason: "edit" } as never);
    b.now = a.now + HOUR;
    b.did(() => holdForRemoval(b.store, card));
    await b.send();
    a.now = b.now;
    a.store.syncStep((t) => t.turnOn());
    queueRows(a.store);
    await a.send();
    await exchange(b, a);
    expect(unlanded(b)).toEqual([["card.save", "waiting", "on-a-delete"]]);
    await takeBack(b, a, card);
    for (const c of [a, b]) expect([c.name, unlanded(c), c.store.row(card)?.body, c.store.readProse(card).meta["aliases"]]).toEqual([c.name, [], "# Odile\n\nMends kilns.\n", ["Odie"]]);
  });

  for (const ends of ["undone", "erased"] as const)
    test(`the same words under another id, ${ends}: ${ends === "undone" ? "joined, with its own tag" : "no word or tag of either is left"}`, async () => {
      const { sweepHeldRemovals } = await import("../src/adapters/cli/removal.js");
      const [a, b] = [await lived("a"), await lived("b")];
      const mine = await save(a, { title: "The boat", text: OLD, tags: ["timetable"] });
      b.now = a.now + HOUR;
      const id = await save(b, { title: "Ferry", text: OLD, tags: ["island"] });
      b.store.syncStep((t) => void t.turnOn());
      queueRows(b.store);
      b.now += HOUR;
      b.did(() => holdForRemoval(b.store, id));
      a.now = b.now;
      await firstMerge(a, b);
      expect(a.store.holdState(mine)).not.toBeNull();
      if (ends === "undone") {
        await takeBack(b, a, id);
        expect([b.store.holdState(id), unlanded(b), b.store.tagsOf(id).map((t) => t.tag).sort()]).toEqual([null, [], ["island", "timetable"]]);
        expect([a.store.holdState(mine), unlanded(a), a.store.row(mine)?.body]).toEqual([null, [], OLD]);
        return;
      }
      const left = (c: Computer): string => c.store.syncRead((t) => ["sync_aside", "sync_queue", "memories", "versions"].map((x) => JSON.stringify(t.db.all(`SELECT * FROM ${x}`))).join("\n"))!;
      const clean = (c: Computer): void => { for (const w of [OLD, "The boat", "timetable"]) expect([c.name, w, left(c).includes(w)]).toEqual([c.name, w, false]); };
      b.now += LONG_ALONE;
      a.now = b.now;
      sweepHeldRemovals(b.store, { now: b.now });
      expect(b.store.isErased(id)).toBe(true);
      clean(b);
      sweepHeldRemovals(a.store, { now: a.now });
      for (let i = 0; i < 2; i += 1) await exchange(b, a);
      for (const c of [a, b]) {
        clean(c);
        expect([c.name, unlanded(c)]).toEqual([c.name, []]);
      }
    });
});
