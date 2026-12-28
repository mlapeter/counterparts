/**
 * WHICH APP WROTE IT (2026-12-26): one row for each dream begun or resumed, each reflection begun and each self page
 * written through a memory server: the app's own name, its host and the session. The dream, reflection and page rows
 * keep only a session id, whose own record goes after a week, so nothing said later which app it had been.
 *
 * META ROWS, like the build log (`store/operational.ts#BUILD_LOG_PREFIX`), not events: nothing sweeps them, and no feed
 * or count reads them, in this build or in an earlier one that opens the store. Never any memory text.
 */
import type { CounterpartEvent } from "../../core/counterpart-types.js";
import type { Store } from "../../core/store/index.js";

/** `wrote.<when, ms>.<what>.<id>`, so the rows sort by time. */
export const WROTE_PREFIX = "wrote.";

const WHAT: ReadonlyMap<string, "dream" | "reflection" | "page"> = new Map([
  ["dream.begun", "dream"],
  ["reflection.begun", "reflection"],
  ["self.page.revised", "page"],
]);

export interface Wrote {
  readonly at: number;
  readonly what: "dream" | "reflection" | "page";
  readonly ref: string;
  /** A dream taken up again where it stopped. */
  readonly resumed?: true;
  /** The page's version. */
  readonly version?: number;
  /** The name the app gave itself at `initialize`; null when it gave none. */
  readonly app: string | null;
  readonly host: string;
  /** Null when the write named no session and none was known. */
  readonly session: string | null;
}

/** What such an event says was written, or null for every other event. */
export function wroteOf(e: CounterpartEvent): Pick<Wrote, "what" | "ref" | "resumed" | "version"> | null {
  const what = WHAT.get(e.name);
  if (what === undefined || e.ref === undefined) return null;
  const version = e.data?.["version"];
  return { what, ref: e.ref, ...(e.data?.["resumed"] === true ? { resumed: true as const } : {}), ...(typeof version === "number" ? { version } : {}) };
}

/** An app's name as it is kept: letters, digits and plain punctuation, on one line, at most 60 characters. */
export function appName(raw: string | null | undefined): string | null {
  const plain = [...(raw ?? "").replace(/[^\p{L}\p{N} ._/@()+-]+/gu, " ").replace(/ +/g, " ").trim()].slice(0, 60).join("").trim();
  return plain === "" ? null : plain;
}

export function recordWrote(store: Pick<Store, "setMeta">, w: Wrote): void {
  store.setMeta(`${WROTE_PREFIX}${String(w.at)}.${w.what}.${w.ref}`, JSON.stringify(w));
}

/** Every such row, oldest first; one that will not read is left out. A read. */
export function wroteLog(store: Pick<Store, "metaWithPrefix">): Wrote[] {
  const out: Wrote[] = [];
  for (const value of store.metaWithPrefix(WROTE_PREFIX).values()) {
    try {
      out.push(JSON.parse(value) as Wrote);
    } catch {
      /* left out */
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
