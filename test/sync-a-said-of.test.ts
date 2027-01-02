/** WHICH MEMORIES A TEXT HAS WORDS OF (`core/sync/note-handed.ts#saidOf`): the quick look passes none over that the plain reading finds. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { saidOf } from "../src/core/sync/note-handed.js";
import { Store } from "../src/core/store/index.js";

let root: string;
let store: Store;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-said-of-"));
  store = Store.open({ dir: join(root, "store") });
});
afterEach(() => {
  store.close();
  rmSync(root, { recursive: true, force: true });
});

const SAYS = "Odile lifts the kiln lid with";
// What may stand against an id: nothing odd, an ideographic space, a joiner, a letter with a mark.
for (const [name, sign] of [["a space", " "], ["U+3000", "\u3000"], ["U+200D", "\u200d"], ["U+FEFF", "\ufeff"], ["a full stop of another script", "\u3002"]] as const) {
  test(`an id with ${name} before it, in the memory's own words`, () => {
    const id = store.door(() => store.putMany([{ type: "memory", kind: "fact", body: `Odile lifts the${sign}mem_0123456789ab kiln lid with both hands.`, salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0.5, claimed: 0.5 }, physics: { birthDay: 0, lastUsedDay: 0 } }]))[0] as string;
    store.syncStep((t) => t.keepHere(id, "fenced", store.now()));
    expect(saidOf(store, [`Today ${SAYS} both hands.`])).toEqual([id]);
  });
}
