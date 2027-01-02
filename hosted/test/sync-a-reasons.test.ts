/**
 * A REASON CAN SAY WHAT A MEMORY SAID. An erase takes every text somebody wrote that hangs on the memory: out of the
 * account's log, the online memory and each computer, as plain bytes, by `complete` (`core/sync/kinds.ts#wrote`). The real
 * log over a real store, the memory server's own delete, the real sweep. Invented words only. Hermetic.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { sweepHeldRemovals } from "../../src/adapters/cli/removal.js";
import { finishDeletes, settleDeletes } from "../../src/core/sync/deletes.js";
import { Store } from "../../src/core/store/index.js";
import { KINDS, NO_LONGER_KEPT, needsOf, wordsOf } from "../../src/core/sync/kinds.js";
import { newActionId } from "../../src/core/sync/record.js";
import { ENTRY_FORMAT } from "../../src/core/sync/types.js";
import type { ActionKind, AnyAction, Payloads, Ref } from "../../src/core/sync/types.js";
import { computer } from "../../test/sync-d-fixture.js";
import type { Computer } from "../../test/sync-d-fixture.js";
import { settle } from "../src/sync-copy.js";
import { StoreLog } from "../src/sync-log.js";
import { tempRoot } from "./helpers.js";
import { HOUR, asWritten, hold } from "./sync-b-kit.js";

const DAY = 24 * HOUR;
const MARK = "saffron kettle";
const WHY = "Because the Saffron Kettle was lent to nobody.";

interface World {
  readonly root: string;
  readonly online: Store;
  readonly log: StoreLog;
  add(name: string): Promise<Computer>;
  pass(ms: number): void;
  rounds(...cs: Computer[]): Promise<void>;
  inLog(): Promise<readonly string[]>;
}
async function world(run: (w: World) => Promise<void>): Promise<void> {
  const { root, remove } = tempRoot("sync-a-reasons");
  const prior = process.env["COUNTERPARTS_DATA_DIR"];
  process.env["COUNTERPARTS_DATA_DIR"] = join(root, "never");
  let now = Date.UTC(2026, 11, 1, 12);
  const open: Computer[] = [];
  const online = Store.open({ dir: join(root, "online"), snapshotsDir: join(root, "snaps"), now: () => now, timeZone: "UTC" });
  const log = new StoreLog(online);
  const turn = async (): Promise<void> => {
    await settle(online);
    sweepHeldRemovals(online, { now });
    await settle(online);
  };
  try {
    await run({
      root, online, log,
      add: async (name) => {
        assert.ok(log.register({ computer: `cmp_${name}`, name, level: 1 }) !== null);
        const c = await computer(root, name, log, now);
        open.push(c);
        return c;
      },
      pass: (ms) => {
        now += ms;
        for (const c of open) c.now = now;
      },
      rounds: async (...cs) => {
        for (const c of [...cs, ...cs, ...cs]) {
          await c.receive();
          // It has read some and not all, so its words aren't emptied for having been read: only an erase takes them here.
          log.seen(`cmp_${c.name}`, 1);
          sweepHeldRemovals(c.store, { now: c.now });
          for (let k = 0; k < 2; k += 1) {
            c.store.syncStep((t) => t.db.run("UPDATE sync_queue SET tried_at = ?, tries = tries + 1 WHERE state = 'queued'", c.now));
            await c.send();
            await turn();
            settleDeletes(c.store);
          }
          await finishDeletes(c.store, log);
          await c.receive();
        }
      },
      inLog: async () => {
        const out: string[] = [];
        for (let after = 0; ; ) {
          const p = await log.read((await log.identity()).log, after);
          assert.ok(p.ok);
          out.push(...p.entries.filter((e) => JSON.stringify(e).toLowerCase().includes(MARK)).map((e) => (e.action as AnyAction).kind));
          if (!p.more) return out;
          after = p.through;
        }
      },
    });
  } finally {
    for (const c of open) c.server.counterpart.close();
    online.close();
    if (prior === undefined) delete process.env["COUNTERPARTS_DATA_DIR"];
    else process.env["COUNTERPARTS_DATA_DIR"] = prior;
    remove();
  }
}
const holding = (dir: string): string[] =>
  (readdirSync(dir, { recursive: true }) as string[]).filter((f) => statSync(join(dir, f)).isFile() && readFileSync(join(dir, f)).toString("latin1").toLowerCase().includes(MARK));
const save = async (c: Computer, text: string): Promise<Ref> => String((await c.remember({ text }))["id"]);
async function removeIt(c: Computer, id: Ref): Promise<void> {
  await c.server.call("recall", { ids: [id] });
  const r = (await c.server.call("remember", { remove: { id } })).structuredContent?.["remove"] as Record<string, unknown>;
  assert.equal(r["ok"], true, JSON.stringify(r));
}

describe("a reason goes with the memory it hangs on", () => {
  const did: Record<string, { readonly act: (s: Store, x: Ref, y: Ref) => void; readonly kinds: readonly string[]; readonly y: "live" | "away" }> = {
    "why it was put away": { act: (s, x) => s.archive(x, WHY), kinds: ["archive"], y: "live" },
    "why it changed": { act: (s, x) => void s.revise(x, { body: "The kettle hangs by the stove.", reason: WHY }), kinds: ["revise"], y: "live" },
    "why it gave way to another": { act: (s, x, y) => s.supersedeInto(x, y, WHY), kinds: ["supersede"], y: "live" },
    "why another gave way to it": { act: (s, x, y) => s.supersedeInto(y, x, WHY), kinds: ["supersede"], y: "away" },
    "why another that gave way to it is back": { act: (s, x, y) => (s.supersedeInto(y, x, WHY), void s.restoreSuperseded(y, WHY)), kinds: ["supersede", "supersede.undo"], y: "live" },
    "why it is back": { act: (s, x, y) => (s.supersedeInto(x, y, WHY), void s.restoreSuperseded(x, WHY)), kinds: ["supersede", "supersede.undo"], y: "live" },
  };
  // No reason, and the same fault: what was last said of a tag is kept under the tag's own name.
  did["a tag it was given, and one taken off it"] = { act: (s, x) => (s.tagMemory(x, [MARK, `${MARK} lid`], "owner"), void s.untagMemory(x, [`${MARK} lid`])), kinds: ["mark.tags"], y: "live" };
  for (const [name, d] of Object.entries(did))
    test(`${name}: nowhere as plain bytes once the erase says complete, and the other memory stays as it was`, () =>
      world(async (w) => {
        const [a, b] = [await w.add("laptop"), await w.add("desk")];
        const x = await save(a, "The kettle hangs on the left hook.");
        const y = await save(a, "Tomas keeps the oars in the long shed.");
        await w.rounds(a, b);
        a.did(() => d.act(a.store, x, y));
        await w.rounds(a, b);
        assert.deepEqual([...new Set(await w.inLog())].sort(), [...d.kinds].sort());
        assert.ok(holding(b.dir).length > 0, "the other computer has it too");
        await removeIt(a, x);
        await w.rounds(a, b);
        w.pass(DAY + HOUR);
        await w.rounds(a, b);
        assert.deepEqual(await w.inLog(), []);
        for (const [who, s] of [["online", w.online], ["laptop", a.store], ["desk", b.store]] as const) {
          assert.ok(s.removalRecord(x).some((r) => r.stage === "complete"), `${who}: complete`);
          assert.deepEqual([who, holding(s.dir)], [who, []]);
          assert.equal(s.row(y)?.archived, d.y === "live" ? 0 : 1, who);
        }
        const c = await w.add("attic");
        await w.rounds(c);
        // What put it away is told to a new computer too, without the one that is erased (CONTRACT, "What stands").
        assert.equal(c.store.row(y)?.archived, d.y === "live" ? 0 : 1, "attic");
        assert.deepEqual(holding(c.dir), []);
      }));

  test("one that was away sends its reason after the erase: the act is taken, and the reason isn't", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const x = await save(a, "The kettle hangs on the left hook.");
      const y = await save(a, "Tomas keeps the oars in the long shed.");
      await w.rounds(a, b);
      await removeIt(a, x);
      await w.rounds(a);
      w.pass(DAY + HOUR);
      await w.rounds(a);
      assert.equal(w.online.isErased(x), true);
      const late: AnyAction = entry("supersede.undo", { old: y, by: x, reason: WHY });
      const got = await w.log.append((await w.log.identity()).log, [late]);
      assert.ok(got.ok && got.receipts[0]?.state === "accepted", JSON.stringify(got));
      assert.deepEqual(await w.inLog(), []);
      await w.rounds(a, b);
      assert.deepEqual([holding(w.online.dir), holding(a.dir), holding(b.dir)], [[], [], []]);
    }));
});

const entry = <K extends ActionKind>(kind: K, payload: Payloads[K]): AnyAction => ({ id: newActionId(), computer: "cmp_laptop", at: Date.UTC(2026, 11, 1), format: ENTRY_FORMAT, kind, needs: needsOf(kind, payload), words: wordsOf(kind, payload), payload });

/**
 * EVERY KIND, with somebody's words in each field that can hold some, and the memory in each place that can name one: a
 * kind of its own doesn't compile here without a line. `null`: it names no memory, or its text is never about the one it
 * names, and why is said.
 */
const X = "mem_kettle";
const Y = "mem_oars";
const of = (id: string): ReturnType<typeof asWritten> => ({ ...asWritten(id, WHY), title: WHY });
const feeling = { id: "fel_a", whose: "self", core: "sad", emotion: "sad", otherWord: WHY, strength: 1, valence: null, beneath: null, carriedBy: WHY, source: null, model: null, at: 1, recordedLater: null };
const SAID = {
  save: [{ memory: of(X) }, { memory: of(Y), names: [X] }],
  "journal.append": [{ id: X, added: WHY, before: "", meta: {}, model: null }],
  same: null, // ids
  revise: [{ id: X, saw: "", body: WHY, model: null, reason: WHY }],
  supersede: [{ old: X, by: Y, saw: "", reason: WHY }, { old: Y, by: X, saw: "", reason: WHY }],
  "supersede.undo": [{ old: X, by: Y, reason: WHY }, { old: Y, by: X, reason: WHY }, { old: X, by: null, reason: WHY }],
  archive: [{ id: X, reason: WHY }],
  flag: null, // ids, and a code for who found it
  settle: [{ pair: "ctr_a", a: X, b: Y, how: "changed", holds: Y, over: X, actor: "owner", why: WHY, archived: false }, { pair: "ctr_a", a: Y, b: X, how: "changed", holds: Y, over: X, actor: "owner", why: WHY, archived: false }],
  "settle.undo": [{ pair: "ctr_a", a: X, b: Y, actor: "owner", why: WHY }, { pair: "ctr_a", a: Y, b: X, actor: "owner", why: WHY }],
  hold: null, release: null, erase: null, "delete.found": null, // ids and moments
  "handoff.write": [{ memory: of(X), project: "git:a/b", session: null, rewrite: null }, { memory: of(Y), project: "git:a/b", session: null, rewrite: { saw: "", earlier: of(X) } }],
  "handoff.retire": [{ id: X, project: "git:a/b", reason: WHY }],
  "remind.move": [{ id: X, from: null, to: null, successor: null, meta: { note: WHY } }, { id: Y, from: null, to: null, successor: X, meta: { note: WHY } }],
  "remind.done": [{ id: X, meta: { note: WHY } }],
  "remind.told": null, // a day and a code
  "page.write": null, // names none: searched by its words (`quoted.ts`)
  "card.save": [{ memory: of(X), name: WHY, aliases: [WHY] }, { memory: of(Y), names: [X], name: WHY, aliases: [WHY] }],
  "card.revise": [{ id: X, saw: "", body: WHY, aliases: [WHY], model: null, reason: WHY }],
  support: null, // ids and codes
  "mark.about": [{ id: X, about: "self", by: "owner", why: WHY }],
  "mark.tags": [{ id: X, added: [{ tag: WHY, via: "owner" }], removed: [WHY] }],
  "mark.feelings": [{ id: X, feelings: [feeling] }],
  "mark.traits": [{ id: X, traits: [{ id: "trt_a", axis: "a", toward: "b", strength: 1, carriedBy: WHY, source: null, model: null, at: 1 }] }],
  "mark.core": [{ id: X, action: "promoted", reason: WHY, actor: "owner" }],
  "tag.merge": null, // two tags, which are nobody's memory alone
  use: null, // a day and a code
  "project.join": null, // a git address, and the card of the project
  night: [{ id: "drm_a", date: "2026-12-01", startedAt: 1, finishedAt: 2, title: WHY, journal: WHY, shown: [X], model: null, steps: 0 }],
  reflection: [{ shown: [X] }, { cites: [X] }, { shareCites: [X] }, { entryId: X }].map((on) => ({ id: "rfl_a", dream: null, date: null, startedAt: 1, finishedAt: 2, questions: [WHY], shown: [], entry: WHY, entryId: null, cites: [], share: WHY, shareCites: [], shareState: "none", model: null, ...on })),
  "night.undone": null, // a night and its date
  setting: null, // a switch of the store's
} as unknown as { readonly [K in ActionKind]: readonly Payloads[K][] | null };

describe("every kind of entry, with somebody's words in each place for some", () => {
  for (const [kind, all] of Object.entries(SAID) as [ActionKind, readonly Payloads[ActionKind][] | null][])
    for (const [i, payload] of (all ?? []).entries())
      test(`${kind}${i === 0 ? "" : ` (${String(i + 1)})`}: the log has none of them after the erase`, () =>
        world(async (w) => {
          await w.add("laptop");
          const id = (await w.log.identity()).log;
          const own = entry(kind, payload);
          const sent = await w.log.append(id, [own, hold(X, w.online.now())]);
          assert.ok(sent.ok && sent.receipts.every((r) => r.state === "accepted"), JSON.stringify(sent));
          assert.deepEqual(await w.inLog(), [kind]);
          await w.log.append(id, [entry("erase", { id: X, heldAt: w.online.now() })]);
          assert.deepEqual(await w.inLog(), []);
          // What it does to another memory it still does.
          const left = await w.log.read(id, 0);
          const now = left.ok ? (left.entries[0]?.action as AnyAction).payload : null;
          if (kind.startsWith("supersede") && (payload as { old: Ref }).old === Y) assert.deepEqual(now, { ...payload, reason: NO_LONGER_KEPT });
          // And an answer about the two still stands, without its reason (2027-01-02).
          else if (kind.startsWith("settle")) assert.deepEqual(now, { ...payload, why: null });
          else assert.equal(now, null);
        }));
  test("those that can hold somebody's words and are named here as having none are the ones that name no memory", () => {
    const none = (Object.keys(SAID) as ActionKind[]).filter((k) => SAID[k] === null);
    assert.deepEqual(none.filter((k) => KINDS[k].wrote !== "none"), ["page.write", "setting"]);
  });
});
