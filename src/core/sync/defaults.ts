/**
 * THE RULES NOBODY HAD GIVEN YET, each with a default (2027-01-01). Every one
 * is a working default and open to change. Where there was no rule the answer
 * is the same: it stays on its own computer, or is set aside with its reason,
 * and nothing is destroyed.
 *
 *   A HANDOFF IN A FOLDER WITH NO GIT ADDRESS stays on its computer. There is
 *   nothing to file it under elsewhere that isn't a path.
 *
 *   A MEMORY SAVED IN A FENCED FOLDER (`adapters/scopes.ts`) stays on its
 *   computer, and so does everything done to it later. Taking the fence down
 *   later sends nothing by itself.
 *
 *   A FACT TRUE OF ONE COMPUTER ONLY ("installed here") travels like any other,
 *   the one default here that isn't "it stays": nothing in a memory says it is
 *   one, so keeping them back would mean guessing, and losing real ones. The `save` handler keeps the envelope's
 *   computer in its meta (`FROM_COMPUTER_META`), which is how a reader can tell.
 *
 *   UNDOING A NIGHT works on the computer that ran it. Anywhere else the undo
 *   is refused and says which computer to ask: what it needs is numbers only
 *   that store has. What it puts right there travels as ordinary actions.
 *
 *   NAMED SETTINGS stay, but for the few in `SETTINGS_THAT_TRAVEL`.
 *
 *   ROWS ALREADY ARCHIVED ON MERGE DAY: `MERGE_DAY_ARCHIVES`, by reason.
 */

/** Where an arriving memory keeps the id of the computer it was written on. */
export const FROM_COMPUTER_META = "fromComputer";
/** And its project, as a git address: this computer may have no folder for it. */
export const PROJECT_META = "projectAddress";

/** A `meta` key, or a key's beginning where it ends in a dot. Each is an answer the PERSON gave about the whole memory. */
export const SETTINGS_THAT_TRAVEL: readonly string[] = [
  // The first meeting happened, and what was answered: nobody is met twice.
  "onboarding.done",
  "onboarding.answers",
  // "These two tags are not the same."
  "schemas.tags.notSame.",
];

export function settingTravels(key: string): boolean {
  return SETTINGS_THAT_TRAVEL.some((k) => (k.endsWith(".") ? key.startsWith(k) : key === k));
}

/**
 * EVERY `archived_reason` the code writes (`leaving.ts#LEAVING`; a test holds
 * the two lists equal), and whether the other computer's live copy of the same
 * memory is archived too when two lived stores first meet.
 *
 * `travels`: a person or a session decided it. `stays`: the librarian or a
 * night did, from what its own store held; the archived row is not sent and the
 * other copy stays live. `erase`: it went as a delete.
 */
export const MERGE_DAY_ARCHIVES: Readonly<Record<string, "travels" | "stays" | "erase">> = {
  corrected: "travels",
  supersede: "travels",
  "replaced-by-declaration": "travels",
  "pressure-undone": "travels",
  "handoff-cleared": "travels",
  "removed-by-owner": "erase",
  "deleted-mention": "travels",
  "handoff-duplicate": "stays",
  "revised-by-pressure": "stays",
  "episode-regrown": "stays",
  "summary-duplicate": "stays",
  "faded-by-decay": "stays",
  "card-twin": "stays",
  "card-title": "stays",
  pruned: "stays",
  merged: "stays",
  "dream-merge": "stays",
  "dream-undone": "stays",
  "card-fact-replaced": "stays",
  "cards-night-undone": "stays",
};

/**
 * A reason the table doesn't name is somebody's own words, since it names every
 * one the code writes: a person or a session decided it, so it travels. (It
 * stayed until 2027-01-01, and then a computer that joined later never got the
 * memory, while what was done to it waited there for good.) None at all stays.
 */
export function mergeDayArchive(reason: string | null): "travels" | "stays" | "erase" {
  if (reason === null) return "stays";
  return (Object.hasOwn(MERGE_DAY_ARCHIVES, reason) ? MERGE_DAY_ARCHIVES[reason] : undefined) ?? "travels";
}
