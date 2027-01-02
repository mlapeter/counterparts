/**
 * WHO DREAMS TONIGHT (builder E, 2027-01-01). One night per date for all of a
 * person's computers and their online memory, for whoever asks the account
 * first. Every word with the account about it is in a round (`adapters/sync/
 * round.ts`, and the online memory's own turn), so nothing here opens a
 * connection of its own:
 *
 *   `nightsBefore`, before anything is read: a claim is renewed while its night
 *   is being dreamed, and a finished night's entries are let go. A computer
 *   that slept through its claim finds out here, and takes its own dream back
 *   BEFORE it reads the other's.
 *   `nightsAfter`, when everything has been read and sent: a night somebody
 *   asked for is claimed, so it is dreamed on everything; one whose entries
 *   have all arrived is ended.
 *
 * A computer that can't reach the account gets no claim and skips its night
 * (`claude-code/night-run.ts`), for three days; then it dreams by itself
 * (`night-door.ts#goAlone`). A claim runs out by itself, and then the next
 * to ask has it: a computer that died over its night had sent nothing. One that
 * stopped while sending keeps it (`NIGHT.CAME`), and sends the rest when it is back.
 *
 * A LOST NIGHT'S REFLECTION IS KEPT, and the page with it: they are lived, not
 * dreamed, and were said on a computer the person uses.
 */
import { Associate } from "../associate/index.js";
import { DREAM_TUNABLES, Dreams, nightRunLost, nightRunOf } from "../dream/index.js";
import { markWakeBehind } from "../self/behind.js";
import { applyIncoming } from "./apply.js";
import { noteRound } from "./delete-state.js";
import { MAX_BATCH } from "./wire.js";
import { HELD, NIGHT, forgetHeld, heardFrom, keepMine, nightMine } from "./night-door.js";
import { dreaming, nothingHalfDreamed, rowsAfterNight } from "./night-unfinished.js";
import { STATE, readJson } from "./tables.js";
import type { Mine } from "./night-door.js";
import type { AccountLog } from "./log.js";
import type { SyncTables } from "./tables.js";
import type { AnyAction, CalendarDate, ComputerId, Instant, LogId, Ref } from "./types.js";
import type { Store } from "../store/index.js";

/** How long a claim stands without being renewed: two missed renewals, or a laptop shut for a few minutes. */
export const CLAIM_MS = 45 * 60_000;
/** Renewed once less than this is left. */
const RENEW_BELOW_MS = 30 * 60_000;
/** A night nobody here is found running for this long is given back: after a sleep, a round may run a moment before the night's own process wakes. */
const IDLE_MS = 10 * 60_000;
/** How closely it is kept when the account was last heard from. */
const HEARD_MS = 60 * 60_000;
/** Asks for a night in one round, when something comes in each time. */
const ASKS = 3;

/** First in a round, whose beginning it notes (`delete-state.ts#mayBeUndone`). No call when no night is this computer's. */
export async function nightsBefore(store: Store, log: AccountLog): Promise<void> {
  if (!store.observer) {
    noteRound(store);
    const half = nothingHalfDreamed(store);
    if (half.length > 0) store.syncStep(() => half.forEach((d) => takeBack(store, d)), { applying: true });
    rowsAfterNight(store);
  }
  const mine = store.observer ? null : nightMine(store);
  const at = where(store);
  if (mine === null || at === null) return;
  const now = store.now();
  const alive = mine.stage !== "running" || dreaming(store, mine.dream, mine.since);
  // On its way, and not one entry of it there yet when its claim ran out (the folder settings couldn't be read, or the
  // line was down): another computer may have taken the night since.
  const late = mine.stage === "sent" && mine.until <= now && !landedOf(store, mine.date);
  const ask = late || mine.stage === "whole" || (mine.stage === "running" && (mine.until <= now || (alive && mine.until - now < RENEW_BELOW_MS)));
  let has = mine;
  if (ask) {
    const r = await log.claimNight(at.log, { date: mine.date, computer: at.me, cursor: at.cursor, forMs: CLAIM_MS });
    // Another life of the log: the round reads it from its start, and asks again. `behind`: nobody has it, and this computer hasn't read everything.
    if ("ok" in r || (!r.won && r.why === "behind")) return;
    if (!r.won) return lose(store, mine, { why: r.why === "done" ? "done" : "held", by: r.by, until: r.until });
    has = { ...mine, token: r.token, until: now + CLAIM_MS };
  }
  if (has.stage === "running" && !alive) {
    if (has.idle === undefined) has = { ...has, idle: now };
    else if (now - has.idle >= IDLE_MS) {
      lose(store, has, null);
      await log.endNight(at.log, { date: has.date, token: has.token, how: "given-back" });
      return;
    }
  } else if (has.idle !== undefined) {
    const { idle: _idle, ...rest } = has;
    has = rest;
  }
  store.syncStep((t) => {
    // The dream goes on in another process, and may have come further while the account was asked.
    const is = nightMine(store);
    if (is === null || is.date !== mine.date) return;
    const next = { ...has, dream: is.dream, stage: is.stage };
    if (next.stage !== "whole" || !ask) return keepMine(t, next);
    t.db.run("UPDATE sync_queue SET state = 'queued' WHERE state = ?", HELD);
    keepMine(t, { ...next, stage: "sent" });
  });
}

/** Last in a round. True: there is more to send. */
export async function nightsAfter(store: Store, log: AccountLog): Promise<boolean> {
  const at = store.observer ? null : where(store);
  if (at === null) return false;
  if (store.now() - Number(store.syncRead((t) => t.get(NIGHT.HEARD)) ?? 0) >= HEARD_MS) store.syncStep((t) => heardFrom(t, store.now()));
  // Reached: a night dreamed alone is over, and the next begin asks again.
  if (store.syncRead((t) => t.get(NIGHT.ALONE)) !== undefined) store.syncStep((t) => t.set(NIGHT.ALONE, null));
  const mine = nightMine(store);
  let more = false;
  if (mine?.stage === "sent") {
    const left = store.syncRead((t) => ofNight(t, mine.date)) ?? [];
    if (left.some((r) => r.state === "refused" && r.reason === "night-taken")) {
      lose(store, mine, { why: "done", by: null, until: null });
      more = true;
    } else if (!left.some((r) => r.state === "queued")) {
      const ended = await log.endNight(at.log, { date: mine.date, token: mine.token, how: "done" });
      if (typeof ended !== "boolean") return false;
      store.syncStep((t) => {
        keepMine(t, null);
        t.set(NIGHT.NOT, JSON.stringify({ date: mine.date, why: "done", by: at.me, until: null }));
      });
    }
  }
  const want = store.syncRead((t) => t.get(NIGHT.WANT)) ?? null;
  if (want === null) return more;
  const has = nightMine(store);
  // Asked for on a day that is over, or this computer's by now.
  if (want < store.today() || has?.date === want) {
    store.syncStep((t) => t.set(NIGHT.WANT, null));
    return more;
  }
  if (has !== null) {
    // An earlier night that was never finished: this one dreams on all of it afresh.
    if (has.stage !== "running") return more;
    lose(store, has, null);
    await log.endNight(at.log, { date: has.date, token: has.token, how: "given-back" });
  }
  for (let i = 0; i < ASKS; i++) {
    // SOME OF ANOTHER'S NIGHT IS HERE ALREADY: it was whole, and the rest comes when that computer is back. A second
    // dream on half of it would say the same things twice, so this date is had, whether or not its claim still stands.
    const came = (store.syncRead((t) => t.get(NIGHT.CAME)) ?? "").split(" ");
    if (came[0] === want) {
      store.syncStep((t) => {
        t.set(NIGHT.WANT, null);
        t.set(NIGHT.NOT, JSON.stringify({ date: want, why: "done", by: came[1] ?? null, until: null }));
      });
      return more;
    }
    const asked = store.now();
    const cursor = store.syncRead((t) => t.cursor()) ?? 0;
    const r = await log.claimNight(at.log, { date: want, computer: at.me, cursor, forMs: CLAIM_MS });
    if ("ok" in r) return more;
    if (!r.won && r.why === "behind") {
      // What this round sent itself counts too, and what came in meanwhile. Not read to the end: the next round asks.
      if (!(await readOn(store, log, at.log))) return more;
      continue;
    }
    store.syncStep((t) => {
      t.set(NIGHT.WANT, null);
      if (r.won) keepMine(t, { date: want, token: r.token, until: asked + CLAIM_MS, since: asked, dream: null, stage: "running" });
      t.set(NIGHT.NOT, r.won ? null : JSON.stringify({ date: want, why: r.why, by: r.by, until: r.until }));
    });
    return more;
  }
  return more;
}

async function readOn(store: Store, log: AccountLog, id: LogId): Promise<boolean> {
  for (;;) {
    const page = await log.read(id, store.syncRead((t) => t.cursor()) ?? 0, MAX_BATCH);
    if (!page.ok) return false;
    const r = applyIncoming(store, page);
    if (!r.ok) return false;
    if (r.counts.applied + r.landed.length > 0) markWakeBehind(store, "memory");
    if (!page.more) return true;
  }
}

function where(store: Store): { log: LogId; cursor: number; me: ComputerId } | null {
  return store.syncRead((t) => {
    const [log, me] = [t.log(), t.computer()];
    return t.on() && log !== null && me !== null ? { log, cursor: t.cursor(), me } : null;
  });
}

/** This computer's entries of a night that the account doesn't have. */
function ofNight(t: SyncTables, date: CalendarDate): { action_id: string; state: string; reason: string | null; action: string }[] {
  return t.db.all("SELECT action_id, state, reason, action FROM sync_queue WHERE state <> 'sent' AND json_valid(action) AND json_extract(action, '$.night') = ? ORDER BY n", date);
}

/** Did the account take any of this night from here? */
const landedOf = (store: Store, date: CalendarDate): boolean => store.syncRead((t) => t.db.get("SELECT 1 FROM sync_queue WHERE state = 'sent' AND json_valid(action) AND json_extract(action, '$.night') = ?", date) !== undefined) === true;

/**
 * IT ISN'T THIS COMPUTER'S NIGHT ANY MORE. Its dream is undone here, as the
 * person's own undo would do it, and nobody is told: nobody had heard of it.
 * If the account had taken some of it already, the rest follows as ordinary
 * changes instead, so that every computer comes to the same.
 */
function lose(store: Store, mine: Mine, to: { why: "held" | "done"; by: ComputerId | null; until: Instant | null } | null): void {
  store.syncStep(
    (t) => {
      const left = ofNight(t, mine.date);
      const landed = mine.stage === "sent" && landedOf(store, mine.date);
      if (landed) {
        for (const r of left) {
          const a = readJson(r.action);
          if (a === null) continue;
          const { night: _night, ...rest } = a;
          t.db.run("UPDATE sync_queue SET state = 'queued', reason = NULL, action = ?, rev = rev + 1 WHERE action_id = ?", JSON.stringify(rest), r.action_id);
        }
      } else {
        const made = mine.dream === null ? [] : [mine.dream, ...madeBy(store, mine.dream)];
        takeBack(store, mine.dream);
        forgetHeld(t, left.map((r) => r.action_id));
        without(t, new Set(made), store.now());
      }
      keepMine(t, null);
      if (to !== null) t.set(NIGHT.NOT, JSON.stringify({ date: mine.date, ...to }));
    },
    { applying: true },
  );
}

const madeBy = (store: Store, dream: Ref): Ref[] => store.dreamChanges(dream).flatMap((c) => ((c.action === "merge" || c.action === "gist") && c.ref !== null ? [c.ref] : []));

function takeBack(store: Store, dream: Ref | null): void {
  const d = dream === null ? undefined : store.dream(dream);
  if (d === undefined || d.state === "undone") return;
  const links = new Associate({ store });
  new Dreams({
    store,
    observer: false,
    gate: (text) => ({ ok: true, text }),
    page: () => null,
    wake: () => null,
    today: () => store.today(),
    retarget: (from, to, day) => void links.retargetOnSupersede(from, to, day),
  }).undo(d.id);
}

/** What says something of its own, whatever it rests on. */
const OF_ITS_OWN: ReadonlySet<string> = new Set(["save", "card.save", "reflection", "night"]);
/**
 * What was done since and needs something only that dream made would wait for it elsewhere for ever: it goes without. What
 * was only about that (a feeling on a memory the night merged, a tag, a settle) stays here with it: nobody else will have it.
 */
function without(t: SyncTables, gone: ReadonlySet<Ref>, at: Instant): void {
  if (gone.size === 0) return;
  for (const r of t.db.all<{ action_id: string; action: string }>("SELECT action_id, action FROM sync_queue WHERE state = 'queued' AND blanked_at IS NULL")) {
    const a = readJson(r.action);
    if (a === null || !a.needs.some((x) => gone.has(x))) continue;
    if (!OF_ITS_OWN.has(a.kind)) {
      // Nothing is owed for it, so the rows needn't be read again.
      const gap = t.get(STATE.GAP_SINCE) ?? null;
      t.takeOut([{ action_id: r.action_id, night: a.night ?? null }], at);
      t.set(STATE.GAP_SINCE, gap);
      continue;
    }
    const p = a.payload as Readonly<Record<string, unknown>> | null;
    const now: AnyAction = { ...a, needs: a.needs.filter((x) => !gone.has(x)), payload: p !== null && typeof p["dream"] === "string" && gone.has(p["dream"]) ? { ...p, dream: null } : p };
    t.db.run("UPDATE sync_queue SET action = ?, rev = rev + 1 WHERE action_id = ?", JSON.stringify(now), r.action_id);
    for (const x of gone) t.db.run("DELETE FROM sync_refs WHERE place = 'queue' AND how = 'needs' AND action_id = ? AND ref = ?", r.action_id, x);
  }
}
