/**
 * THE STANDING QUESTION (2026-12-23, hosted; `McpServerOptions.settleNight`, lightly held).
 *
 * Since DIR2 (2026-12-01) a new hosted account writes no dreaming setting and reads `ask`: a night runs only on the
 * person's yes. That stays. What it cost: the same question on every day that owed a night, and no night ever for
 * someone who doesn't answer it. So a person who NEVER CHOSE is asked something a yes or a no settles
 * (`server-words.ts#claudeAiSettleLine`): yes writes `auto`, no writes `off`. No answer asks again after a week, then
 * a month after that, and monthly from there, each time only on a day that owes a night.
 *
 * WHO "never chose" is: no setting written. An `ask` that IS written is someone's word ("ask first", or "ask me each
 * day"), and keeps the daily question.
 *
 * ON AUTOMATIC WITH NO CHOICE ON RECORD (`asksToKeep`): accounts made before 2026-12-01 were given `auto`, so nobody
 * knows whether they want it, and Claude skips their nights far more than those of people who asked for it. They are
 * asked whether to KEEP it (`claudeAiKeepLine`). Their nights go on as they are until they answer (the one the asking
 * chat would have run goes to that day's next chat, or the next day's); yes records the
 * choice, no turns it off. No answer is asked once more after about three months, then never: unlike the undecided,
 * who get no nights until they say yes, they lose nothing by not answering. The record can miss a real choice, so the
 * words never say there was none.
 *
 * KEPT as one meta row, the times asked and the last day. No schema change; an older build ignores the row and asks
 * daily, as it did, and a newer one after it goes on from where the row stands.
 */
import { DREAM_ASK_EVENT, DREAMING_CHOSEN_KEY, DREAMING_SETTING_KEY, DREAMING_SETTINGS } from "../../core/dream/index.js";
import type { DreamOffer } from "../../core/dream/index.js";
import type { Store } from "../../core/store/index.js";

interface Meta {
  getMeta(key: string): string | undefined;
  setMeta(key: string, value: string): unknown;
}
type Log = Pick<Store, "eventLog">;

/** `{ asks, last }`: how many times the standing question went out, and the last local day it did. */
export const SETTLE_ASKED_KEY = "dream.settle-asked";

/** Quiet days after the first asking, the second, and so on; the last one repeats. CAL. */
export const SETTLE_WAIT_DAYS: readonly number[] = [7, 30];

/**
 * Is this offer the standing question's? Not when the person has chosen, and not for a night already started: one they
 * (or their routine) began and that was cut off is offered in today's words, to finish it.
 */
export function asksToSettle(store: Pick<Meta, "getMeta">, offer: Pick<DreamOffer, "setting" | "resumes" | "reflects" | "priorAt">): boolean {
  if (offer.setting !== "ask" || offer.resumes !== null || offer.reflects !== null || offer.priorAt !== null) return false;
  return !(DREAMING_SETTINGS as readonly string[]).includes((store.getMeta(DREAMING_SETTING_KEY) ?? "").trim());
}

/** Quiet days before someone already on automatic is asked again; after the last of these, never. CAL. */
export const KEEP_WAIT_DAYS: readonly number[] = [90];

/**
 * Did the person choose the setting they are on, as far as this store knows? The kept word first (`DREAMING_CHOSEN_KEY`);
 * for a choice made before that key, the `dream.ask` row (`by`: a chat's or the owner's own, never an upgrade's).
 * Throws nothing: a log that won't read counts as chosen, so nobody is asked on a failure.
 */
export function choiceOnRecord(store: Meta & Log): boolean {
  try {
    if (store.getMeta(DREAMING_CHOSEN_KEY) !== undefined) return true;
    const found = store.eventLog({ name: DREAM_ASK_EVENT }).some((e) => {
      const p = JSON.parse(e.payload ?? "null") as { state?: unknown; by?: unknown } | null;
      return p?.state === "setting" && (p.by === "session" || p.by === "owner");
    });
    // Kept from here on, before the log's sweep takes the row.
    if (found) store.setMeta(DREAMING_CHOSEN_KEY, store.getMeta(DREAMING_SETTING_KEY) ?? "");
    return found;
  } catch {
    return true;
  }
}

/** Is this offer a night on automatic that nobody is on record as having chosen, with its question due on day `at`? */
export function asksToKeep(store: Meta & Log, offer: Pick<DreamOffer, "headless" | "resumes" | "reflects" | "priorAt" | "at">): boolean {
  if (!offer.headless || offer.resumes !== null || offer.reflects !== null || offer.priorAt !== null) return false;
  const was = asked(store);
  if (was !== null) {
    const wait = KEEP_WAIT_DAYS[was.asks - 1];
    if (wait === undefined || Math.round((Date.parse(offer.at) - Date.parse(was.last)) / 86_400_000) < wait) return false;
  }
  return !choiceOnRecord(store);
}

/** The row, or null when it was never asked (or the row won't read). */
function asked(store: Pick<Meta, "getMeta">): { asks: number; last: string } | null {
  try {
    const v = JSON.parse(store.getMeta(SETTLE_ASKED_KEY) ?? "null") as { asks?: unknown; last?: unknown } | null;
    if (v === null || typeof v.asks !== "number" || !(v.asks >= 1) || typeof v.last !== "string" || !Number.isFinite(Date.parse(v.last))) return null;
    return { asks: v.asks, last: v.last };
  } catch {
    return null;
  }
}

/** May the standing question go out on local day `at` (`YYYY-MM-DD`)? */
export function settleAskDue(store: Pick<Meta, "getMeta">, at: string): boolean {
  const was = asked(store);
  if (was === null) return true;
  const quiet = Math.round((Date.parse(at) - Date.parse(was.last)) / 86_400_000);
  // Dated more than a day ahead is a clock since put right, not a wait (a day is a time zone changed).
  if (quiet < -1) return true;
  return quiet >= (SETTLE_WAIT_DAYS[Math.min(was.asks, SETTLE_WAIT_DAYS.length) - 1] ?? 30);
}

/** The question went out on local day `at`. */
export function noteSettleAsked(store: Meta, at: string): void {
  store.setMeta(SETTLE_ASKED_KEY, JSON.stringify({ asks: (asked(store)?.asks ?? 0) + 1, last: at }));
}
