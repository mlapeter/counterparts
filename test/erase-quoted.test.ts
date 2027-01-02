/**
 * WHICH NIGHTS LOSE THEIR WORDS WITH A MEMORY (2027-01-01). A dream that was
 * shown the memory or changed it always does; one that only reads like it goes
 * by `core/likeness.ts`, asked here through the erase itself. No dream below was
 * shown the memory: it is saved after they began.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { CUT_MARK } from "../src/core/cut-night.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { REMOVAL_HOLD_MS, drain } from "../src/core/store/index.js";
import type { Steps } from "../src/core/store/index.js";
import { chaseRemoved, readNights } from "../src/core/store/owner-op-seam.js";
import { sweepSteps } from "../src/adapters/cli/removal.js";

let dir: string;
let c: Counterpart;
let day = 12;
const at = (): number => Date.UTC(2026, 7, day, 12);
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-erase-quoted-"));
  day = 12;
  c = Counterpart.open({ dir, identity: { name: "Mike" }, now: at, timeZone: "UTC" });
  for (let d = 1; d <= 12; d += 1) c.store.advanceClock(`2026-08-${String(d).padStart(2, "0")}`);
  for (const body of ["The kiln must cool for two hours.", "Batch jobs share a disk with the backups.", "The ferry leaves at seven on Fridays."]) put(body);
});
afterEach(() => {
  c.close();
  rmSync(dir, { recursive: true, force: true });
});

function put(body: string, title?: string): string {
  const born = c.store.livedDay();
  return c.store.put({ type: "memory", kind: "fact", body, ...(title === undefined ? {} : { title }), salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: born, lastUsedDay: born } });
}
/** A night of its own, each on the next day. */
function dreamt(text: string): () => string | null {
  day += 1;
  c.store.advanceClock(`2026-08-${String(day)}`);
  for (const what of ["kiln", "ferry", "backup"]) put(`The ${what} was checked on day ${String(day)}.`);
  const session = `s-${String(Math.random())}`;
  const begun = c.dreams.begin({ session });
  if (!begun.ok) throw new Error(begun.reason);
  c.dreams.journal({ dream: begun.bundle.dream, session, title: "A night", text });
  return () => c.store.dream(begun.bundle.dream)?.journal ?? null;
}
function erase(id: string): void {
  for (const stage of ["requested", "dark"] as const) c.store.appendRemovalRecord({ memoryId: id, stage, actor: "owner", reason: "test" });
  chaseRemoved(c.store, id);
}

test("a night that quotes it loses the sentence, one that shares a phrase several other memories have keeps them", () => {
  const quoted = dreamt("Rain on glass. I heard that Ottilie sold her wedding ring to pay the vet, and a door shut.");
  const changed = dreamt("In the dream Ottilie has sold the wedding ring to pay for the vet, only I was told.");
  const everyday = dreamt("At the end of the day I had to carry the whole crate alone.");
  for (const what of ["soup", "silence", "the radio"]) put(`At the end of the day I like ${what}. At the end of the day I had it again.`);
  const id = put("Ottilie sold her wedding ring to pay the vet and told only me. At the end of the day I like to say nothing.");
  erase(id);
  expect(quoted()).toBe(`Rain on glass.\n\n${CUT_MARK}`);
  expect(changed()).toContain("redacted"); // one sentence is all it had
  expect(everyday()).toContain("the whole crate");
});

test("a title that several other memories have too is everybody's; one that is this memory's own is not", () => {
  const gate = dreamt("We walked past the garden gate and the swifts were out.");
  const job = dreamt("It was all about Tamsin's job, and the oven was cold.");
  for (const body of ["The garden gate needs paint.", "Someone left the garden gate open.", "The garden gate squeaks in the wind."]) put(body);
  erase(put("Jory broke the latch and blamed the boy next door.", "The garden gate"));
  erase(put("She was let go by the bakery.", "Tamsin's job"));
  expect(gate()).toContain("swifts");
  expect(job()).toContain("redacted");
});

test("the same title among two others is still found, and erasing them one by one leaves no night with it", () => {
  const gate = dreamt("We walked past the garden gate and the swifts were out.");
  const ids = ["It needs paint.", "It was left open.", "It squeaks.", "Jory broke it."].map((body) => put(body, "The garden gate"));
  erase(ids[0] as string);
  expect(gate()).toContain("swifts");
  erase(ids[1] as string);
  expect(gate()).toContain("redacted");
});

/** The erase a server does, in as many pieces as there can be. */
function sweep(id: string): Steps<unknown> {
  (c.store as unknown as { pieceMs: number }).pieceMs = 0;
  if (!holdForRemoval(c.store, id).ok) throw new Error(`not held: ${id}`);
  return sweepSteps(c.store, { now: at() + REMOVAL_HOLD_MS + 60_000 });
}
/** How often the whole store is read for a phrase, and how often of those inside a write, where everybody waits. */
function readings(): { all: number; inWrite: number } {
  const n = { all: 0, inWrite: 0 };
  const db = c.store["ops"];
  const { all, transaction } = { all: db.all.bind(db), transaction: db.transaction.bind(db) };
  let depth = 0;
  Object.assign(db, {
    transaction: (fn: () => unknown) => transaction(() => {
      depth += 1;
      try {
        return fn();
      } finally {
        depth -= 1;
      }
    }),
    all: (sql: string, ...args: never[]) => {
      if (sql.includes("body LIKE ? OR title LIKE ?")) {
        n.all += 1;
        if (depth > 0) n.inWrite += 1;
      }
      return all(sql, ...args);
    },
  });
  return n;
}
const chased = (id: string): boolean => c.store.removalRecord(id).some((r) => r.stage === "chased");

test("an erase in pieces reads the store for a phrase before its write, one reading to a piece, and finds the same", () => {
  const quoted = dreamt("Rain on glass. I heard that Ottilie sold her wedding ring to pay the vet, and a door shut.");
  const everyday = dreamt("At the end of the day I had to carry the whole crate alone.");
  const unlike = dreamt("The lake froze and somebody skated to the far side with a lantern.");
  for (const what of ["soup", "silence", "the radio"]) put(`At the end of the day I like ${what}. At the end of the day I had it again.`);
  // A second phrase three others have, and those read for the first don't.
  const wished = dreamt("It would be nice if somebody could mend the swing.");
  for (const what of ["sweep", "sing", "stay"]) put(`It would be nice if somebody could ${what}.`);
  const id = put("Ottilie sold her wedding ring to pay the vet and told only me. At the end of the day I like to say nothing. It would be nice if somebody could call her.");
  const n = readings();
  const steps = sweep(id);
  for (let before = 0; !chased(id); before = n.all) {
    steps.next();
    expect(n.all - before).toBeLessThanOrEqual(1);
  }
  expect(n.all).toBeGreaterThan(1);
  expect(n.inWrite).toBe(0);
  while (steps.next().done !== true);
  expect(quoted()).toBe(`Rain on glass.\n\n${CUT_MARK}`);
  expect(everyday()).toContain("the whole crate");
  expect(wished()).toContain("the swing");
  expect(unlike()).toContain("lantern");
});

test("a night written while the erase was asking about the others loses the words too", () => {
  const early = dreamt("The lake froze and somebody skated to the far side with a lantern.");
  const id = put("Ottilie sold her wedding ring to pay the vet and told only me.");
  const steps = sweep(id);
  for (let i = 0; i < 400 && !c.store.removalRecord(id).some((r) => r.stage === "requested"); i += 1) steps.next();
  for (let i = 0; i < 6; i += 1) steps.next();
  expect(chased(id)).toBe(false);
  const late = dreamt("Rain on glass. I heard that Ottilie sold her wedding ring to pay the vet, and a door shut.");
  while (steps.next().done !== true);
  expect(late()).toBe(`Rain on glass.\n\n${CUT_MARK}`);
  expect(early()).toContain("lantern");
});

test("two erased at once do not each count the other among those who say it too", () => {
  const gate = dreamt("We walked past the garden gate and the swifts were out.");
  const [a, b] = ["It needs paint.", "It was left open.", "It squeaks.", "Jory broke it."].map((body) => put(body, "The garden gate")) as [string, string];
  const n = readings();
  const steps = sweep(a);
  while (n.all === 0) steps.next();
  expect(chased(a)).toBe(false);
  erase(b);
  expect(gate()).toContain("swifts");
  while (steps.next().done !== true);
  expect(gate()).toContain("redacted");
});

test("two memories erased together from one night: the second is asked about the night as the first left it, before the write", () => {
  const night = dreamt("There was rain on the glass and a lamp. Ottilie sold her wedding ring to pay the vet. Jory painted the old garden gate green again. A door shut.");
  const ids = [put("Ottilie sold her wedding ring to pay the vet and told only me."), put("Jory painted the old garden gate green again before the party.")];
  const read = drain(readNights(c.store, ids));
  const n = readings();
  for (const id of ids) {
    for (const stage of ["requested", "dark"] as const) c.store.appendRemovalRecord({ memoryId: id, stage, actor: "owner", reason: "test" });
    chaseRemoved(c.store, id, "owner", [], undefined, read);
  }
  expect(n.all).toBe(0);
  expect(night()).toBe(`There was rain on the glass and a lamp. A door shut.\n\n${CUT_MARK}`);
});

test("what is left of a night is worked out before the write, and only looked up in it; a night changed since is cut anew", () => {
  const text = "There was rain on the glass and a lamp. Ottilie sold her wedding ring to pay the vet. A door shut.";
  const same = dreamt(text);
  const changed = dreamt(`${text} And the kettle sang.`);
  const id = put("Ottilie sold her wedding ring to pay the vet and told only me.");
  const read = drain(readNights(c.store, [id]));
  const cuts = read.of.get(id)!.asked.cuts;
  expect(cuts.size).toBe(2);
  // Marked, to see that the write takes them from here.
  for (const [key, left] of cuts) cuts.set(key, { ...left!, text: `(ready) ${left!.text}` });
  c.store["ops"].run("UPDATE dreams SET journal = ? WHERE journal LIKE '%kettle%'", `${text} And the gulls slept.`);
  for (const stage of ["requested", "dark"] as const) c.store.appendRemovalRecord({ memoryId: id, stage, actor: "owner", reason: "test" });
  chaseRemoved(c.store, id, "owner", [], undefined, read);
  expect(same()).toBe(`(ready) There was rain on the glass and a lamp. A door shut.\n\n${CUT_MARK}`);
  expect(changed()).toBe(`There was rain on the glass and a lamp. A door shut. And the gulls slept.\n\n${CUT_MARK}`);
});
