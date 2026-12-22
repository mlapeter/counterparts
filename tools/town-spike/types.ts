/**
 * TOWN SPIKE: what a generator of invented lives hands the runner.
 *
 * A life is a calendar of sessions. In a session the person says things (turns)
 * and the counterpart writes things down (saves). Beside them travels a hidden
 * key the memory never sees: what each turn really needed, which facts have been
 * replaced, and which should have faded. Everyone here is invented.
 */
export type About = "me" | "us" | "owner" | "work" | "world";

/** One thing the counterpart may write down. `key` is hidden: never put it in any text. */
export interface Fact {
  readonly key: string;
  /** Hidden: the thread of life it belongs to (a project, a person, a habit, "misc:..." for one-offs). */
  readonly topic: string;
  readonly title: string;
  /** Plain prose, 1 to 4 sentences. May name an earlier memory as `{{KEY}}`; the runner swaps in its real memory id. */
  readonly body: string;
  readonly kind: "fact" | "person" | "entity" | "skill" | "place" | "self";
  readonly about: About;
  readonly saidBy: "owner" | "self" | "inferred";
  readonly tags?: readonly string[];
  /** The writer's claimed importance, 0 to 1. Leave out for most. */
  readonly claimed?: number;
  /** Key of the fact this one makes out of date (the colour WAS sage, now navy). From the moment this is saved, that one is stale. */
  readonly replaces?: string;
  /** YYYY-MM-DD. After this it has no business coming up unless a turn wants it. Leave out when it stays relevant. */
  readonly deadAfter?: string;
}

export interface TurnEvent {
  readonly t: "turn";
  /** What the person types. */
  readonly text: string;
  /** Hidden: the topic it is about; null for small talk, acknowledgements, "go ahead". */
  readonly topic: string | null;
  /** Hidden: keys of the facts (saved in an EARLIER session) that would truly help here. Empty for most turns. Always the current version, never a replaced one. */
  readonly wants: readonly string[];
}

export interface SaveEvent {
  readonly t: "save";
  readonly fact: string;
}

export interface Session {
  /** A made-up absolute path, e.g. /town/a07/shop. Never created on disk. */
  readonly folder: string;
  readonly events: readonly (TurnEvent | SaveEvent)[];
}

export interface Day {
  readonly date: string;
  readonly sessions: readonly Session[];
}

export interface Life {
  readonly id: string;
  readonly facts: readonly Fact[];
  /** Ascending dates; days with no session are left out. */
  readonly days: readonly Day[];
}

/** Same `index` and `weeks`, same life, always. */
export type Generator = (index: number, weeks: number) => Life;
