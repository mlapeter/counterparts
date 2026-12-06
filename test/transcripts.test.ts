/**
 * TRANSCRIPT SOURCES (P8 §1, lane A, `core/transcripts/`): the interface's
 * in-memory and empty sources, and the folder fence every source is read
 * through. Synthetic turns only. No store, no files: nothing to clean up.
 */
import { describe, expect, test } from "bun:test";

import { NO_TRANSCRIPTS, fenced, memoryTranscripts } from "../src/core/transcripts/index.js";
import type { TranscriptTurn } from "../src/core/transcripts/index.js";

const DAY = 86_400_000;
const T0 = Date.parse("2026-11-01T09:00:00Z");

const turn = (session: string, seq: number, at: number, who: "owner" | "me", text: string): Omit<TranscriptTurn, "src"> => ({ session, seq, at, who, text });

const TURNS = [
  // Given out of order: the source orders by seq.
  turn("s-b", 1, T0 + DAY + 60_000, "me", "The glaze order is placed."),
  turn("s-a", 0, T0, "owner", "Can we fire the kiln on Friday?"),
  turn("s-a", 1, T0 + 60_000, "me", "Friday works; I will check the seal first."),
  turn("s-b", 0, T0 + DAY, "owner", "Order more celadon glaze."),
  turn("s-c", 0, T0 + 2 * DAY, "owner", "A note in a folder that is off."),
];

const FOLDERS = { "s-a": "/work/studio", "s-b": "/work/studio", "s-c": "/work/private" };

describe("memoryTranscripts", () => {
  const src = memoryTranscripts("test", TURNS, FOLDERS);

  test("sessions: oldest first, with folder, span and count", () => {
    expect(src.sessions()).toEqual([
      { session: "s-a", src: "test", folder: "/work/studio", firstAt: T0, lastAt: T0 + 60_000, turns: 2 },
      { session: "s-b", src: "test", folder: "/work/studio", firstAt: T0 + DAY, lastAt: T0 + DAY + 60_000, turns: 2 },
      { session: "s-c", src: "test", folder: "/work/private", firstAt: T0 + 2 * DAY, lastAt: T0 + 2 * DAY, turns: 1 },
    ]);
  });

  test("sessions in a window: a day's sessions, the end open", () => {
    expect(src.sessions({ since: T0 + DAY, until: T0 + 2 * DAY }).map((s) => s.session)).toEqual(["s-b"]);
    expect(src.sessions({ since: T0 + DAY }).map((s) => s.session)).toEqual(["s-b", "s-c"]);
  });

  test("turns: in seq order, each stamped with the source", () => {
    const got = src.turns("s-b");
    expect(got.map((t) => t.seq)).toEqual([0, 1]);
    expect(got.every((t) => t.src === "test")).toBe(true);
    expect(got[0]?.who).toBe("owner");
  });

  test("turns resume after a seq, and a limit caps them (the index's incremental read)", () => {
    expect(src.turns("s-a", { afterSeq: 0 }).map((t) => t.seq)).toEqual([1]);
    expect(src.turns("s-a", { limit: 1 }).map((t) => t.seq)).toEqual([0]);
    expect(src.turns("s-a", { since: T0 + 1 }).map((t) => t.seq)).toEqual([1]);
  });

  test("a session it doesn't hold reads empty", () => {
    expect(src.turns("s-none")).toEqual([]);
  });

  test("a session with no folder named reads as null", () => {
    expect(memoryTranscripts("x", [turn("lone", 0, T0, "owner", "hi")]).sessions()[0]?.folder).toBeNull();
  });
});

describe("NO_TRANSCRIPTS", () => {
  test("holds nothing", () => {
    expect(NO_TRANSCRIPTS.sessions()).toEqual([]);
    expect(NO_TRANSCRIPTS.turns("s-a")).toEqual([]);
  });
});

describe("fenced: the boundary for every source", () => {
  const src = fenced(memoryTranscripts("test", TURNS, FOLDERS), (folder) => folder === "/work/studio");

  test("a refused folder's session is neither listed nor read", () => {
    expect(src.sessions().map((s) => s.session)).toEqual(["s-a", "s-b"]);
    expect(src.turns("s-c")).toEqual([]);
    expect(src.turns("s-a").length).toBe(2);
  });

  test("a session with no folder is asked as null, and refused when null is", () => {
    const lone = fenced(memoryTranscripts("x", [turn("lone", 0, T0, "owner", "hi")]), (f) => f !== null);
    expect(lone.sessions()).toEqual([]);
    expect(lone.turns("lone")).toEqual([]);
  });
});
