/** One handler per kind, those that belong together in one file. Complete from the start, so no builder edits this table. */
import { cardRevise, cardSave, support } from "./cards.js";
import { deleteFound } from "./delete-found.js";
import { erase } from "./erase.js";
import { handoffRetire, handoffWrite } from "./handoffs.js";
import { hold } from "./hold.js";
import { markAbout, markCore, markFeelings, markTags, markTraits, setting, tagMerge, use } from "./marks.js";
import { nightUndone } from "./night-undone.js";
import { night } from "./night.js";
import { pageWrite } from "./page-write.js";
import { projectJoin } from "./project-join.js";
import { reflection } from "./reflection.js";
import { release } from "./release.js";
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
  hold,
  release,
  erase,
  "delete.found": deleteFound,
  "handoff.write": handoffWrite,
  "handoff.retire": handoffRetire,
  "remind.move": remindMove,
  "remind.done": remindDone,
  "remind.told": remindTold,
  "page.write": pageWrite,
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
