/** One handler per kind, those that belong together in one file. Complete from the start, so no builder edits this table. */
import { takeErase, takeFound, takeHold, takeRelease } from "../deletes.js";
import { takePage } from "../page.js";
import { cardRevise, cardSave, support } from "./cards.js";
import { handoffRetire, handoffWrite } from "./handoffs.js";
import { markAbout, markCore, markFeelings, markTags, markTraits, setting, tagMerge, use } from "./marks.js";
import { nightUndone } from "./night-undone.js";
import { night } from "./night.js";
import { projectJoin } from "./project-join.js";
import { reflection } from "./reflection.js";
import { remindDone, remindMove, remindTold } from "./reminders.js";
import { archive, flag, journalAppend, revise, same, save, settle, settleUndo, supersede, supersedeUndo } from "./words.js";
import type { Handlers } from "../apply.js";

export const HANDLERS: Handlers = {
  save,
  "journal.append": journalAppend,
  same,
  revise,
  supersede,
  "supersede.undo": supersedeUndo,
  archive,
  flag,
  settle,
  "settle.undo": settleUndo,
  // A delete asked for on another computer, hidden here at once; its undo, in time; its erase; and what another found that still says it (E).
  hold: ({ store, tables, payload, receivedAt, action }) => takeHold(store, tables, payload, receivedAt, action.id),
  release: ({ store, tables, payload }) => takeRelease(store, tables, payload),
  erase: ({ store, tables, payload, seq, action }) => takeErase(store, tables, payload, action.at, action.id, seq),
  "delete.found": ({ store, tables, payload, action }) => takeFound(store, tables, payload, action.id),
  "handoff.write": handoffWrite,
  "handoff.retire": handoffRetire,
  "remind.move": remindMove,
  "remind.done": remindDone,
  "remind.told": remindTold,
  "page.write": takePage,
  "card.save": cardSave,
  "card.revise": cardRevise,
  support,
  "mark.about": markAbout,
  "mark.tags": markTags,
  "mark.feelings": markFeelings,
  "mark.traits": markTraits,
  "mark.core": markCore,
  "tag.merge": tagMerge,
  use,
  "project.join": projectJoin,
  night,
  reflection,
  "night.undone": nightUndone,
  setting,
};
