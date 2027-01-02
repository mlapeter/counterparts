/**
 * HOW SYNC IS DOING, in words a person would use: for `counterparts sync`,
 * `counterparts status` and doctor. Read from the store alone, with no network.
 * Counts and reasons, never a memory's words.
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import { scopesPath } from "../scopes.js";
import { localDate, localTime, readableDate } from "../../core/time.js";
import { installRoute } from "../plugin.js";
import type { InstallRoute } from "../plugin.js";
import { INSTALL_SYNCS } from "./account.js";
import { OVERFLOW } from "../../core/sync/apply.js";
import { LIKE_HERE } from "../../core/sync/delete-state.js";
import { ERASED_ONCE_ONLINE } from "../../core/sync/deletes.js";
import { deletesThatWait } from "../../core/removal-hold.js";
import { pageHeld } from "../../core/sync/page-cut.js";
import { MADE_OF_KEPT, MADE_OF_ONLY_HERE, ONLY_HERE } from "../../core/sync/made-from.js";
import { STATE } from "../../core/sync/tables.js";
import { ROUND, troubleOf } from "./round.js";
import { signInOf } from "./sign-in-file.js";
import { PLACE_IN_WORDS } from "./this-computer.js";
import type { Store } from "../../core/store/index.js";
import type { Trouble } from "./round.js";

export interface SyncState {
  readonly on: boolean;
  /** Is this the online memory itself? It keeps the log, and signs in nowhere. */
  readonly account: boolean;
  /** Was it ever on here? */
  readonly ever: boolean;
  readonly signedIn: boolean;
  /** There is a sign-in, and it is another computer's, or the folder's this one was copied from. */
  readonly moved: boolean;
  /** There is a sign-in, and this computer's half of it can't be read. */
  readonly blocked: boolean;
  readonly server: string | null;
  readonly doneAt: number | null;
  readonly trouble: Trouble | null;
  /** This computer's changes still to send. */
  readonly toSend: number;
  /** Memories that wait because the folder settings can't be read. */
  readonly heldForFolders: number;
  /** Memories the account has, with something new that waits since their folder was turned off. */
  readonly heldForOffFolders: number;
  /** Sentences of the page that stand only here: they may say something of a memory that stays. */
  readonly pageHeld: number;
  /** What a night or a session made from a memory that stays, and so stays too. A chapter and its summary are one. */
  readonly madeHeld: number;
  /** Brought back here after the others had erased them, and what was made from those alone. */
  readonly onlyHere: number;
  /** Reason → how many. This computer's that will not travel. */
  readonly refused: Readonly<Record<string, number>>;
  /** Other computers' that wait for something, and those set aside. */
  readonly waiting: Readonly<Record<string, number>>;
  readonly aside: Readonly<Record<string, number>>;
  /** Times two computers changed one thing. What came of a delete is told where it was asked for (`core/sync/deletes.ts`). */
  readonly clashes: number;
  /** Deleted, hidden here, and not erased before this computer has heard the account: an undo may be on its way. */
  readonly deletesWaiting: number;
}

export function syncState(store: Store): SyncState {
  const { is, signIn } = signInOf(store);
  const read = store.syncRead((t) => {
    const count = (sql: string): Record<string, number> => Object.fromEntries(t.db.all<{ reason: string | null; n: number }>(sql).map((r) => [r.reason ?? "unknown", r.n]));
    return {
      on: t.on(),
      account: t.get(STATE.LOG_IDENTITY) !== undefined,
      ever: t.computer() !== null,
      doneAt: Number(t.get(ROUND.DONE_AT) ?? 0) || null,
      trouble: troubleOf(t),
      pageHeld: pageHeld(store, t),
      madeHeld: t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_local l JOIN memories m ON m.id = l.memory_id WHERE l.why = ? AND m.type <> 'schema' AND m.archived = 0 AND NOT EXISTS (SELECT 1 FROM sync_local o WHERE o.memory_id = m.origin_ref AND o.why = l.why)", MADE_OF_KEPT)?.n ?? 0,
      onlyHere: t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_local l JOIN memories m ON m.id = l.memory_id WHERE l.why IN (?, ?) AND m.type <> 'schema' AND m.archived = 0", ONLY_HERE, MADE_OF_ONLY_HERE)?.n ?? 0,
      toSend: t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_queue WHERE state = 'queued'")?.n ?? 0,
      refused: count("SELECT reason, COUNT(*) AS n FROM sync_queue WHERE state = 'refused' GROUP BY reason ORDER BY n DESC"),
      waiting: count("SELECT reason, COUNT(*) AS n FROM sync_aside WHERE state = 'waiting' GROUP BY reason ORDER BY n DESC"),
      aside: count("SELECT reason, COUNT(*) AS n FROM sync_aside WHERE state = 'aside' GROUP BY reason ORDER BY n DESC"),
      clashes: t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_clashes WHERE settled_at IS NULL AND what NOT LIKE 'delete.%' AND what NOT LIKE 'undo.%'")?.n ?? 0,
    };
  });
  return { ...(read ?? { on: false, account: false, ever: false, doneAt: null, trouble: null, pageHeld: 0, madeHeld: 0, onlyHere: 0, toSend: 0, refused: {}, waiting: {}, aside: {}, clashes: 0 }), deletesWaiting: deletesThatWait(store).length, heldForFolders: store.heldForFolders(), heldForOffFolders: store.heldForOffFolders(), signedIn: is === "in", moved: is === "moved", blocked: is === "blocked", server: signIn?.origin ?? null };
}

/**
 * THE COMMAND THIS PERSON HAS: who came by the plugin has `/counterparts:sync`
 * inside Claude Code and no `counterparts` in a terminal. Every line here is
 * written with the terminal's and passes through this before it is shown.
 */
export function inTheirWords(text: string, route: InstallRoute = installRoute(process.env)): string {
  if (route === "npm") return text;
  return text.replaceAll("`counterparts doctor`", route === "plugin" ? "`/counterparts:doctor`" : "`counterparts doctor` (or `/counterparts:doctor` in Claude Code)").replaceAll(/`counterparts sync(?: --(on|off|now|yes \d+|no \d+))?`/g, (terminal: string, what?: string) => {
    const typed = `\`/counterparts:sync${what === undefined ? "" : ` ${what}`}\``;
    return route === "plugin" ? typed : `${terminal} (or ${typed} in Claude Code)`;
  });
}

/** The server keeps nothing of a sign-in that ended, so it can't say why (2027-01-01). */
const CLOSING = "If you set your account to be deleted, that's why";
const SIGN_IN = "Run `counterparts sync --on` to sign in again";

/** A memory that says no longer whose account it was in, or whose account is gone. */
export const LEAVE = "To sync it again, run `counterparts sync --leave-account` in a terminal: it says what that means, and asks";

/** What stopped it, and what a person can do: null when there is nothing to do but wait. */
export const STOPPED: Readonly<Record<string, { readonly words: string; readonly fix: string | null }>> = {
  offline: { words: "the account couldn't be reached", fix: null },
  "signed-out": { words: "this computer isn't signed in", fix: SIGN_IN },
  token: { words: "this computer isn't signed in any more", fix: `${SIGN_IN}. ${CLOSING}` },
  moved: { words: "this memory isn't signed in on this computer: it was copied, moved or put back from a backup, or its sign-in here was removed", fix: SIGN_IN },
  blocked: { words: `this computer's half of the sign-in can't be read, so nothing is sent or read`, fix: `Make the folder ${PLACE_IN_WORDS} yours to read again, and sync goes on by itself. Or run \`counterparts sync --on\` to sign in as this user` },
  "other-account": { words: "this computer is signed in to another account than the one this memory syncs with, so nothing was sent or read", fix: SIGN_IN },
  "no-account": { words: "this memory has no note of which account it syncs with, so nothing was sent or read", fix: LEAVE },
  full: { words: "your online memory is full, so new changes wait on this computer (deletes still go through)", fix: "Make room in your online memory, or write to support@counterparts.ai for more" },
  locked: { words: "your online account is set to be deleted, so it is closed", fix: "Cancel that on your account page, or turn sync off with `counterparts sync --off`" },
  "no-sync": { words: "the server answered, and has no sync", fix: "Try again later; if it goes on, write to support@counterparts.ai" },
  version: { words: "your online account needs a newer Counterparts than this one", fix: "Update Counterparts on this computer" },
  "account-id": { words: "this memory is a copy of your online one and still carries its id", fix: "Turn sync off and on again, which gives it an id of its own: `counterparts sync --off`, then `counterparts sync --on`" },
};
/** Signed out here, and the server wasn't there to hear it, or the sign-in couldn't be read to tell it. */
export const STILL_LISTED = "Your online account couldn't be told, so your account page still lists this computer: choose Disconnect beside it there";
const LATER = { words: "the account couldn't take it just now", fix: null };
const OURS = { words: "something went wrong on this computer's side", fix: "If it is still here tomorrow, write to support@counterparts.ai" };

export function stopped(code: string): { readonly words: string; readonly fix: string | null } {
  if (Object.hasOwn(STOPPED, code)) return STOPPED[code] as { words: string; fix: string | null };
  // The server's own word for a fault on its side is `failed`; one of this computer's is `here` (`round.ts`).
  return ["rate-limited", "in-flight", "auth-down", "restoring", "failed"].includes(code) ? LATER : OURS;
}
/** The same thing on this computer, round after round: it won't go on by itself. */
const STANDS_STILL = 3;
export const standsStill = (t: Trouble | null): boolean => t?.code === "here" && (t.times ?? 1) >= STANDS_STILL;
/** What a person does about a stop, with how long it has lasted. Null: nothing but wait. */
export function fixOf(t: Trouble): string | null {
  if (t.code !== "here") return stopped(t.code).fix;
  return standsStill(t) ? "Run `counterparts doctor`, and send its Sync line to support@counterparts.ai: it holds none of your memories' words" : null;
}

const n = (k: number, one: string, many: string): string => `${String(k)} ${k === 1 ? one : many}`;
const sum = (r: Readonly<Record<string, number>>): number => Object.values(r).reduce((a, b) => a + b, 0);

/** `today at 3:10 pm`, `30 Dec at 3:10 pm`. */
function when(at: number, store: Pick<Store, "zone" | "now">): string {
  const day = localDate(at, store.zone());
  return `${day === localDate(store.now(), store.zone()) ? "today" : readableDate(day)} at ${localTime(at, store.zone())}`;
}

/** The first line: on or off, and since when it is up to date. What waits for the folder settings is said here too: it isn't up to date with that. */
export function syncLine(s: SyncState, store: Pick<Store, "zone" | "now">): string {
  if (s.account) return "This is the online memory: it keeps what your computers sync.";
  if (!s.on) return s.ever ? "Sync is off. This memory is whole, and changes stay on this computer." : "Sync is off. This memory is only on this computer.";
  const upTo = s.doneAt === null ? "not finished its first time yet" : `last up to date ${when(s.doneAt, store)}${s.heldForFolders > 0 ? `, but for ${n(s.heldForFolders, "memory that waits", "memories that wait")} here` : ""}`;
  return `Sync is on${s.server === null ? "" : ` with ${new URL(s.server).host}`}, ${upTo}.`;
}

export const NO_SYNC_HERE =
  "This install doesn't sync. The one from npm does: run `npm install -g counterparts` in a terminal, then `counterparts sync --on` there. Both can use this same memory.";

/** What is not simply fine, one line each. Empty: everything is. */
export function syncNotes(s: SyncState, store: Pick<Store, "zone" | "now" | "dir">, syncs = INSTALL_SYNCS, route?: InstallRoute): string[] {
  const out: string[] = syncs ? [] : [NO_SYNC_HERE];
  if (s.on && (s.moved || s.blocked)) out.push(`Stopped: ${stopped(s.moved ? "moved" : "blocked").words}. ${stopped(s.moved ? "moved" : "blocked").fix ?? ""}.`);
  else if (s.on && s.trouble !== null) {
    const t = { words: stopped(s.trouble.code).words, fix: fixOf(s.trouble) };
    if (standsStill(s.trouble)) out.push(`Sync has stood still since ${when(s.trouble.since, store)}: ${t.words}, the same each time (${String(s.trouble.times)} times now). Nothing is lost, but nothing goes out or comes in. ${t.fix ?? ""}.`);
    else out.push(`Stopped since ${when(s.trouble.since, store)}: ${t.words}. ${t.fix === null ? "Nothing is lost; it goes on by itself." : `${t.fix}.`}`);
  } else if (s.on && !s.account && !s.signedIn) out.push(`Stopped: this computer isn't signed in. ${SIGN_IN}.`);
  // Some of them may be what waits for its folder, and not about to go.
  const held = s.heldForFolders + s.heldForOffFolders > 0;
  if (s.toSend > 0 && !s.on) out.push(`${n(s.toSend, "change", "changes")} made here ${s.toSend === 1 ? "hasn't" : "haven't"} been sent, and ${s.toSend === 1 ? "goes" : "go"} if you turn sync on again.`);
  else if (s.toSend > 0) out.push(held ? `${n(s.toSend, "change", "changes")} on this computer ${s.toSend === 1 ? "hasn't" : "haven't"} been sent, what waits for its folder included.` : `${n(s.toSend, "change", "changes")} on this computer still to send.`);
  if (s.heldForFolders > 0) {
    const file = scopesPath(join(store.dir, "..", "claude-code.json"));
    out.push(`${n(s.heldForFolders, "memory waits", "memories wait")} on this computer: ${existsSync(file) ? `the folder settings (${file}) can't be read` : `this memory has no settings beside it (${join(dirname(file), "claude-code.json")})`}, so which folders keep theirs here can't be told. Nothing new of ${s.heldForFolders === 1 ? "it" : "them"} was sent. Once ${existsSync(file) ? "that file is right" : "it has some (`counterparts install` writes them)"}, ${s.heldForFolders === 1 ? "it goes, or stays if its folder keeps its" : "they go, or stay if their folder keeps its"} memories here.`);
  }
  if (s.heldForOffFolders > 0) {
    const one = s.heldForOffFolders === 1;
    out.push(`${n(s.heldForOffFolders, "memory", "memories")} that your account already has ${one ? "was" : "were"} changed here, in a folder that is off or read only now. What is new about ${one ? "it" : "them"} stays on this computer, and goes if the folder is turned on again. What was shared before stays shared.`);
  }
  if (s.deletesWaiting > 0 && s.trouble !== null) out.push(`${n(s.deletesWaiting, "deleted memory is", "deleted memories are")} hidden here and not erased yet. ${s.deletesWaiting === 1 ? ERASED_ONCE_ONLINE : ERASED_ONCE_ONLINE.replace("It's", "They're")}`);
  if (s.on && s.pageHeld > 0) out.push(`${n(s.pageHeld, "sentence", "sentences")} of your counterpart's page ${s.pageHeld === 1 ? "is" : "are"} only on this computer, so the page is shorter on the others: ${s.pageHeld === 1 ? "it" : "they"} may come from a memory of a folder that keeps its memories here. Nothing was taken out of the page here.`);
  if (s.on && s.madeHeld > 0) out.push(`${n(s.madeHeld, "memory", "memories")} here ${s.madeHeld === 1 ? "was" : "were"} made from one of a folder that keeps its memories here, or has words of one (a night's merge, or a chapter that says it drew on one), so ${s.madeHeld === 1 ? "it stays" : "they stay"} on this computer too.`);
  if (s.on && s.onlyHere > 0) out.push(`${n(s.onlyHere, "memory is", "memories are")} only on this computer: your other computers had erased ${s.onlyHere === 1 ? "it" : "them"} when ${s.onlyHere === 1 ? "it was" : "they were"} brought back here, or a night here made ${s.onlyHere === 1 ? "it from one like that" : "them from ones like that"}. To have ${s.onlyHere === 1 ? "it" : "one"} on the others too, say it again.`);
  const big = s.refused["too-big"] ?? 0;
  if (big > 0) out.push(`${n(big, "change is", "changes are")} too big to send (over 1 MB), and only on this computer.`);
  // Told elsewhere, or put right by itself: an undo that came too late, what was erased meanwhile, a night another
  // computer took over, a delete taken back before it left, what is hidden for saying nearly what a deleted memory did.
  const kept = sum(s.refused) - big - ["too-late", "erased", "night-taken", "undone", LIKE_HERE].reduce((k, r) => k + (s.refused[r] ?? 0), 0);
  if (kept > 0) out.push(`${n(kept, "change", "changes")} couldn't be sent, and only this computer has ${kept === 1 ? "it" : "them"}.`);
  const folder = s.waiting["no-folder-for-project"] ?? 0;
  if (folder > 0) out.push(`${n(folder, "handoff waits", "handoffs wait")} for a project you haven't opened on this computer.`);
  // What comes for a memory on its 24 hours waits for no news: it lands with an undo, and goes with the erase.
  const wait = sum(s.waiting) - folder - (s.waiting["on-a-delete"] ?? 0) + (s.aside[OVERFLOW] ?? 0);
  if (wait > 0) out.push(`${n(wait, "change", "changes")} from your other computers ${wait === 1 ? "waits" : "wait"} for something that hasn't arrived yet.`);
  const newer = (s.aside["newer-format"] ?? 0) + (s.aside["unknown-kind"] ?? 0);
  if (newer > 0) out.push(`${n(newer, "change was", "changes were")} made by a newer Counterparts. ${newer === 1 ? "It is" : "They are"} kept, and will be read once this computer is updated.`);
  const odd = sum(s.aside) - newer - (s.aside[OVERFLOW] ?? 0);
  if (odd > 0) out.push(`${n(odd, "change", "changes")} from your other computers couldn't be used here. ${odd === 1 ? "It is" : "They are"} kept, and tried again when Counterparts is updated.`);
  if (s.clashes > 0) out.push(`${n(s.clashes, "time", "times")} two computers changed the same thing. One version is in use; the other is kept.`);
  return out.map((l) => (l === NO_SYNC_HERE ? l : inTheirWords(l, route)));
}

/** Did the last round not reach the account? */
export const syncStopped = (store: Store): boolean => store.syncRead((t) => t.on() && troubleOf(t) !== null) === true;

/** Does a person have something to do? */
export function syncNeedsYou(s: SyncState): boolean {
  return s.on && !s.account && (!s.signedIn || (s.trouble !== null && fixOf(s.trouble) !== null));
}

/**
 * THIS COMPUTER'S SIGN-IN WAS LOST, said once and not only to who asks: they
 * would notice it by what is missing. Again only after a sign-in that worked.
 */
export function signInLost(store: Store): { readonly line: string; told(): void } | null {
  const lost = store.syncRead((t) => (t.on() && t.get(ROUND.LOST_TOLD) === undefined ? (((is) => (is === "moved" || is === "blocked" ? is : troubleOf(t)?.code))(signInOf(store).is)) : undefined));
  if (typeof lost !== "string" || !["token", "signed-out", "moved", "blocked", "other-account", "no-account"].includes(lost)) return null;
  return {
    line: inTheirWords(lost === "blocked" ? `Sync has stopped: ${stopped(lost).words}. Nothing is lost. ${stopped(lost).fix ?? ""}.` : `Sync has stopped: ${stopped(lost === "signed-out" ? "token" : lost).words}. Nothing is lost, and new memories stay here until you sign in again. Run \`counterparts sync --on\`.${lost === "token" ? ` ${CLOSING}.` : ""}`),
    told: () => store.syncStep((t) => t.set(ROUND.LOST_TOLD, String(store.now()))),
  };
}
