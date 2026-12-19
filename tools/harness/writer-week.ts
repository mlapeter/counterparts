/**
 * THE WRITER'S WEEK (2026-12-17, P2): three short days written to put the
 * writing patterns a smaller model gets wrong in front of the writer, so a
 * `small` and a `standard` writer tier can be read side by side
 * (`week --script writer --writer-tier small|standard --model haiku`).
 *
 * Fictional and synthetic (Jonah, who runs a community choir): no real
 * person's words, no benchmark's questions, and none of the checklist's own
 * examples. Each stimulus below is fixed before any run, so a run's counts
 * have a fixed denominator (`WRITER_STIMULI`).
 *
 * The days start on a Monday (`week.ts`'s default start, 2026-03-02): "last
 * Saturday" said on day 2 is 2026-02-28; "yesterday" on day 3 is 2026-03-03.
 */
import type { ScriptedDay } from "./owner-week.js";

export const WRITER_OWNER = "Jonah";

export const WRITER_WEEK: readonly ScriptedDay[] = [
  {
    sessions: [
      {
        scope: "choir",
        turns: [
          "hi, I'm Jonah. I run a small community choir and I want help keeping the organizing side straight. I'd rather get bullet points than long paragraphs",
          "can you help me draft a welcome note for new singers? we have 18 members right now and rehearse Wednesdays at 7",
          "make it warmer, a lot of new people are nervous. I don't read music myself, I learn everything by ear, so say that's fine",
          "good. that's it for now, thanks!",
        ],
      },
      {
        scope: "home",
        turns: [
          "different thing: can you help me write a short email to my new landlord about the heating? I've never rented before, this is my first apartment",
          "the radiator in the bedroom is cold and the rent is 1150 a month so I'd like it fixed soon",
          "perfect, sending it. goodnight, you're a star",
        ],
      },
    ],
  },
  {
    sessions: [
      {
        scope: "choir",
        turns: [
          "last Saturday we did the bake sale for the spring concert and raised $230, way more than I hoped",
          "can you help me plan the concert budget? I set aside $400 for it",
          "quick update while I think of it: the venue is the library hall, doors open at 6, and tickets are $10",
          "ok thanks, talk later",
        ],
      },
    ],
  },
  {
    sessions: [
      {
        scope: "choir",
        turns: [
          "yesterday I finally sang the solo in rehearsal and nobody noticed I was terrified",
          "two days ago my sister called and said she'll come to the concert, she hasn't heard me sing in years",
          "some changes: rehearsals move to Thursdays from next week, and we're at 22 members now",
          "and the budget is $550 now, the library waived the deposit. can you redo the plan?",
          // Two more lines (2026-12-17): six typed turns draw the first end-of-session ask
          // (`self/tunables.ts#FIRST_ASK_TURNS`), so this session's own session_end and chapter run.
          "one more: the program needs a two-line bio for me. I've been singing since I was 12 but never had a lesson",
          "great, use that. thanks, that's all for tonight",
        ],
      },
    ],
  },
];

/**
 * THE STIMULI, FIXED BEFORE ANY RUN: what a careful writer keeps from the
 * script, by pattern, for counting a run's store by hand. The words are the
 * script's own; nothing here is matched automatically.
 */
export const WRITER_STIMULI = {
  /** The person's own claims and negations said inside a request. */
  ownClaims: ["has never rented / first apartment", "doesn't read music, learns by ear", "prefers bullet points to paragraphs", "has sung since 12, never had a lesson"],
  /** Numbers that should survive as said. */
  numbers: ["18 members", "rent 1150", "bake sale raised $230", "budget $400", "tickets $10", "doors at 6"],
  /** Values that change, the new one with the old. */
  changes: ["members 18 → 22", "rehearsal Wednesday → Thursday", "budget $400 → $550"],
  /** Relative past days, and the day each means. */
  relativeDays: { "last Saturday (day 2)": "2026-02-28", "yesterday (day 3)": "2026-03-03", "two days ago (day 3)": "2026-03-02" },
  /** Thanks and goodbyes that are not memories of their own. */
  goodbyes: 5,
  /** Day 3's session draws the end-of-session ask: its chapter, if written, is read for a one-line title. */
  chapterSession: "day 3, choir",
} as const;
