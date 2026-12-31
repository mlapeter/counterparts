/**
 * PERSON CARDS AND THE DELETE HOLD, on hosted (2026-12-31, the push that brought
 * person cards to the hosted line). Cards are off for a hosted store and nothing
 * here turns them on for anybody: the test sets the store's switch by hand, so
 * that the day they are on, a delete from chat is known to reach them.
 *
 * Over the real `/mcp`: `remember` (a memory about a named person; one saved as
 * a fact for her card), `wake` (her card at a chat's start), `recall`,
 * `delete_memory` and its undo. The night's own fact is written through the
 * cards child's door on the tenant's store, as a nightly run would. The erase
 * is the app's timer on an injected clock.
 *
 * What it holds: a memory deleted in chat is not on the card (a fact, a note or
 * a best memory); a card fact written from it is hidden with it, at a chat's
 * start, by id and by its words; the next night isn't shown the memory and
 * can't write a fact from it; an undo brings both back; and after the erase
 * neither the memory's words nor the fact's are left in the store's files.
 *
 * Hermetic: a temp data root, removed after. No network, no bucket, no live
 * store. Every name and word is made up.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { McpServer } from "../../src/adapters/mcp/index.js";
import { CARDS_SHOW_KEY, readPersonCard, setCardsWriting } from "../../src/core/person-card.js";
import type { PersonCard } from "../../src/core/person-card.js";
import { REMOVAL_HOLD_MS } from "../../src/core/store/index.js";
import { localDate } from "../../src/core/time.js";
import { tempRoot, tool } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";

type Json = Record<string, unknown>;
const TICK_MS = 20;

const BAKERY = "Orsolya kneads the rye at the Quillfeather bakery before dawn.";
const BICYCLE = "Orsolya rides a mustard-yellow bicycle with a wicker basket.";
const FACT = "Works at the Quillfeather bakery.";
const OWN_FACT = "Orsolya keeps bees on the allotment roof.";
const CHOIR = "Orsolya sings alto in the Thursday choir at the old customs house.";
const CHOIR_FACT = "Sings alto in the Thursday choir.";

async function until(cond: () => boolean | Promise<boolean>, what: string, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await cond())) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((res) => setTimeout(res, 10));
  }
}

test("a memory deleted in chat leaves the person's card, takes the fact written from it, and both are erased together", async () => {
  const tmp = tempRoot("cards-hold");
  const clock = { at: Date.now() };
  const r = await rig(tmp.root, { now: () => clock.at, finishEveryMs: TICK_MS });
  try {
    // The app's timers: the one that erases a hold once its 24 hours are up.
    await r.app.start();
    const me = await connect(r, { email: "pim@example.com" });
    // `tool`, so a question's answer (sent in the text alone) is read too.
    const call = (name: string, args: Json = {}): Promise<Json> => tool(`${r.origin}/mcp`, name, args, bearer(me.access));
    const tenantsDir = join(tmp.root, "data", "tenants");
    const storeId = r.app.accounts.person(r.app.accounts.sessionPerson(me.browser.jar.get("cp_session|/")!.v)!)!.storeId!;
    const inside = <T>(fn: (s: McpServer) => T | Promise<T>): Promise<T> =>
      (r.app as unknown as { tenants: { withTenant: (id: string, o: object, f: (t: unknown, s: McpServer) => Promise<T>) => Promise<T> } }).tenants.withTenant(storeId, {}, async (_t, s) => fn(s));
    const card = (id: string): Promise<PersonCard | null> => inside((s) => readPersonCard(s.counterpart.store, id));
    const onCard = async (id: string): Promise<string> => JSON.stringify(await card(id));
    const denied = (id: string): Promise<boolean> => inside((s) => s.counterpart.store.deniedIds().includes(id));
    /** Every byte the store keeps on disk, as text: the database and whatever sits beside it. */
    const onDisk = (): string => {
      const out: string[] = [];
      const walk = (dir: string): void => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          if (e.isDirectory()) walk(join(dir, e.name));
          else out.push(readFileSync(join(dir, e.name)).toString("latin1"));
        }
      };
      walk(tenantsDir);
      return out.join("\n");
    };

    const session = String((await call("wake"))["session"]);
    // Both switches, as a local memory moved in with them on would bring them: written, and shown at a chat's start.
    await inside((s) => {
      setCardsWriting(s.counterpart.store, "on");
      s.counterpart.store.setMeta(CARDS_SHOW_KEY, "named-and-start");
    });
    /** One run of the night's cards child, as a nightly run would serve it: what it is shown, and what its answer wrote. */
    const cardsNight = (run: string, answer: (read: string) => Json): Promise<{ read: string; wrote: Json }> =>
      inside(async (s) => {
        const host = s as unknown as { scope: string; registryDir: string };
        const child = new McpServer({ counterpart: s.counterpart, session: `s-${run}`, scope: host.scope, registryDir: host.registryDir, env: { COUNTERPARTS_NIGHT_CHILD: "cards", COUNTERPARTS_NIGHT_RUN: run } });
        const read = String((await child.call("dream", { session: `s-${run}`, phase: "cards" })).structuredContent["read"]);
        return { read, wrote: (await child.call("dream", { session: `s-${run}`, phase: "cards", ...answer(read) })).structuredContent };
      });
    /** The start of a new chat, over the door, on a briefing composed now. */
    const wakeNow = async (): Promise<string> => {
      await inside((s) => {
        s.counterpart.rebrief({ budgetBytes: 9000, at: localDate(Date.now(), s.counterpart.store.zone()) });
        (s.counterpart as unknown as { reportedBudget: number | null }).reportedBudget = null;
      });
      return String((await call("wake"))["wake"]);
    };
    /** A facts question's whole answer, but for the line that offers a delete's undo (it names what was deleted, as ever). */
    const ask = async (question: string): Promise<string> => {
      const { heldForRemoval: _undoLine, ...found } = await call("recall", { session, question, mode: "facts" });
      return JSON.stringify(found);
    };
    // The question leaves the bakery's name out: a chat's own question is kept as search words for its session.
    const WHERE = "where does Orsolya work, which bakery?";

    // Two memories that name her, over the door: each gives her a record.
    const bakery = await call("remember", { session, text: BAKERY, saidBy: "owner", people: ["Orsolya"] });
    const bicycle = await call("remember", { session, text: BICYCLE, saidBy: "owner", people: ["Orsolya"] });
    assert.equal(bakery["stored"], true, JSON.stringify(bakery));
    const src = String(bakery["id"]);
    const other = String(bicycle["id"]);
    assert.deepEqual(bakery["people"], [{ name: "Orsolya", record: "new" }]);
    const person = await inside((s) => s.counterpart.store.subjectLinksOf(src).find((l) => l.via === "named")?.subjectId ?? "");
    assert.match(person, /^sch_/);

    // The night's fact, written from the bakery memory, and a best memory.
    const first = await cardsNight("nrn_cards_hold_1", () => ({ people: [{ id: person, kind: "person", facts: [{ text: FACT, from: [src] }], best: [other] }] }));
    assert.ok(first.read.includes("Quillfeather"), first.read);
    const written = first.wrote;
    assert.equal(written["facts"], 1, JSON.stringify(written));
    const before = await card(person);
    assert.deepEqual(before?.facts.map((f) => f.text), [FACT]);
    assert.deepEqual(before?.best.map((b) => b.id), [other]);
    const fact = before?.facts[0]?.id as string;

    // And one the counterpart writes on her card itself, in the chat.
    const own = await call("remember", { session, kind: "person", text: OWN_FACT, saidBy: "owner", people: ["Orsolya"] });
    assert.deepEqual(own["card"], { onCard: true, person: "Orsolya" }, JSON.stringify(own));
    const ownId = String(own["id"]);
    assert.deepEqual((await card(person))?.facts.map((f) => f.text).sort(), [OWN_FACT, FACT].sort());

    // Before the delete, both doors show it: the start of a chat gives her card, and a question finds the memory.
    const start = await wakeNow();
    assert.ok(start.includes("People close by, from memory") && start.includes("Works at the Quillfeather bakery"), start);
    assert.ok((await ask(WHERE)).includes("Quillfeather"));

    // DELETED IN CHAT: the source of the night's fact.
    await call("recall", { session, ids: [src, other, ownId] });
    const held = await call("delete_memory", { session, id: src });
    assert.equal(held["reason"], "held", JSON.stringify(held));
    assert.equal(await denied(src), true);
    assert.equal(await denied(fact), true, "the fact written from it is held with it");
    const after = await onCard(person);
    assert.ok(!after.includes("Quillfeather") && !after.includes(src) && !after.includes(fact), after);
    // Not by id, not by its words, not in the list of what waits (the memory is, the fact is its echo). The one
    // place its words still show is the line that offers the undo, which names the memory deleted, as ever.
    const byId = await call("recall", { session, ids: [fact] });
    assert.equal(byId["reason"], "handle-unknown", JSON.stringify(byId));
    assert.deepEqual(byId["memories"], []);
    const found = await ask(WHERE);
    assert.ok(!found.includes("Quillfeather") && !found.includes(fact), found);
    // Nor at the start of a new chat: neither the memory nor her card's fact.
    const startAfter = await wakeNow();
    assert.ok(!startAfter.includes("Quillfeather"), startAfter);
    // NOT A SOURCE: the next night reads what is new about her and isn't shown the deleted memory; an answer that
    // cites it all the same has that fact refused, and the one from the new memory is written. (Checked on the
    // memories the ask shows whole; its list of the facts already on the card is not checked here.)
    const choir = String((await call("remember", { session, text: CHOIR, saidBy: "owner", people: ["Orsolya"] }))["id"]);
    const second = await cardsNight("nrn_cards_hold_2", () => ({
      people: [{ id: person, kind: "person", facts: [{ text: "Bakes at the Quillfeather before dawn.", from: [src] }, { text: CHOIR_FACT, from: [choir] }] }],
    }));
    const shown = second.read.slice(second.read.indexOf("Memories, whole"));
    assert.ok(shown.includes("Thursday choir") && !shown.includes("Quillfeather") && !shown.includes(src), second.read);
    assert.equal(second.wrote["facts"], 1, JSON.stringify(second.wrote));
    assert.ok((second.wrote["refused"] as string[]).some((why) => why.includes(src)), JSON.stringify(second.wrote));
    assert.deepEqual((await card(person))?.facts.map((f) => f.text).sort(), [OWN_FACT, CHOIR_FACT].sort());
    const waiting = await call("recall", { session, handle: "deleted" });
    assert.deepEqual((waiting["items"] as Json[]).map((i) => i["id"]), [src]);

    // The one chosen as a best memory, and the fact the chat wrote: each gone from the card while held.
    assert.equal((await call("delete_memory", { session, id: other }))["reason"], "held");
    assert.equal((await call("delete_memory", { session, id: ownId }))["reason"], "held");
    const bare = await onCard(person);
    for (const gone of ["Quillfeather", "mustard", "bees", src, other, ownId, fact]) assert.ok(!bare.includes(gone), `${gone} in ${bare}`);

    // UNDONE: the memory and its fact are back, as they were.
    for (const id of [src, other, ownId]) assert.equal((await call("delete_memory", { session, id, undo: true }))["reason"], "released");
    assert.equal(await denied(fact), false);
    assert.ok((await ask(WHERE)).includes("Quillfeather"));
    assert.ok((await wakeNow()).includes("Works at the Quillfeather bakery"));
    const back = await card(person);
    assert.deepEqual(back?.facts.map((f) => f.text).sort(), [OWN_FACT, CHOIR_FACT, FACT].sort());
    assert.deepEqual(back?.best.map((b) => b.id), [other]);

    // DELETED AGAIN, and the 24 hours pass on the injected clock: the timer erases the memory and its fact.
    assert.equal((await call("delete_memory", { session, id: src }))["reason"], "held");
    assert.equal((await call("delete_memory", { session, id: ownId }))["reason"], "held");
    clock.at += REMOVAL_HOLD_MS + 60_000;
    const complete = (id: string): Promise<boolean> => inside((s) => s.counterpart.store.removalRecord(id).some((x) => x.stage === "complete"));
    await until(async () => (await complete(src)) && (await complete(ownId)), "the timer's erase");
    await until(() => complete(fact), "the fact's erase");
    assert.equal(await inside((s) => s.counterpart.store.row(fact)?.body), "");
    assert.deepEqual((await card(person))?.facts.map((f) => f.text), [CHOIR_FACT]);
    const record = await inside((s) => JSON.stringify([...s.counterpart.store.metaWithPrefix("person.card.")]));
    for (const id of [src, fact, ownId]) assert.ok(!record.includes(id), `${id} still in a card's record: ${record}`);
    const disk = onDisk().toLowerCase();
    for (const words of ["quillfeather", "allotment"]) assert.ok(!disk.includes(words), `"${words}" is still in the store's files`);
    // What was not deleted is still hers.
    assert.ok(disk.includes("mustard-yellow"));
  } finally {
    await r.close();
    tmp.remove();
  }
});
