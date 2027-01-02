/**
 * THE ACTIONS THAT TRAVEL between a person's computers (2027-01-01, the
 * shape of two-way sync). Types and names only: nothing here reads or writes.
 *
 * ONE ACTION IS ONE THING SOMEBODY DID, as the door wrote it: a save, a
 * correction, a delete, a use. It is not a row write, and it is not a diff.
 * What a door carried over from an earlier memory (feelings, a date, the
 * writer's fields) is IN the payload, so no computer works it out again from
 * its own copy.
 *
 * TWO THINGS NEVER TRAVEL: a lived-day number (each store counts its own days
 * lived, so one means nothing anywhere else) and a folder's path. Dates and
 * instants travel, and a project travels as its git address. `travel.ts` is
 * the one filter, and `record.ts` refuses a draft that still holds either.
 */
import type { First, Name } from "./named.js";
import type { UseTier } from "../physics/index.js";
import type { AboutMark, AboutSetter, MemoryStatus, SaidBy } from "../store/marks.js";
import type { BirthRoute, SubjectKind } from "../store/operational.js";
import type { ProseType } from "../store/prose.js";
import type { Kind, MemorySource, Salience } from "../types.js";

/**
 * THE ENTRY'S OWN FORMAT NUMBER, apart from the store's: raised when an
 * existing payload changes its meaning. An entry with a higher one is set
 * aside and tried again after an update. A NEW KIND does not raise it: an
 * unknown kind is set aside by itself.
 */
export const ENTRY_FORMAT = 1;

/**
 * WHAT THIS BUILD CAN DO ABOUT SYNC, apart from both formats: 0 is the shape
 * alone, which records nothing. Raised when a build starts recording more.
 * The store keeps the highest level that has written to it (`writerLevel`), so
 * an older build sharing a synced store leaves a mark instead of a silent gap
 * (`tables.ts#noteUnrecorded`).
 */
export const SYNC_LEVEL = 1;

// ── ids ─────────────────────────────────────────────────────────────────────

/**
 * An action's id, minted ONCE, stored with it and reused on every retry.
 * `act_` is random. The other two are FIXED by what made them, so making them
 * again makes the same id: `ngt_<night>_<step>` (a night's result) and
 * `mrg_<computer>_<what>` (a row the first merge read).
 */
export type ActionId = string;
/** `cmp_` and random, minted when a computer first turns sync on. Never the machine's name. */
export type ComputerId = string;
/** `log_` and random. A reset or a restored log gets a new one. */
export type LogId = string;
/** Any engine id: a memory's (`mem_`, `epi_`, `sch_`), a dream's, a pair's. */
export type Ref = string;
/** UTC ms. */
export type Instant = number;
/** `YYYY-MM-DD`, the author's own calendar. */
export type CalendarDate = string;
/** A project's git address, normalized (`github.com/owner/repo`). Never a path. */
export type ProjectAddress = string;
/** sha-256 of a body, as `store/prose.ts#hashText` makes it. Only ever of words that are still there to read. */
export type WordsHash = string;

// ── the envelope ────────────────────────────────────────────────────────────

export interface Envelope<K extends string, P> {
  readonly id: ActionId;
  readonly computer: ComputerId;
  /** When the author did it, by the author's clock. Every rule that picks a later one reads this. */
  readonly at: Instant;
  readonly format: number;
  readonly kind: K;
  /** Ids that must be here before it can be applied. It waits until they are. */
  readonly needs: readonly Ref[];
  /**
   * THE MEMORIES WHOSE WORDS THE PAYLOAD CARRIES. Erasing one blanks the
   * payload everywhere it is kept: the queue, the log, the set-aside list. In
   * the envelope and not worked out from the payload, so that a build, or a
   * server, that doesn't know the kind can still blank it.
   */
  readonly words: readonly Ref[];
  /** The night it is a result of, when it is one. */
  readonly night?: string;
  /** Null once blanked: the entry keeps its place and its envelope, never its words. */
  readonly payload: P | null;
}

// ── parts several payloads share ────────────────────────────────────────────

export interface FeelingAsWritten {
  readonly id: Ref;
  readonly whose: string;
  readonly core: string;
  readonly emotion: string;
  readonly otherWord: string | null;
  readonly strength: number;
  readonly valence: number | null;
  /** Another feeling's id on the same memory. */
  readonly beneath: Ref | null;
  readonly carriedBy: string;
  readonly source: string | null;
  readonly model: string | null;
  readonly at: Instant;
  /** The date it was recorded after the moment, or null. */
  readonly recordedLater: CalendarDate | null;
  /** The memories it was copied from, when it has words: theirs, so they go with their erase (`made-from.ts#copiedFrom`). */
  readonly from?: readonly Ref[];
}

export interface TraitAsWritten {
  readonly id: Ref;
  readonly axis: string;
  readonly toward: string;
  readonly strength: number;
  readonly carriedBy: string;
  readonly source: string | null;
  readonly model: string | null;
  readonly at: Instant;
}

export interface TagAsWritten {
  readonly tag: string;
  readonly via: string;
}

/** An earlier version of a memory's words. Only the first merge sends them. */
export interface VersionAsWritten {
  readonly reason: string;
  readonly title: string | null;
  readonly body: string;
  readonly meta: Readonly<Record<string, unknown>>;
  readonly learnedOn: CalendarDate;
  readonly happenedOn: string | null;
  readonly eventDate: string | null;
  readonly occurredOn: string | null;
  readonly saidBy: SaidBy | null;
  readonly status: MemoryStatus | null;
  readonly model: string | null;
  /** When these words were written; null on rows from before instants were kept. */
  readonly writtenAt: Instant | null;
  /** When they stopped being current. */
  readonly archivedAt: Instant;
}

/**
 * WHAT A LIVED MEMORY HAD GATHERED before the two stores met. Only the first
 * merge sends it: after that, uses travel as `use` marks and each computer does
 * its own arithmetic. No lived-day number: `lastUsedOn` is a date or null.
 */
export interface StrengthCarried {
  readonly uses: number;
  readonly reinforcedDays: number;
  readonly consolidated: boolean;
  readonly promotedIdentity: boolean;
  readonly protected: boolean;
  readonly legacy: boolean;
  readonly fade: number;
  readonly lastUsedOn: CalendarDate | null;
  /** Each return it counted, by its date: what its durability and the core's lanes are made of. */
  readonly returned?: readonly { readonly on: CalendarDate; readonly source: string; readonly weight: number; readonly session: string | null }[];
}

/** For a memory sent again whole: when it was born, and when and where each field that changed last did, as the sender counts it (`handlers/land.ts`). */
export interface ChangedThere {
  readonly born: Instant;
  readonly fields: readonly { readonly field: string; readonly at: Instant; readonly computer: ComputerId | null; readonly said?: Instant }[];
}

/** Whose a memory is, as far as the sender knows: the markings nothing has replaced, and the names of the replaced ones (`handlers/about.ts`). */
export interface AboutSaid {
  readonly heads: readonly { readonly name: string; readonly at: Instant; readonly about: AboutMark; readonly by: AboutSetter }[];
  readonly gone: readonly string[];
}

/** A memory, a card or a chapter as its door wrote it, whole. */
export interface MemoryAsWritten {
  readonly id: Ref;
  readonly type: ProseType;
  readonly kind: Kind;
  readonly title: string | null;
  readonly body: string;
  readonly learnedOn: CalendarDate;
  readonly happenedOn: string | null;
  readonly eventDate: string | null;
  readonly occurredOn: string | null;
  readonly saidBy: SaidBy | null;
  readonly status: MemoryStatus | null;
  readonly model: string | null;
  readonly source: MemorySource | null;
  readonly about: AboutMark | null;
  readonly aboutBy: AboutSetter | null;
  readonly salience: Salience;
  readonly subjectKind: SubjectKind | null;
  readonly birthRoute: BirthRoute | null;
  readonly confidence: number | null;
  readonly origin: { readonly session: string | null; readonly ref: string | null; readonly spanHash: string | null };
  /** The project of the folder it was written in; null when the folder has no git address. */
  readonly project: ProjectAddress | null;
  /** Through `travel.ts#travelMeta`: no lived days, no paths. */
  readonly meta: Readonly<Record<string, unknown>>;
  readonly tags: readonly TagAsWritten[];
  readonly feelings: readonly FeelingAsWritten[];
  readonly traits: readonly TraitAsWritten[];
  /** Cards the writer NAMED. Links the words make are made again on arrival. */
  readonly subjects: readonly Ref[];
}

// ── one payload per kind ────────────────────────────────────────────────────

/** Out of recall, for what reason and since when. */
export interface ArchivedThere {
  readonly reason: string;
  readonly at: Instant;
}

/** `rows`: what says a deleted memory as it stands; `parts`: of what else, only that part does (`delete-keys.ts#asSaid`). Ids, for a computer that has nothing to find them by. */
interface SaysIt {
  readonly rows?: readonly Ref[];
  readonly parts?: readonly { readonly id: Ref; readonly what: "text" | "before" | "title" | "why"; readonly at?: Instant; readonly by?: ComputerId; readonly said?: Instant }[];
}

export interface Payloads {
  // Saving
  /** `archived`: it is out of recall where it is sent from, and comes that way to a store that never had it. `names`: the other ids it goes by, when two computers each had it and became one. What was done to it under any of them is done to it. */
  /** `again`: memories with these same words that were there already, in recall or not, where this was said (`said-again.ts`). */
  save: { readonly memory: MemoryAsWritten; readonly names?: readonly Ref[]; readonly again?: readonly Ref[]; readonly earlier?: readonly VersionAsWritten[]; readonly strength?: StrengthCarried; readonly archived?: ArchivedThere; readonly changed?: ChangedThere; readonly marks?: AboutSaid };
  /** What was added at the end of a session's journal. `before` is the hash of the body it was added to. */
  "journal.append": { readonly id: Ref; readonly added: string; readonly before: WordsHash; readonly meta: Readonly<Record<string, unknown>>; readonly model: string | null };
  /** Two tellings of one thing. Joined whichever way round they arrive. */
  same: { readonly later: Ref; readonly earlier: Ref; readonly via: "relay" | "night" };

  // Changing
  /** A correction in place. Absent keeps, null clears. `saw` is the hash of the words the writer had read. */
  revise: {
    readonly id: Ref;
    readonly saw: WordsHash;
    /** When what it was written over had been made, as its author had it (`handlers/land.ts`). */
    readonly after?: Instant;
    readonly title?: string | null;
    readonly body?: string;
    readonly meta?: Readonly<Record<string, unknown>>;
    readonly learnedOn?: CalendarDate;
    readonly happenedOn?: string;
    readonly eventDate?: string | null;
    readonly occurredOn?: string | null;
    readonly saidBy?: SaidBy | null;
    readonly status?: MemoryStatus | null;
    readonly model: string | null;
    readonly reason: string;
  };
  /** An old memory gives way to a newer one. The newer one is its own `save`. */
  supersede: { readonly old: Ref; readonly by: Ref; readonly saw: WordsHash; readonly reason: string; readonly first?: First };
  /** `by` null: it was out of recall with nothing in its place, for `reason`. */
  "supersede.undo": { readonly old: Ref; readonly by: Ref | null; readonly reason: string; /** Which one is taken back (`named.ts`). Without it nothing is. */ readonly of?: Name; /** For a forgotten one said again: how much it matters, with what was said of it then. */ readonly salience?: Salience };
  /** A person's or a session's own archive. The librarian's never travels (`defaults.ts`). */
  archive: { readonly id: Ref; readonly reason: string; readonly first?: First };

  // Two memories that disagree
  flag: { readonly pair: Ref; readonly a: Ref; readonly b: Ref; readonly source: string };
  settle: {
    readonly pair: Ref;
    readonly a: Ref;
    readonly b: Ref;
    readonly how: string;
    readonly holds: Ref | null;
    readonly over: Ref | null;
    readonly actor: string;
    readonly why: string | null;
    /** Was the one it is over taken out of recall with it? */
    readonly archived: boolean;
    /** The name it was first given, when this is its row read again. */
    readonly first?: First;
  };
  "settle.undo": {
    readonly pair: Ref;
    readonly a: Ref;
    readonly b: Ref;
    readonly actor: string;
    readonly why: string | null;
    /** True: nobody had settled it, and what was only proposed or flagged is withdrawn. Left out: a settle is undone. */
    readonly withdrawn?: boolean;
    /** Which settle is taken back (`named.ts`). Without it, unless `withdrawn`, nothing is. */
    readonly of?: Name;
  };

  // Deleting. Ids only: these three never carry a word of what went.
  /**
   * Hidden everywhere at once. `heldAt` is the FIRST ask's, so a second buys no second day. `with`: the memory it went with.
   * It says what an `erase` does of the rows that say it, where the others never had the memory: who deleted it may not come back.
   */
  hold: { readonly id: Ref; readonly heldAt: Instant; readonly with: Ref | null; readonly unnamed: boolean } & SaysIt;
  release: { readonly id: Ref; readonly heldAt: Instant };
  erase: { readonly id: Ref; readonly heldAt: Instant | null } & SaysIt;
  /** What another computer found that still says a deleted memory. Ids there, never words. */
  "delete.found": { readonly id: Ref; readonly also: readonly { readonly id: Ref; readonly how: "copy" | "gist" | "version" | "card" | "journal" | "only-there" }[] };

  // Handoffs
  /** Filed under the git address, one per session. `earlier`: the entry a rewrite kept. */
  "handoff.write": { readonly memory: MemoryAsWritten; readonly project: ProjectAddress; readonly session: string | null; readonly rewrite: { readonly saw: WordsHash; readonly earlier: MemoryAsWritten | null } | null };
  "handoff.retire": { readonly id: Ref; readonly project: ProjectAddress; readonly reason: string };

  // Reminders
  /** `to` null is a cancel. `successor`: the new memory a move made, which is its own `save`. */
  "remind.move": { readonly id: Ref; readonly from: string | null; readonly to: string | null; readonly successor: Ref | null; readonly meta: Readonly<Record<string, unknown>> };
  "remind.done": { readonly id: Ref; readonly meta: Readonly<Record<string, unknown>> };
  /** Said today. Without it both computers say it. */
  "remind.told": { readonly id: Ref; readonly window: string; readonly on: CalendarDate; readonly state: "fired" | "suppressed" | "expired"; /** One said outright: which of its beats (`prospective#claimPlain`), or `crossed` for one said in another folder. */ readonly beat?: string };

  // The self page. Addressed as THE page, never by an id: each store's has its own.
  "page.write": {
    readonly title: string | null;
    readonly body: string;
    /** The hash of the page its writer had read, or null for a first page. */
    readonly saw: WordsHash | null;
    readonly by: string;
    readonly reason: string;
    readonly cleared: boolean;
    readonly meta: Readonly<Record<string, unknown>>;
    readonly model: string | null;
  };

  // People's cards
  "card.save": { readonly memory: MemoryAsWritten; readonly names?: readonly Ref[]; readonly name: string; readonly aliases: readonly string[]; readonly earlier?: readonly VersionAsWritten[]; readonly strength?: StrengthCarried; readonly archived?: ArchivedThere; readonly changed?: ChangedThere };
  "card.revise": { readonly id: Ref; readonly saw: WordsHash; readonly after?: Instant; readonly title?: string | null; readonly body?: string; readonly aliases?: readonly string[]; readonly subjectKind?: SubjectKind | null; readonly model: string | null; readonly reason: string };
  /** What a belief rests on. `filed` false takes one off. */
  support: { readonly belief: Ref; readonly memory: Ref; readonly stance: "support" | "contrary"; readonly route: string; readonly filed: boolean };

  // Marks on a memory. Adds are joined; a decision of the owner's is the last one in the log.
  "mark.about": { readonly id: Ref; readonly about: AboutMark; readonly by: AboutSetter; readonly why: string | null; readonly marks?: AboutSaid };
  "mark.tags": { readonly id: Ref; readonly added: readonly TagAsWritten[]; readonly removed: readonly string[] };
  "mark.feelings": { readonly id: Ref; readonly feelings: readonly FeelingAsWritten[] };
  "mark.traits": { readonly id: Ref; readonly traits: readonly TraitAsWritten[] };
  /** The owner's keep or let-go for the core. */
  "mark.core": { readonly id: Ref; readonly action: "promoted" | "demoted" | "reaffirmed"; readonly reason: string | null; readonly actor: string };
  /** Two tags read as one, or not any more. */
  "tag.merge": { readonly alias: string; readonly tag: string; readonly via: string; readonly undone: boolean };

  // Uses: one mark per memory per day, the strongest of the day's (`store.creditMark`)
  use: { readonly id: Ref; readonly on: CalendarDate; readonly tier: UseTier; readonly session: string | null; readonly cued: boolean; /** The wake was showing it, so it earned no return there, and earns none anywhere. */ readonly onDisplay?: boolean };

  // Projects
  "project.join": { readonly address: ProjectAddress; readonly project: Ref; readonly via: string; readonly joined: boolean };

  // Nights. What a night DID to memories is ordinary actions carrying `night`; this is its record.
  night: {
    readonly id: Ref;
    readonly date: CalendarDate;
    readonly startedAt: Instant;
    readonly finishedAt: Instant | null;
    readonly title: string | null;
    readonly journal: string | null;
    readonly shown: readonly Ref[];
    readonly model: string | null;
    /** How many steps its results took, so another computer can tell a whole night from a cut-off one. */
    readonly steps: number;
  };
  reflection: {
    readonly id: Ref;
    readonly dream: Ref | null;
    readonly date: CalendarDate | null;
    readonly startedAt: Instant;
    readonly finishedAt: Instant | null;
    readonly questions: readonly string[];
    readonly shown: readonly Ref[];
    readonly entry: string | null;
    readonly entryId: Ref | null;
    readonly cites: readonly Ref[];
    readonly share: string | null;
    readonly shareCites: readonly Ref[];
    readonly shareState: "none" | "offered" | "carried" | "told";
    readonly model: string | null;
  };
  /** The computer that ran a night took it back. What it put right is ordinary actions of their own. */
  "night.undone": { readonly id: Ref; readonly date: CalendarDate };

  // The few named settings that travel (`defaults.ts#SETTINGS_THAT_TRAVEL`)
  setting: { readonly key: string; readonly value: string | null };
}

export type ActionKind = keyof Payloads;
export type Action<K extends ActionKind = ActionKind> = { [P in K]: Envelope<P, Payloads[P]> }[K];
/** An entry whose envelope reads and whose kind this build may not know. */
export type AnyAction = Envelope<string, unknown>;

/**
 * WHAT A DOOR HANDS THE RECORDER: everything but what the recorder mints (the
 * computer, the format, and the id unless a night or a merge fixed it).
 */
export type ActionDraft<K extends ActionKind = ActionKind> = {
  [P in K]: {
    readonly kind: P;
    readonly payload: Payloads[P];
    /** Left out: now, by the store's clock. The first merge and a night give the row's own. */
    readonly at?: Instant;
    readonly id?: ActionId;
    readonly night?: string;
    /** Left out: worked out from the payload (`kinds.ts`). */
    readonly needs?: readonly Ref[];
    readonly words?: readonly Ref[];
  };
}[K];
