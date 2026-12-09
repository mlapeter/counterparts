/* The pulse: a four-second poll. Particles ride only on events that are
   actually new, and the page on screen is re-read when the store moves (the
   others when they are next shown). */
import { api } from "../shared/api.js";
import { live, tabs } from "../shared/state.js";
import { prependToLiveFeeds } from "../shared/widgets/feed.js";
import { PAGES } from "./pages.js";

let polling = false;

/** One poll at a time (DB3): a tick that finds the last one still re-reading a page waits for the next. */
export async function poll() {
  if (polling) return;
  polling = true;
  try {
    await pollOnce();
    // Every poll ends here (DB3 review): a refresh that failed, or a browser tab hidden mid-poll, is retried on
    // the next tick rather than at the next store move. A no-op unless the tab on screen is stale.
    await refreshShown();
  } finally { polling = false; }
}

/** The pulse's own fetches give up after this long, so one hung request cannot stall every later tick. */
const PULSE_TIMEOUT_MS = 20_000;
const pulseApi = (path) => api(path, { signal: AbortSignal.timeout(PULSE_TIMEOUT_MS) });

async function pollOnce() {
  let d;
  try { d = await pulseApi("/api/activity?limit=40&sinceSeq=" + live.lastSeq); } catch (e) { return; }
  // THE SECOND QUESTION, AND THE ONE THAT WAS MISSING.
  //
  // "Has anything happened" was asked of the event log alone, and the event log
  // is not the whole truth: a deposit that writes no durable event never moves
  // `lastSeq`, so the refetch never fired and a page left open on the flow tab
  // said `143 came through` forever while the server already answered 144.
  // `/api/meta` carries a row count for exactly this — one cheap request beside
  // the one we were already making.
  //
  // The example was `counterparts note`, and it is no longer one: since
  // `gate.deposit` (2026-09-05) the authored door writes a row like every other
  // door, so a note moves the sequence and lands in the branch below. This stays
  // as the belt — a store seeded around the door, and any future writer that
  // leaves no row — because a freshness check that is only correct while one
  // particular writer happens to log is not a freshness check.
  let meta = null;
  try { meta = await pulseApi("/api/meta"); } catch (e) { /* the next tick retries */ }
  const deposited = meta !== null && live.fingerprint !== null &&
    (meta.rows !== live.fingerprint.rows || meta.day !== live.fingerprint.day);
  if (meta !== null) live.fingerprint = { rows: meta.rows, day: meta.day };

  if (d.lastSeq > live.lastSeq) {
    live.lastSeq = d.lastSeq;
    // A new event means the store moved, so everything the pages count moved
    // with it: left open, the flow page silently reported yesterday's numbers
    // beside today's feed. Refresh the counters.
    const refreshed = refreshCounters(meta);
    const fresh = d.events.slice().reverse();
    for (const page of PAGES) if (page.onEvents) page.onEvents(fresh);
    prependToLiveFeeds(fresh);
    await refreshed;
  } else if (deposited) {
    // A deposit with no event of its own: the counters moved, and the pages
    // that animate say so (the flow page's `onDeposit`).
    const refreshed = refreshCounters(meta);
    for (const page of PAGES) if (page.onDeposit) page.onDeposit();
    await refreshed;
  }
}

/**
 * What a change to the store changes, re-read. The poll has already asked for
 * `/api/meta`, so it hands it over rather than making the request twice.
 *
 * THE FLOW PAGE WAS NOT THE ONLY PAGE COUNTING. The first fix for the stale
 * `143 came through` refreshed the flow diagram and stopped there, so the
 * OVERVIEW — the page the dashboard opens on, the one in the README's first
 * image — kept its boot-time tiles: `memories held`, `lived days`, the band
 * bars, the identity panel, all frozen at whatever they were when the tab was
 * opened, while the flow tab beside it moved. Same bug, one page over. Every
 * page with a `refresh` is marked here, from the one signal that catches a
 * deposit with no durable event of its own, and the one on screen re-read.
 */
export async function refreshCounters(meta) {
  try {
    const m = meta ?? (await pulseApi("/api/meta"));
    live.fingerprint = { rows: m.rows, day: m.day };
  } catch (e) { /* the next poll retries */ }
  // ONLY THE TAB ON SCREEN IS RE-READ (DB3, 2026-12-09). Every tab is built at
  // boot, and re-reading all six on every move was ~5 s of server work on a
  // 13,000-memory store, on a 4 s poll: a core, pegged, while a session wrote.
  // The others are marked stale and re-read when shown (`shell/tabs.js`); a
  // page in a hidden browser tab waits for the tab to be looked at.
  for (const page of PAGES) {
    if (!page.refresh || !tabs.loaded[page.name]) continue;
    tabs.stale[page.name] = true;
  }
  await refreshShown();
}

/** Re-read the tab on screen if the store moved under it; nothing while the browser tab is hidden. */
export async function refreshShown() {
  if (document.hidden) return;
  const page = PAGES.find((p) => p.name === tabs.current);
  if (!page || !page.refresh || !tabs.stale[page.name]) return;
  tabs.stale[page.name] = false;
  // The same deadline as the pulse's fetches: a refresh that hangs gives the poll back, and stays stale to retry.
  let timer;
  const deadline = new Promise((_, fail) => { timer = setTimeout(() => fail(new Error("refresh timed out")), PULSE_TIMEOUT_MS); });
  try { await Promise.race([page.refresh(), deadline]); } catch (e) { tabs.stale[page.name] = true; /* the next poll retries */ } finally { clearTimeout(timer); }
}
