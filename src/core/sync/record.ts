/**
 * THE RECORDER: what a write door calls so that what it did travels. It runs
 * INSIDE the door's transaction (`Store#withAction`), so the change and its
 * action land together or not at all.
 *
 * A DOOR IS WHERE SOMEBODY DID SOMETHING: a `remember`, a correction, a delete,
 * a step of a night. The store's own row methods (`put`, `revise`) never
 * record, because one act is several of those and the librarian uses them too.
 * So nothing is recorded twice, and nothing is recorded that nobody did.
 *
 * IT NEVER FAILS A WRITE over what it finds in a draft. A draft that holds a
 * folder's path or a lived-day number is kept in the queue without its payload,
 * `refused`, with the place it was found: that change doesn't travel, and the
 * memory is saved.
 */
import { randomBytes } from "node:crypto";

import { needsOf, wordsOf } from "./kinds.js";
import { settingTravels } from "./defaults.js";
import { strayIn } from "./travel.js";
import { blanked } from "./tables.js";
import { ENTRY_FORMAT } from "./types.js";
import type { SyncTables } from "./tables.js";
import type { ActionDraft, ActionId, ActionKind, AnyAction, CalendarDate, ComputerId, Instant, Payloads, Ref } from "./types.js";

export interface SyncRecorder {
  /** Queue one action. Null when it stays on this computer, or is already there. */
  record(draft: ActionDraft): ActionId | null;
}

export function newActionId(): ActionId {
  return `act_${randomBytes(16).toString("hex")}`;
}

/** A night's result: fixed by the date and the step's own name, so the computer that takes a night over mints the same ones. */
export function nightActionId(date: CalendarDate, step: string): ActionId {
  return `ngt_${date}_${step}`;
}

/** A row the first merge read: fixed by the computer and the row, so reading it again after a cut adds nothing. */
export function mergeActionId(computer: ComputerId, what: string): ActionId {
  return `mrg_${computer}_${what}`;
}

/** The recorder over one store's tables. Inside a write only. `stays`: does this keep to this computer; the store asks its folder too. */
export function recorderOver(tables: SyncTables, now: () => Instant, stays: (r: Ref) => boolean = (r) => tables.staysHere(r)): SyncRecorder {
  return {
    record(draft) {
      const computer = tables.computer();
      if (computer === null) return null;
      const kind: ActionKind = draft.kind;
      if (draft.kind === "setting" && !settingTravels(draft.payload.key)) return null;
      const payload = draft.payload as Payloads[typeof kind];
      const needs: readonly Ref[] = draft.needs ?? needsOf(kind, payload);
      const words: readonly Ref[] = draft.words ?? wordsOf(kind, payload);
      if ([...needs, ...words].some(stays)) return null;
      const at = now();
      const action: AnyAction = {
        id: draft.id ?? newActionId(),
        computer,
        at: draft.at ?? at,
        format: ENTRY_FORMAT,
        kind,
        needs,
        words,
        ...(draft.night === undefined ? {} : { night: draft.night }),
        payload,
      };
      const stray = strayIn(payload);
      if (!tables.enqueue(stray === null ? action : blanked(action), at)) return null;
      if (stray === null) return action.id;
      tables.markRefused(action.id, `must-not-travel:${stray}`, at);
      return null;
    },
  };
}

/** A draft of the reader's as the entry it becomes. */
export function envelope(draft: ActionDraft, computer: ComputerId, now: Instant): AnyAction {
  return {
    id: draft.id as string,
    computer,
    at: draft.at ?? now,
    format: ENTRY_FORMAT,
    kind: draft.kind,
    needs: draft.needs ?? needsOf(draft.kind, draft.payload as never),
    words: draft.words ?? wordsOf(draft.kind, draft.payload as never),
    payload: draft.payload,
    ...(draft.night === undefined ? {} : { night: draft.night }),
  };
}
