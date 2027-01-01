/** One handler per kind, one file each. Complete from the start, so no builder edits this table. */
import { save } from "./save.js";
import { journalAppend } from "./journal-append.js";
import { same } from "./same.js";
import { revise } from "./revise.js";
import { supersede } from "./supersede.js";
import { supersedeUndo } from "./supersede-undo.js";
import { archive } from "./archive.js";
import { flag } from "./flag.js";
import { settle } from "./settle.js";
import { settleUndo } from "./settle-undo.js";
import { hold } from "./hold.js";
import { release } from "./release.js";
import { erase } from "./erase.js";
import { deleteFound } from "./delete-found.js";
import { handoffWrite } from "./handoff-write.js";
import { handoffRetire } from "./handoff-retire.js";
import { remindMove } from "./remind-move.js";
import { remindDone } from "./remind-done.js";
import { remindTold } from "./remind-told.js";
import { pageWrite } from "./page-write.js";
import { cardSave } from "./card-save.js";
import { cardRevise } from "./card-revise.js";
import { support } from "./support.js";
import { markAbout } from "./mark-about.js";
import { markTags } from "./mark-tags.js";
import { markFeelings } from "./mark-feelings.js";
import { markTraits } from "./mark-traits.js";
import { markCore } from "./mark-core.js";
import { tagMerge } from "./tag-merge.js";
import { use } from "./use.js";
import { projectJoin } from "./project-join.js";
import { night } from "./night.js";
import { reflection } from "./reflection.js";
import { nightUndone } from "./night-undone.js";
import { setting } from "./setting.js";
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
