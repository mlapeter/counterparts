/**
 * EACH ROUND, BEFORE IT SENDS: does the copy of my page (`page-cut.ts`) still
 * fit the folder settings? A page that waits to go, and has a sentence that is
 * to stay by now, is taken back and read again from its rows, its earlier
 * versions with it. And once a sentence that stayed may go (the folder is on
 * again, or its settings read), the page goes again with it. And a page that an
 * erase took sentences from goes as it is now (`page-notes.ts#pageRecut`).
 */
import { clearedMarker, findPageRow } from "../self/page.js";
import { hashText } from "../store/prose.js";
import { PLAIN_REASON, PageHistory, noteCopy, readCopy, sentCopy } from "./page-cut.js";
import { DELETE_KEY, keysUnder } from "./delete-keys.js";
import { envelope, newActionId } from "./record.js";
import { STATE, readJson } from "./tables.js";
import { travelMeta } from "./travel.js";
import type { Store } from "../store/index.js";
import type { SentCopy } from "./page-cut.js";
import type { SyncTables } from "./tables.js";

export function settlePage(store: Store, t: SyncTables): void {
  const again = (): void => {
    if (t.get(STATE.GAP_SINCE) === undefined) t.set(STATE.GAP_SINCE, String(store.now()));
  };
  const computer = t.computer();
  if (computer === null || findPageRow(store) === null) return;
  const waits = t.notGone(["page.write"]);
  // A note that can't be read says nothing of what was held: the page is read again, as the folders are now.
  const broken = t.db.all<{ key: string; value: string }>("SELECT key, value FROM sync_state WHERE key LIKE 'page.copy.%'").filter((r) => readCopy(r.value) === null);
  if (broken.length > 0) {
    for (const r of broken) t.set(r.key, null);
    t.takeOut(waits, store.now());
    again();
    return;
  }
  const some = t.db.get("SELECT 1 FROM sync_state WHERE key LIKE 'page.copy.%' AND (value NOT LIKE '%\"held\":[]%' OR value LIKE '%\"cut\":true%') LIMIT 1") !== undefined;
  if (!some && (waits.length === 0 || !store.foldersStay())) return;
  const pages = new PageHistory(store);
  const sent = (full: string): SentCopy | null => sentCopy(t, full);

  const bodies = new Set(waits.flatMap((w) => ((b) => (typeof b === "string" ? [hashText(b)] : []))((readJson(w.action)?.payload as { body?: unknown } | undefined)?.body)));
  const waiting = pages.versions.flatMap((v, i) => ((c) => (c !== null && bodies.has(c.of) ? [{ i, c }] : []))(sent(v.hash)));
  if (waiting.some(({ i, c }) => pages.copy(i, sent).held.some((k) => !c.held.includes(k)))) {
    t.takeOut(waits, store.now());
    again();
    return;
  }

  const v = pages.versions[pages.last];
  const went = v === undefined ? null : sent(v.hash);
  if (v === undefined || went === null || (went.held.length === 0 && went.cut !== true) || clearedMarker(v.meta) !== null) return;
  const held = pages.copy(pages.last, sent).held.filter((k) => went.held.includes(k));
  if (held.length === went.held.length && went.cut !== true) return;
  const copy = pages.copy(pages.last, sent, { held });
  // All that is left of it stays here.
  if (copy.body.trim() === "") return;
  const of = hashText(copy.body);
  noteCopy(t, v.hash, { of, held });
  const why = v.meta["reason"];
  const by = v.meta["by"];
  t.enqueue(envelope({
    id: newActionId(), kind: "page.write", at: v.at,
    payload: {
      title: v.title, body: copy.body, saw: went.of === "" ? null : went.of, cleared: false, meta: travelMeta(copy.meta), model: v.model,
      by: typeof by === "string" ? by : "session", reason: copy.told && typeof why === "string" ? why : PLAIN_REASON,
    },
  }, computer, store.now()), store.now());
  // What waited for the page to be written anew is emptied at the end of this round (`quoted.ts#emptyPages`).
  if (went.cut === true) for (const { ref } of keysUnder(t, DELETE_KEY.BLANK)) t.set(`${DELETE_KEY.BLANK}${ref}`, "");
}
