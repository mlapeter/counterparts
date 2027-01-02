/**
 * ONE NIGHT FOR SEVERAL COMPUTERS, this store's side of it (builder E,
 * 2027-01-01): which night it has claimed, and what a dream's steps leave for
 * the others. The claiming itself is `nights.ts`, which talks to the account.
 *
 * WHAT A NIGHT DID WAITS HERE UNTIL IT IS WHOLE. Its entries are queued as they
 * are made, each in the write that made it, in a state no send reads (`night`).
 * So a computer that dies half-way has told nobody anything, and the one that
 * takes the night over dreams on the same memories and adds nothing twice. An
 * entry keeps the id it was minted with, and carries the night's date, by which
 * the account refuses one from a computer that no longer has the night.
 *
 * WITH SYNC OFF nothing here does anything: no claim, no note, and every step
 * is the plain write it was.
 */
import { draftsOfNight } from "./night-drafts.js";
import { STATE } from "./tables.js";
import type { SyncTables } from "./tables.js";
import type { ActionDraft, CalendarDate, ComputerId, Instant, Ref } from "./types.js";
import type { Store } from "../store/index.js";

/** `sync_state` keys. */
export const NIGHT = {
  /** The date of a night somebody here asked for, until the account has answered. */
  WANT: "night.want",
  /** The night this computer has (`Mine`). */
  MINE: "night.mine",
  /** What the account last answered when it was not this computer's (`Elsewhere`). */
  NOT: "night.not",
  /** When a round last got through to the account, to the hour or so. */
  HEARD: "night.heard",
  /** When the night in `WANT` was first asked for. */
  ASKED: "night.asked",
  /** The date of a night this computer may dream without the account (`goAlone`). */
  ALONE: "night.alone",
  /** `<date> <computer>`: the last night another computer's entries came from. */
  CAME: "night.came",
  /** + a reflection's id: it was shown a memory that has been erased since (`shownErased`). */
  READ: "night.read.",
  /** `new` or `again`: rows were read while a night was going on here, and are to be read again once it is over (`night-unfinished.ts`). */
  OWES: "night.owes",
  /** Dreams that did something here while sync was on, by id: until each is over, nobody hears of it (`night-unfinished.ts`). */
  OPEN: "night.open",
  /** + a dream's id: the computer that dreamed it, when that isn't this one. */
  BY: "night.by.",
} as const;

/** `sync_queue.state` of an entry that waits for its night to be whole. */
export const HELD = "night";

export interface Mine {
  readonly date: CalendarDate;
  readonly token: string;
  /** By this computer's own clock, counted from before it asked: never later than the account's. */
  readonly until: Instant;
  readonly since: Instant;
  readonly dream: Ref | null;
  /** `running`; `whole`: its dream is written down, and waits to go; `sent`: its entries may go. */
  readonly stage: "running" | "whole" | "sent";
  /** When nobody was first found to be running it. */
  readonly idle?: Instant;
}

export interface Elsewhere {
  readonly date: CalendarDate;
  /** `held`: another computer is dreaming it. `done`: it was dreamed. */
  readonly why: "held" | "done";
  readonly by: ComputerId | null;
  readonly until: Instant | null;
}

function kept<T>(store: Store, key: string): T | null {
  const json = store.syncRead((t) => (t.on() ? t.get(key) : undefined));
  try {
    return json === undefined || json === null ? null : (JSON.parse(json) as T);
  } catch {
    return null;
  }
}

/** The night this computer has, or null: none, or sync is off. */
export const nightMine = (store: Store): Mine | null => kept<Mine>(store, NIGHT.MINE);
export const keepMine = (t: SyncTables, mine: Mine | null): void => t.set(NIGHT.MINE, mine === null ? null : JSON.stringify(mine));

/** Another computer has this date's night, or had it. Null: nobody is known to. */
export function nightElsewhere(store: Store, date: CalendarDate): Elsewhere | null {
  const not = kept<Elsewhere>(store, NIGHT.NOT);
  if (not === null || not.date !== date) return null;
  // Past its time the other computer may have died over it: worth asking again.
  return not.why === "held" && not.until !== null && not.until <= store.now() ? null : not;
}

/** This date's night was taken from this computer, or never its own: nothing more of it is to be done here. */
export function nightLost(store: Store, date: CalendarDate): boolean {
  const not = kept<Elsewhere>(store, NIGHT.NOT);
  return not !== null && not.date === date && nightMine(store)?.date !== date && not.by !== (store.syncRead((t) => t.computer()) ?? null);
}

/** Which computer dreamed this, when it was another one. */
export const dreamedBy = (store: Store, dream: Ref): ComputerId | null => store.syncRead((t) => t.get(`${NIGHT.BY}${dream}`)) ?? null;

/**
 * ERASED WHILE IT WAS BEING DREAMED OF: was this dream, or this reflection,
 * shown a memory that is now gone for good? Whoever writes it has read the
 * words and may write them again, and nothing here has them any more to know
 * them by. So it writes nothing further, as an erase after it takes its words
 * out whole (`owner-op-seam.ts`). With sync off, never.
 */
export function shownErased(store: Store, dream: Ref | null, reflection?: Ref): boolean {
  if (store.syncRead((t) => t.on()) !== true) return false;
  if (reflection !== undefined && kept(store, `${NIGHT.READ}${reflection}`) !== null) return true;
  const shown = dream === null ? undefined : store.dream(dream)?.shown;
  return shown !== undefined && (JSON.parse(shown) as readonly Ref[]).some((id) => store.isErased(id));
}

/** The reflections still being written that were shown one of these: the erase takes the ids off their rows. */
export function noteErasedFrom(t: SyncTables, ids: readonly Ref[], today: CalendarDate): void {
  for (const r of t.db.all<{ id: string; shown: string }>("SELECT id, shown FROM reflections WHERE finished_at IS NULL OR date = ?", today)) {
    if (ids.some((id) => r.shown.includes(`"${id}"`))) t.set(`${NIGHT.READ}${r.id}`, "true");
  }
}

/** Is this date's night this computer's, by the account's word? With sync off, always. */
export function hasNight(store: Store, date: CalendarDate): boolean {
  if (store.syncRead((t) => t.on()) !== true) return true;
  const mine = nightMine(store);
  return mine !== null && mine.date === date && mine.stage === "running";
}

/** May a dream begin here on this date? With sync on, by the computer that has the night, or by one that has long been alone. */
export const mayDream = (store: Store, date: CalendarDate): boolean => hasNight(store, date) || store.syncRead((t) => t.get(NIGHT.ALONE)) === date;

/** So long without a word from the account, and a computer dreams by itself again. */
export const ALONE_AFTER_MS = 3 * 24 * 60 * 60_000;
/** A round runs within minutes of a turn. A night asked for this long ago has had its chance. */
const ANSWER_MS = 5 * 60_000;

/** A round got through. */
export function heardFrom(t: SyncTables, now: Instant): void {
  const was = Number(t.get(NIGHT.HEARD) ?? 0);
  if (now - was >= 60 * 60_000 || now < was) t.set(NIGHT.HEARD, String(now));
}

/**
 * NIGHTS DON'T STOP FOR GOOD (main's word, 2027-01-01): signed out, or an
 * account or a network that is gone. A few nights are skipped, so that two
 * computers don't dream the same; after `ALONE_AFTER_MS` this one goes on as a
 * store without sync. What it does is sent as ordinary changes once the account
 * is back, and nights are claimed again. Asked only once the account was tried
 * for this very night. Never the online memory: its account is in its own file.
 */
export function goAlone(store: Store, date: CalendarDate): boolean {
  if (store.observer) return false;
  return (
    store.syncStep((t) => {
      const heard = t.get(NIGHT.HEARD);
      if (!t.on() || t.get(STATE.LOG_IDENTITY) !== undefined || heard === undefined || store.now() - Number(heard) < ALONE_AFTER_MS) return false;
      t.set(NIGHT.ALONE, date);
      t.set(NIGHT.WANT, null);
      return true;
    }) === true
  );
}

/** Somebody here wants this night: the next round with the account asks for it (`nights.ts#nightsAfter`). */
export function askNight(store: Store, date: CalendarDate): void {
  if (store.observer || store.syncRead((t) => t.on()) !== true || mayDream(store, date) || nightElsewhere(store, date) !== null) return;
  const asked = store.syncRead((t) => (t.get(NIGHT.WANT) === date ? Number(t.get(NIGHT.ASKED) ?? store.now()) : null)) ?? null;
  if (asked !== null && store.now() - asked >= ANSWER_MS && goAlone(store, date)) return;
  store.syncStep((t) => {
    // Counted from here where no round ever got through.
    if (t.get(NIGHT.HEARD) === undefined) heardFrom(t, store.now());
    if (asked === null) t.set(NIGHT.ASKED, String(store.now()));
    t.set(NIGHT.WANT, date);
    t.set(NIGHT.NOT, null);
  });
}

/** The dreams written down as open here that nobody has finished or taken back. */
export const openDreams = (store: Store): Ref[] => (kept<Ref[]>(store, NIGHT.OPEN) ?? []).filter((id) => store.dream(id)?.state === "begun");

/**
 * THIS DREAM IS OPEN, written down by its id: when it begins with sync on, at its next step when sync came on in the
 * middle of it, and when sync is turned on beside it (`merge/queue.ts#switchOn`). Turning sync off leaves it written. A
 * dream given up before sync was ever on never is.
 */
export function noteOpen(store: Store, dream: Ref): void {
  if (store.observer || store.syncRead((t) => t.on()) !== true) return;
  const open = openDreams(store);
  if (!open.includes(dream)) store.syncStep((t) => t.set(NIGHT.OPEN, JSON.stringify([...open, dream])));
}

/** The night's dream is this one. */
export function nightIs(store: Store, dream: Ref): void {
  const mine = nightMine(store);
  if (mine !== null && mine.dream !== dream) store.syncStep((t) => keepMine(t, { ...mine, dream }));
  noteOpen(store, dream);
}

type Describe<T> = (out: T, noted: () => readonly ActionDraft[]) => readonly ActionDraft[];

/** One step of a dream: what it does, and what the others are told of it, in one write. */
export function dreamStep<T>(store: Store, dream: Ref, write: () => T, describe?: Describe<T>): T {
  const door = (): T => (store.withAction as (w: () => T, d?: Describe<T>) => T).call(store, write, describe);
  noteOpen(store, dream);
  const mine = nightMine(store);
  // Dreamed by a computer long alone (`goAlone`), its changes are ordinary ones as they are made.
  const unclaimed = mine === null && store.syncRead((t) => t.on() && t.get(NIGHT.ALONE) !== store.dream(dream)?.date) === true;
  if (!unclaimed && (mine === null || mine.dream !== dream || mine.stage !== "running")) return door();
  return store.syncStep((t) => {
    const from = t.db.get<{ n: number | null }>("SELECT MAX(n) AS n FROM sync_queue")?.n ?? 0;
    const out = door();
    const made = t.db.all<{ action_id: string; action: string }>("SELECT action_id, action FROM sync_queue WHERE n > ? AND state = 'queued'", from);
    if (mine === null) {
      // Sync was turned on in the middle of it: the rows tell of it once it is over (`night-unfinished.ts`).
      if (made.length === 0 || store.dream(dream)?.state !== "begun") return out;
      forgetHeld(t, made.map((r) => r.action_id));
      if (t.get(NIGHT.OWES) === undefined) t.set(NIGHT.OWES, "new");
      return out;
    }
    for (const r of made) {
      t.db.run("UPDATE sync_queue SET state = ?, action = ? WHERE action_id = ?", HELD, JSON.stringify({ ...(JSON.parse(r.action) as object), night: mine.date }), r.action_id);
    }
    return out;
  });
}

/** The dream's last step: it is written down. What it did goes at the next round. */
export function dreamWritten<T>(store: Store, dream: Ref, write: () => T): T {
  const mine = nightMine(store);
  const its = mine !== null && mine.dream === dream && mine.stage === "running";
  const all = (steps: number): T => dreamStep(store, dream, write, (_out, noted) => [...noted(), ...draftsOfNight(store, dream, its ? mine.date : null, steps)]);
  if (!its) return all(0);
  return store.syncStep((t) => {
    const out = all(t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_queue WHERE state = ?", HELD)?.n ?? 0);
    keepMine(t, { ...mine, stage: "whole" });
    return out;
  });
}

/** An entry of another computer's night came in. */
export function nightCame(t: SyncTables, date: CalendarDate, computer: ComputerId): void {
  if (computer !== t.computer() && (t.get(NIGHT.CAME) ?? "") < date) t.set(NIGHT.CAME, `${date} ${computer}`);
}

/** Entries that waited for a night that isn't to be told of. */
export function forgetHeld(t: SyncTables, ids: readonly string[] = t.db.all<{ action_id: string }>("SELECT action_id FROM sync_queue WHERE state = ?", HELD).map((r) => r.action_id)): void {
  for (const id of ids) {
    t.db.run("DELETE FROM sync_refs WHERE place = 'queue' AND action_id = ?", id);
    t.db.run("DELETE FROM sync_queue WHERE action_id = ?", id);
  }
}

/**
 * THE PERSON TAKES A NIGHT BACK. One that hasn't gone out yet is undone here
 * alone, and the night counts as had. Any other is told of: what was put right,
 * the memories the dream had made, and that it was undone.
 */
export function dreamUndone<T extends { readonly ok: boolean }>(store: Store, dream: Ref, undo: () => T, archived: () => readonly { readonly id: Ref; readonly reason: string }[]): T {
  const mine = nightMine(store);
  if (mine !== null && mine.dream === dream && mine.stage !== "sent") {
    return store.syncStep(
      (t) => {
        const out = undo();
        forgetHeld(t);
        keepMine(t, { ...mine, stage: "sent" });
        return out;
      },
      { applying: true },
    );
  }
  const date = store.dream(dream)?.date ?? store.today();
  return (store.withAction as (w: () => T, d: Describe<T>) => T).call(store, undo, (out, noted) =>
    out.ok ? [...noted(), ...archived().map((a): ActionDraft => ({ kind: "archive", payload: a })), { kind: "night.undone", payload: { id: dream, date } }] : noted(),
  );
}
