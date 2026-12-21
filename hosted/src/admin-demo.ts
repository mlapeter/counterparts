/**
 * THE DEMO'S REVIEW PAGE (TRY-REVIEW parts 1 and 2, 2026-12-17; brief `2026-12-17-briefs/TRY-REVIEW-loop.md`, Mike's go
 * of 12-17 relayed by ROADMAP): the owner reads the /try/ demo's live conversations, flagged, so the demo can improve
 * every week.
 *
 *   GET /admin/demo            the visitors, newest first, paged, with their counts and flags; filters as plain links
 *   GET /admin/demo?v=<tag>    one visitor: every conversation, each turn with its steps, what it kept, its flags
 *
 * WHO: only a signed-in account the operator names in `HOSTED_ADMIN_ACCOUNTS` (comma-separated emails or person ids,
 * read at boot, `adminEnv`). The account's own session cookie says who is asking (`Pages#personOf`): no new way in, no
 * token in a URL. EVERYONE ELSE GETS THE UNKNOWN PATH'S ANSWER: signed out, another account, no list set, a method
 * other than GET or HEAD, a cross-site request that isn't a top-level navigation (`Sec-Fetch-*`, `Origin`), any path
 * under it. The route answers
 * nothing and falls through (`return false` before touching the request), so the 404 is the one an unknown path gets,
 * by construction, not a copy of it.
 *
 * THE WORDS NEVER LEAVE THE SERVER (the privacy page since 12-16: demo chats "may be read by us"; erased 14 days after
 * the last message; not in our backups). So the page is drawn from the live demo database on every load
 * (`Demo#reviewRows`), and nothing of it is kept, exported, logged, counted or sent: no event, no error text, no file.
 * An erased visitor (Clear, a save, the sweep) is gone from the next load; a line older than 14 days is never shown.
 * A look writes nothing: no store opened, no state healed, `last_at` untouched (it would postpone the erase).
 * `Cache-Control: no-store`, `X-Robots-Tag: noindex`, no script, no asset from anywhere, every word escaped (the words
 * are strangers', drawn in the owner's signed-in origin).
 *
 * READ-ONLY: no button changes anything. Filters are links. ("Erase now" for abuse was optional in the brief, ask
 * first: not built.)
 *
 * THE FLAGS (part 2): computed on each load from the rows as they are; each says which turns it fires on
 * (`FLAG_WORDS` has every rule). The per-turn codes (time, outcome, the check's verdict) and the source label are
 * parts 3 and 4's (`feat/try-review-counts`): on each answered turn's assistant line, and in `turn_status` for a turn
 * that wrote none.
 *
 * ONE RENDERER: the site's TRY2 panel renderers are React in the site repo and can't run here (no third-party or
 * cross-origin asset). So the page builds one visitor model in the state door's shape (lines, every turn's steps with
 * their outcome, what it kept with its marks and state, forgotten, quiet) and draws it in plain server HTML.
 */
import { createHmac, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

import { normalizeEmail } from "./accounts.js";
import { allowlistEntries } from "./cloud-plugin.js";
import { DEMO_FIRST_LINE_SINCE, DEMO_STEP_WORDS, DEMO_WORDS } from "./demo.js";
import type { DemoKeptMarks, DemoReviewRows, DemoStep, DemoStepOutcome } from "./demo.js";
import type { Route } from "./server.js";
import { BUSY_WAIT_MS, openReadOnly } from "./signups.js";
import { escapeHtml, page } from "./web.js";
import { isLocked } from "../../src/core/store/db.js";

export const ADMIN_DEMO_PATH = "/admin/demo";
/** The env var naming the review page's accounts. */
export const ADMIN_ACCOUNTS_ENV = "HOSTED_ADMIN_ACCOUNTS";
/** Visitors on one page of the list. */
export const ADMIN_PAGE_SIZE = 50;

// ── who may look ─────────────────────────────────────────────────────────────

/**
 * `HOSTED_ADMIN_ACCOUNTS` (comma-separated emails, any case, or 32-hex person ids: `cloud-plugin.ts#allowlistEntries`).
 * Unset, empty or naming nobody: the page is a 404 for everyone. Never refuses a start; a warning never echoes a value.
 */
export function adminEnv(env: Record<string, string | undefined>): { adminAccounts?: string[]; warnings: string[] } {
  const raw = env[ADMIN_ACCOUNTS_ENV];
  if (raw === undefined || raw.trim() === "") return { warnings: [] };
  const entries = raw.split(",").map((e) => e.trim()).filter((e) => e !== "");
  const { ids, emails } = allowlistEntries(entries);
  const warnings: string[] = [];
  const dropped = entries.length - ids.size - emails.size;
  if (ids.size + emails.size === 0) return { warnings: [`${ADMIN_ACCOUNTS_ENV} names no account (emails or 32-hex person ids), so /admin/demo is OFF (a 404 for everyone)`] };
  if (dropped > 0) warnings.push(`${ADMIN_ACCOUNTS_ENV}: ${String(dropped)} entries are neither an email nor a person id (or repeat one) and were dropped`);
  return { adminAccounts: [...ids, ...emails], warnings };
}

/** Is this signed-in person one the list names? FAIL-CLOSED: no list, or an empty one, names nobody. */
export function adminAllowlist(entries: readonly string[] | undefined, emailOf: (personId: string) => string | null): (personId: string) => boolean {
  if (entries === undefined) return () => false;
  const { ids, emails } = allowlistEntries(entries);
  if (ids.size + emails.size === 0) return () => false;
  return (personId) => {
    if (ids.has(personId)) return true;
    if (emails.size === 0) return false;
    const email = normalizeEmail(emailOf(personId));
    return email !== null && emails.has(email);
  };
}

/**
 * `main.ts admin-id <email>`: the person id of the one account with that email, and nothing else, so the operator can
 * name it in `HOSTED_ADMIN_ACCOUNTS` (an id, not an email: an email entry would follow the address to a new account
 * after a delete and re-sign-up). Read-only, as `signups`: never makes, changes or migrates anything. No account, or
 * a closed one: fixed words, never a hint about other accounts.
 */
export function adminIdCommand(path: string, email: string): { text: string } | { refusal: string } {
  const wanted = normalizeEmail(email);
  if (wanted === null) return { refusal: "usage: admin-id <email>" };
  if (!existsSync(path)) return { refusal: "admin-id: there is no accounts database on this volume (control/accounts.sqlite under HOSTED_DATA_ROOT). Nothing was made." };
  const wal = existsSync(`${path}-wal`);
  if (wal !== existsSync(`${path}-shm`)) return { refusal: "admin-id: control/accounts.sqlite has only one of its -wal and -shm files, and reading it would make the other. Nothing was changed. Run it again once any start or restore has finished." };
  try {
    const db = openReadOnly(path, !wal);
    try {
      db.exec(`PRAGMA busy_timeout = ${String(BUSY_WAIT_MS)}`);
      const rows = db.prepare("SELECT p.id AS id FROM identities i JOIN people p ON p.id = i.person_id WHERE i.kind = 'email' AND i.value = ? AND p.state = 'active' AND p.kind IS NULL").all(wanted) as { id: string }[];
      const row = rows[0];
      return row === undefined ? { refusal: "admin-id: no active account has that email. Nothing was changed." } : { text: row.id };
    } finally {
      db.close();
    }
  } catch (err) {
    return { refusal: isLocked(err) ? "admin-id: control/accounts.sqlite is busy just now. Try again in a minute." : "admin-id: control/accounts.sqlite couldn't be read. Nothing was changed." };
  }
}

// ── the per-turn codes (TRY-REVIEW parts 3+4, `feat/try-review-counts`) ──────

/**
 * What one turn says about itself beyond its words: how long it took, how it ended, and the crisis check's verdict.
 * An answered turn's assistant line carries them (`lines.ms`, `outcome`, `verdict`); a turn that wrote no line has a
 * `turn_status` row instead (timeout, error, rest, off, limit, limit-address). A line from before those columns has
 * nulls, and the flags that need them don't fire on it.
 */
export interface TurnFacts {
  /** The turn's own wall time, in ms. */
  readonly ms: number | null;
  /** How it ended (`demo.ts#DemoTurnOutcome`). */
  readonly outcome: string | null;
  /** The crisis check's verdict (`risk`, `unsure`, `none`, `failed`: CRISIS-DOWN, configured but no answer). */
  readonly verdict: string | null;
}

const NO_FACTS: TurnFacts = { ms: null, outcome: null, verdict: null };

function factsOf(row: { [k: string]: unknown } | null): TurnFacts {
  if (row === null) return NO_FACTS;
  const ms = row["ms"];
  const outcome = row["outcome"];
  const verdict = row["verdict"];
  return { ms: typeof ms === "number" ? ms : null, outcome: typeof outcome === "string" ? outcome : null, verdict: typeof verdict === "string" ? verdict : null };
}

/** The visitor's landing source (`visitors.source`, a slug `accounts.ts#cleanSource` kept), or null. */
function sourceOf(v: DemoReviewRows["visitors"][number]): string | null {
  const s = v["source"];
  return typeof s === "string" && s !== "" ? s : null;
}

// ── the model the page draws ─────────────────────────────────────────────────

type LineRow = DemoReviewRows["lines"][number];
type StepRow = DemoReviewRows["steps"][number];
type StatusRow = DemoReviewRows["statuses"][number];

export type FlagKind = "refusal" | "error" | "slow" | "risk" | "check-failed" | "pushback" | "settle-failed" | "delete-refused" | "long" | "returned" | "one-message" | "bot";

/** Each flag's plain name and its rule, as the page says them. */
export const FLAG_WORDS: Readonly<Record<FlagKind, { label: string; rule: string }>> = {
  refusal: { label: "refusal or rest", rule: "a reply was the fixed refusal or empty text, or the turn was turned away resting or off" },
  error: { label: "error or timeout", rule: "a turn errored or timed out (its code); steps it logged before it failed show beside it" },
  slow: { label: "slow turn", rule: "a turn over 10s (its own wall time)" },
  risk: { label: "crisis check", rule: "the crisis check said risk or unsure on a turn (or marked a conversation, on lines from before the per-turn codes)" },
  "check-failed": { label: "crisis check failed", rule: "the crisis check gave no answer on a turn (an error, its clock, an unreadable answer, the spend refusing it): saving held as for an unsure, no help line shown" },
  pushback: { label: "pushback", rule: "a message that starts with no (not \"no worries\", \"no problem\", \"no thanks\"), or says that's wrong / you're wrong / you forgot / I didn't say, right after a turn with memory steps" },
  "settle-failed": { label: "settle didn't land", rule: "a correction, settle or update the engine turned back (not 'already up to date')" },
  "delete-refused": { label: "delete turned back", rule: "a delete refused: the not-shown guard, or a failed forget" },
  long: { label: "long chat", rule: "10 or more messages" },
  returned: { label: "came back", rule: "a message on a later day than they came" },
  "one-message": { label: "one message, then gone", rule: "one message in its life, then 30 minutes quiet (a bounce, not a verdict)" },
  bot: { label: "bot or spam?", rule: "the same first message (12+ characters, not one of the page's starter chips) as 2+ other live visitors, gibberish in 2+ messages (a keyboard-row run like asdfg, a 6+ letter word with no vowel that isn't an acronym, one letter 8+ times, or mostly odd symbols; emoji, dates, times and code don't count), or 2+ messages of 20+ characters typed faster than 25 characters a second (the time from the last reply to this one, less this turn's own time)" },
};

export interface ReviewFlag {
  readonly kind: FlagKind;
  /** The turns it fires on, as "conversation.turn"; none for a visitor-wide flag. */
  readonly at: readonly string[];
  /** Fixed words, for the bot flag's reasons. */
  readonly why: readonly string[];
}

export interface ReviewStep {
  readonly step: DemoStep;
  readonly outcome: DemoStepOutcome | null;
}

export interface ReviewTurn {
  readonly conversation: number;
  /** 0 the opener of a new conversation, then each message's number (`Demo#nextTurn`); null a line the log has no number for. */
  readonly turn: number | null;
  readonly user: string | null;
  readonly reply: string | null;
  readonly at: number;
  /** From the reply before it to this message's reply (both written when a turn ends): reading, typing and the model. */
  readonly gapMs: number | null;
  readonly steps: readonly ReviewStep[];
  readonly facts: TurnFacts;
  /** Logged steps with no reply: the turn threw. */
  readonly threw: boolean;
  /** A turn that wrote no line (`turn_status`): its code is in `facts`. */
  readonly status: boolean;
}

export interface ReviewVisitor {
  readonly tag: string;
  readonly createdAt: number;
  readonly lastAt: number;
  readonly messages: number;
  readonly conversations: number;
  readonly returnedOn: string | null;
  readonly source: string | null;
  readonly kept: number;
  readonly counts: { readonly corrections: number; readonly settles: number; readonly deletes: number; readonly retold: number };
  readonly offered: boolean;
  readonly keepPressed: boolean;
  readonly quietConversations: readonly number[];
  readonly flags: readonly ReviewFlag[];
  readonly turns: readonly ReviewTurn[];
  readonly keptItems: readonly { text: string; at: number; state: string | null; marks: DemoKeptMarks | null }[];
  readonly forgotten: number;
  /** A row this page couldn't read: drawn as "(couldn't draw this row)". */
  readonly broken?: true;
}

const ONE_MESSAGE_QUIET_MS = 30 * 60 * 1000;
const SAME_OPENER_MIN_CHARS = 12;
const SAME_OPENER_MIN_VISITORS = 3;
const FAST_CHARS_PER_S = 25;
const FAST_MIN_CHARS = 20;
const FAST_MIN_TURNS = 2;
const SLOW_TURN_MS = 10_000;
const LONG_CHAT = 10;

const parse = <T>(s: string | null): T | null => {
  if (s === null) return null;
  try {
    return JSON.parse(s) as T;
  } catch {
    return null;
  }
};

const obj = (x: unknown): Record<string, unknown> | null => (x !== null && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const str = (x: unknown): string | undefined => (typeof x === "string" ? x : undefined);

/** A logged step as the page may trust it: every field checked, a missing summary an empty one; not an object: null. */
function stepOf(raw: string | null): DemoStep | null {
  const o = obj(parse<unknown>(raw));
  if (o === null) return null;
  const tool = str(o["tool"]);
  const settled = str(o["settled"]);
  return {
    tool: (tool === "remember" || tool === "recall" || tool === "delete_memory" ? tool : "remember") as DemoStep["tool"],
    ok: o["ok"] === true,
    summary: str(o["summary"]) ?? "",
    ...(str(o["replaced"]) === undefined ? {} : { replaced: str(o["replaced"])! }),
    ...(settled === "replaced" || settled === "faded" || settled === "corrected" || settled === "open" ? { settled } : {}),
    ...(str(o["note"]) === undefined ? {} : { note: str(o["note"])! }),
    ...(o["neutral"] === true ? { neutral: true as const } : {}),
  };
}

/** A step's outcome, codes only, checked the same way. */
function outcomeOf(raw: string | null): DemoStepOutcome | null {
  const o = obj(parse<unknown>(raw));
  if (o === null) return null;
  const part = (x: unknown): { ok: boolean; how?: string; reason?: string; held?: boolean } | undefined => {
    const p = obj(x);
    if (p === null) return undefined;
    return { ok: p["ok"] === true, ...(str(p["how"]) === undefined ? {} : { how: str(p["how"])! }), ...(str(p["reason"]) === undefined ? {} : { reason: str(p["reason"])! }), ...(p["held"] === true ? { held: true } : {}) };
  };
  const settle = part(o["settle"]);
  const updates = part(o["updates"]);
  return {
    tool: str(o["tool"]) ?? "",
    ok: o["ok"] === true,
    ...(str(o["reason"]) === undefined ? {} : { reason: str(o["reason"])! }),
    ...(settle === undefined ? {} : { settle }),
    ...(updates === undefined ? {} : { updates }),
    ids: Array.isArray(o["ids"]) ? (o["ids"] as unknown[]).filter((x): x is string => typeof x === "string") : [],
  };
}

/** A kept item's marks: an object, or null. Each field is checked again where it is drawn. */
const marksOf = (raw: string | null): DemoKeptMarks | null => obj(parse<unknown>(raw)) as DemoKeptMarks | null;

/** Pushback words (the brief's: "no", "that's wrong", "you forgot", "I didn't say"), as a hint to read first, never a verdict. */
const PUSHBACK = /^\s*(no|nope|nah)\b(?![\s,.!]*(worries|worry|problems?|prob|probs|thanks|thank|thx|rush|big deal|biggie)\b)|\bthat[’']?s (not right|wrong|not true|incorrect|not what i said)\b|\bthat (is|was) (wrong|not right|not true)\b|\bthat isn[’']?t (right|true)\b|\b(you[’']?re|you are) wrong\b|\b(got|have) (it|that) wrong\b|\byou forgot\b|\bi (didn[’']?t|did not|never) (say|said|tell|told)\b|\bnot what i (said|meant)\b/i;

/** Does this message push back (`PUSHBACK`)? Thanks that start with "no" ("no worries", "no thanks") don't. */
export const pushback = (text: string): boolean => PUSHBACK.test(text);

/** Keyboard rows, for a mash's runs ("asdfg", "poiuy"). */
const KEY_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
const ROW_RUN = 5;

/** Does this word run 5+ keys along one keyboard row, either way? */
function rowRun(w: string): boolean {
  for (let i = 0; i + ROW_RUN <= w.length; i += 1) {
    const piece = w.slice(i, i + ROW_RUN);
    if (KEY_ROWS.some((row) => row.includes(piece) || [...row].reverse().join("").includes(piece))) return true;
  }
  return false;
}

/**
 * Is this message gibberish (a keyboard mash)? A run of 5+ keys along a keyboard row ("asdfg"), a Latin word of 6+
 * letters with no vowel (aeiouy, or an umlaut) that isn't all capitals (an acronym), one letter 8+ times in a row, or
 * mostly odd symbols. Emoji, digits, dates and times, ordinary punctuation and code's brackets aren't odd; a long German
 * compound has its vowels. A hint to read first, never a verdict.
 */
export function gibberish(text: string): boolean {
  const t = text.trim();
  if (t.length === 0) return false;
  for (const raw of t.match(/[A-Za-zÄÖÜäöüß]+/g) ?? []) {
    const w = raw.toLowerCase();
    if (rowRun(w)) return true;
    if (w.length >= 6 && !/[aeiouyäöü]/.test(w) && raw !== raw.toUpperCase()) return true;
  }
  if (/(\p{L})\1{7,}/u.test(t)) return true;
  // Odd symbols: whatever is left once letters, digits, spaces, emoji (and their joiners and modifiers) and everyday
  // punctuation are taken out.
  const odd = t.replace(/[\p{L}\p{N}\p{M}\s\p{Extended_Pictographic}\u200d\ufe0f\u{1F3FB}-\u{1F3FF}.,:;!?'"’‘“”()\[\]{}\/\\_=<>+*-]/gu, "");
  const dense = t.replace(/\s/g, "").length;
  return odd.length >= 6 && odd.length * 2 > dense;
}

/** A turn's place, for the flags: "conversation.turn", or "conversation.@time" for one the log has no number for. */
const turnKey = (t: { conversation: number; turn: number | null; at: number }): string => `${String(t.conversation)}.${t.turn === null ? `@${String(t.at)}` : String(t.turn)}`;

const openerKey = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * The /try/ page's starter chips (the site's `features/try/TryChat.tsx#STARTERS`, 12-17): a visitor who taps one sends
 * its exact text, so many visitors open the same way and none of them is a bot for it. Keep in step with the site.
 */
export const DEMO_STARTERS: readonly string[] = ["My sister is visiting this weekend.", "I’m trying to get back into running.", "Work has been a lot this week."];
const STARTER_KEYS = new Set(DEMO_STARTERS.map(openerKey));

/** Every live visitor, newest first, with turns, counts and flags: from the rows alone, on each load. */
export function reviewModel(rows: DemoReviewRows, tagOf: (personId: string) => string): ReviewVisitor[] {
  const group = <T extends { person_id: string }>(xs: readonly T[]): Map<string, T[]> => {
    const m = new Map<string, T[]>();
    for (const x of xs) {
      const list = m.get(x.person_id);
      if (list === undefined) m.set(x.person_id, [x]);
      else list.push(x);
    }
    return m;
  };
  const lines = group(rows.lines);
  const steps = group(rows.steps);
  const kept = group(rows.kept);
  const forgotten = group(rows.forgotten);
  const quiet = group(rows.quiet);
  const offers = group(rows.offers);
  const keeping = new Set(rows.keeping.filter((k) => k.until > rows.now).map((k) => k.person_id));
  const statuses = group(rows.statuses);

  // The same opener across every live visitor (`rows.openers`, whatever the window): computed here, per load, never
  // kept. A starter chip's text is no opener of anyone's own.
  const openers = new Map<string, number>();
  const firstOf = new Map<string, string>();
  for (const o of rows.openers) {
    const key = typeof o.text === "string" ? openerKey(o.text) : "";
    if (key.length < SAME_OPENER_MIN_CHARS || STARTER_KEYS.has(key)) continue;
    firstOf.set(o.person_id, key);
    openers.set(key, (openers.get(key) ?? 0) + 1);
  }

  return rows.visitors.map((v): ReviewVisitor => {
    try {
      return oneVisitor(v);
    } catch {
      // A row this page can't read never takes the page down: it says so in its place.
      return { tag: tagOf(v.person_id), createdAt: Number(v.created_at) || 0, lastAt: Number(v.last_at) || 0, messages: 0, conversations: 0, returnedOn: null, source: null, kept: 0, counts: { corrections: 0, settles: 0, deletes: 0, retold: 0 }, offered: false, keepPressed: false, quietConversations: [], flags: [], turns: [], keptItems: [], forgotten: 0, broken: true };
    }
  });

  function oneVisitor(v: DemoReviewRows["visitors"][number]): ReviewVisitor {
    const vLines = lines.get(v.person_id) ?? [];
    const vSteps = steps.get(v.person_id) ?? [];
    const turns = pairTurns(vLines, vSteps, statuses.get(v.person_id) ?? []);
    const flags: ReviewFlag[] = [];
    const flag = (kind: FlagKind, at: readonly string[], why: readonly string[] = []): void => {
      if (at.length > 0 || why.length > 0) flags.push({ kind, at, why });
    };
    const where = (t: ReviewTurn): string => turnKey(t);
    const userTurns = turns.filter((t) => t.user !== null);

    // Counts from the steps the visitor saw.
    let corrections = 0;
    let settles = 0;
    let deletes = 0;
    let retold = 0;
    for (const t of turns) {
      for (const s of t.steps) {
        if (s.step.tool === "delete_memory" && s.step.ok && s.step.summary.startsWith("forgot")) deletes += 1;
        if (s.step.settled === "corrected") corrections += 1;
        else if (s.step.settled === "faded" && s.outcome?.settle === undefined && s.outcome?.updates === undefined) retold += 1;
        else if (s.step.settled !== undefined) settles += 1;
      }
    }

    // Part 2's flags.
    flag("refusal", turns.filter((t) => t.reply === DEMO_WORDS.refusal || t.reply === DEMO_WORDS.empty || t.facts.outcome === "refusal" || t.facts.outcome === "empty" || t.facts.outcome === "rest" || t.facts.outcome === "off").map(where));
    flag("error", turns.filter((t) => t.facts.outcome === "error" || t.facts.outcome === "timeout").map(where));
    flag("slow", turns.filter((t) => t.facts.ms !== null && t.facts.ms > SLOW_TURN_MS).map(where));
    const quietOf = (quiet.get(v.person_id) ?? []).map((q) => q.conversation);
    flag(
      "risk",
      // A held conversation with no flagged turn is marked whole (lines from before the per-turn codes), unless a failed
      // check is what held it (CRISIS-DOWN): that is the check-failed flag's, never a risk the check didn't say.
      [...turns.filter((t) => t.facts.verdict === "risk" || t.facts.verdict === "unsure").map(where), ...quietOf.filter((c) => !turns.some((t) => t.conversation === c && (t.facts.verdict === "risk" || t.facts.verdict === "unsure" || t.facts.verdict === "failed"))).map((c) => `${String(c)}.*`)],
    );
    flag("check-failed", turns.filter((t) => t.facts.verdict === "failed").map(where));
    flag(
      "pushback",
      userTurns
        .filter((t) => {
          if (!pushback(t.user ?? "")) return false;
          const i = turns.indexOf(t);
          const before = turns.slice(0, i).reverse().find((p) => p.conversation === t.conversation && (p.reply !== null || p.steps.length > 0));
          return before !== undefined && before.steps.length > 0;
        })
        .map(where),
    );
    flag(
      "settle-failed",
      turns
        .filter((t) =>
          t.steps.some(
            (s) =>
              s.step.tool === "remember" &&
              s.step.neutral !== true &&
              s.step.note !== DEMO_STEP_WORDS.updateUpToDate &&
              s.step.note !== DEMO_STEP_WORDS.settleUpToDate &&
              (s.outcome?.settle?.ok === false || s.outcome?.updates?.ok === false || s.outcome?.updates?.held === true),
          ),
        )
        .map(where),
    );
    flag("delete-refused", turns.filter((t) => t.steps.some((s) => s.step.tool === "delete_memory" && !s.step.ok)).map(where));
    // Lifetime messages (`visitors.messages`, parts 3+4): live lines undercount a visitor whose early ones aged out.
    const lifetime = v["messages"];
    const messages = typeof lifetime === "number" && lifetime >= userTurns.length ? lifetime : userTurns.length;
    if (messages >= LONG_CHAT) flag("long", [], [`${String(messages)} messages`]);
    if (v.returned_on !== null) flag("returned", [], [`last came back ${v.returned_on}`]);

    // A bounce: mild, apart from the bot flag.
    if (messages === 1 && rows.now - v.last_at > ONE_MESSAGE_QUIET_MS) flag("one-message", [], ["one message, then gone"]);

    // The bot or spam flag: fixed reasons, never the words.
    const why: string[] = [];
    const opener = firstOf.get(v.person_id);
    if (opener !== undefined && (openers.get(opener) ?? 0) >= SAME_OPENER_MIN_VISITORS) why.push(`same first message as ${String((openers.get(opener) ?? 1) - 1)} other visitors`);
    const mashed = userTurns.filter((t) => gibberish(t.user ?? "")).length;
    if (mashed >= 2) why.push(`${String(mashed)} of ${String(userTurns.length)} messages look like gibberish`);
    const fast = userTurns.filter((t) => {
      if (t.gapMs === null) return false;
      const chars = (t.user ?? "").length;
      if (chars < FAST_MIN_CHARS) return false;
      // The gap includes the model's time; with the turn's own time (the ADAPTER), only reading and typing are left.
      const typing = t.facts.ms === null ? t.gapMs : Math.max(0, t.gapMs - t.facts.ms);
      return typing < (chars * 1000) / FAST_CHARS_PER_S;
    }).length;
    if (fast >= FAST_MIN_TURNS) why.push(`${String(fast)} messages typed faster than ${String(FAST_CHARS_PER_S)} characters a second`);
    flag("bot", [], why);

    const vKept = kept.get(v.person_id) ?? [];
    return {
      tag: tagOf(v.person_id),
      createdAt: v.created_at,
      lastAt: v.last_at,
      messages,
      conversations: v.conversation,
      returnedOn: v.returned_on,
      source: sourceOf(v),
      kept: vKept.length,
      counts: { corrections, settles, deletes, retold },
      offered: (offers.get(v.person_id) ?? []).length > 0,
      keepPressed: keeping.has(v.person_id),
      quietConversations: quietOf,
      flags,
      turns,
      keptItems: vKept.map((k) => ({ text: String(k.text), at: Number(k.at) || 0, state: typeof k.state === "string" ? k.state : null, marks: marksOf(k.marks) })),
      forgotten: (forgotten.get(v.person_id) ?? []).length,
    };
  }
}

/** How long after its line a turn's steps may be logged (the reconcile reads the store between): see `pairTurns`. */
const CLAIM_MS = 3000;

/**
 * A visitor's lines and logged steps as turns, per conversation, in time order. A turn's steps are logged in the same
 * request, just after its message's line is written, so a message claims the first unclaimed step group (in turn-number
 * order, which is logging order) logged at or after its line, within `CLAIM_MS` of it, and before the next message's
 * (a turn that threw after a call logs its group later than that: a new message, read, typed and sent, and a model
 * call answered). Never by counting: a
 * message's number is `Demo#nextTurn`'s, counted against the lines live THEN, and lines age out at 14 days. A group no
 * message claims (a turn that threw part-way, its calls logged with no line) is shown as it is, at its time; its code is
 * the `turn_status` row beside it. An opener (an assistant line before any message) is turn 0.
 */
function pairTurns(lines: readonly LineRow[], steps: readonly StepRow[], statuses: readonly StatusRow[]): ReviewTurn[] {
  const out: ReviewTurn[] = [];
  const conversations = [...new Set([...lines.map((l) => l.conversation), ...steps.map((s) => s.conversation), ...statuses.map((s) => s.conversation)])].sort((a, b) => a - b);
  for (const c of conversations) {
    const mine: ReviewTurn[] = [];
    let lastReplyAt: number | null = null;
    const cLines = lines.filter((l) => l.conversation === c).sort((a, b) => a.n - b.n);
    const groups = new Map<number, StepRow[]>();
    for (const s of steps.filter((x) => x.conversation === c)) {
      const g = groups.get(s.turn);
      if (g === undefined) groups.set(s.turn, [s]);
      else g.push(s);
    }
    const firstAt = (turn: number): number => Math.min(...(groups.get(turn) ?? []).map((s) => s.at));
    const numbers = [...groups.keys()].sort((a, b) => a - b);
    const used = new Set<number>();
    const stepsOf = (turn: number | null): ReviewStep[] =>
      turn === null
        ? []
        : (groups.get(turn) ?? [])
            .sort((a, b) => a.n - b.n)
            .flatMap((r) => {
              const step = stepOf(r.step);
              return step === null ? [] : [{ step, outcome: outcomeOf(r.outcome) }];
            });
    let i = 0;
    // The opener: an assistant line first.
    if (cLines[0]?.role === "assistant") {
      const o = cLines[0];
      const turn = groups.has(0) ? 0 : null;
      if (turn !== null) used.add(0);
      mine.push({ conversation: c, turn: 0, user: null, reply: o.text, at: o.at, gapMs: null, steps: stepsOf(turn), facts: factsOf(o), threw: false, status: false });
      lastReplyAt = o.at;
      i = 1;
    }
    while (i < cLines.length) {
      const l = cLines[i]!;
      if (l.role !== "user") {
        // A reply with no message before it (its message aged out): shown alone.
        mine.push({ conversation: c, turn: null, user: null, reply: l.text, at: l.at, gapMs: null, steps: [], facts: factsOf(l), threw: false, status: false });
        lastReplyAt = l.at;
        i += 1;
        continue;
      }
      const reply = cLines[i + 1]?.role === "assistant" ? cLines[i + 1]! : null;
      const nextAt = cLines.slice(i + 1).find((x) => x.role === "user")?.at ?? Number.POSITIVE_INFINITY;
      const turn = numbers.find((t) => t > 0 && !used.has(t) && firstAt(t) >= l.at && firstAt(t) - l.at <= CLAIM_MS && firstAt(t) < nextAt) ?? null;
      if (turn !== null) used.add(turn);
      const replyAt = reply?.at ?? l.at;
      mine.push({
        conversation: c,
        turn,
        user: l.text,
        reply: reply?.text ?? null,
        at: l.at,
        gapMs: lastReplyAt === null ? null : Math.max(0, replyAt - lastReplyAt),
        steps: stepsOf(turn),
        facts: factsOf(reply),
        threw: false,
        status: false,
      });
      lastReplyAt = replyAt;
      i += reply === null ? 1 : 2;
    }
    // Step groups no message claimed: a turn that threw after some calls.
    for (const t of numbers) if (!used.has(t)) mine.push({ conversation: c, turn: t, user: null, reply: null, at: firstAt(t), gapMs: null, steps: stepsOf(t), facts: NO_FACTS, threw: true, status: false });
    // Turns that wrote no line (rest, off, error, timeout, a cap): their codes, in time order among the rest (a stable
    // sort: on a tie they come after).
    for (const st of statuses.filter((x) => x.conversation === c)) mine.push({ conversation: c, turn: null, user: null, reply: null, at: st.at, gapMs: null, steps: [], facts: factsOf(st), threw: false, status: true });
    out.push(...mine.sort((a, b) => a.at - b.at));
  }
  return out;
}

// ── the filters ──────────────────────────────────────────────────────────────

interface Filters {
  readonly flag: FlagKind | "any" | null;
  readonly saved: boolean;
  readonly returned: boolean;
  readonly source: string | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly page: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const utcDayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const safeWhen = (ms: number): string => (Number.isFinite(ms) && Math.abs(ms) < 8.64e15 ? new Date(ms).toISOString().replace("T", " ").slice(0, 16) : "?");

function filtersOf(q: URLSearchParams): Filters {
  const flagRaw = q.get("flag");
  const flag = flagRaw === "any" ? "any" : flagRaw !== null && Object.hasOwn(FLAG_WORDS, flagRaw) ? (flagRaw as FlagKind) : null;
  const src = q.get("source");
  const from = q.get("from");
  const to = q.get("to");
  const p = Number(q.get("page") ?? "1");
  return {
    flag,
    saved: q.get("saved") === "1",
    returned: q.get("returned") === "1",
    // `accounts.ts#cleanSource`'s shape: lowercase [a-z0-9._-], starting with a letter or digit, at most 40.
    source: src !== null && /^[a-z0-9][a-z0-9._-]{0,39}$/.test(src) ? src : null,
    from: from !== null && DAY.test(from) ? from : null,
    to: to !== null && DAY.test(to) ? to : null,
    page: Number.isSafeInteger(p) && p >= 1 ? p : 1,
  };
}

function keep(v: ReviewVisitor, f: Filters): boolean {
  if (f.flag === "any" && v.flags.length === 0) return false;
  if (f.flag !== null && f.flag !== "any" && !v.flags.some((x) => x.kind === f.flag)) return false;
  if (f.saved && !v.offered && !v.keepPressed) return false;
  if (f.returned && v.returnedOn === null) return false;
  if (f.source !== null && v.source !== f.source) return false;
  return true;
}

/** The list's default window: visitors last active in the last 3 UTC days (today and the two before). */
export const ADMIN_DEFAULT_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The window the list reads (`Demo#reviewRows`' since and until), by the day of each visitor's last message. */
function windowOf(f: Filters, now: number): { since: number; until: number; from: string; to: string | null } {
  const from = f.from ?? utcDayOf(now - (ADMIN_DEFAULT_DAYS - 1) * DAY_MS);
  // `since` is exclusive (`last_at > since`): one ms before the day starts.
  return { since: Date.parse(`${from}T00:00:00Z`) - 1, until: f.to === null ? Number.MAX_SAFE_INTEGER : Date.parse(`${f.to}T00:00:00Z`) + DAY_MS - 1, from, to: f.to };
}

function query(f: Filters, change: Partial<Record<keyof Filters, string | null>>): string {
  const q = new URLSearchParams();
  const base: Record<string, string | null> = {
    flag: f.flag,
    saved: f.saved ? "1" : null,
    returned: f.returned ? "1" : null,
    source: f.source,
    from: f.from,
    to: f.to,
    page: null,
  };
  for (const [k, v] of Object.entries({ ...base, ...change })) if (v !== null && v !== undefined) q.set(k, v);
  const s = q.toString();
  return escapeHtml(`${ADMIN_DEMO_PATH}${s === "" ? "" : `?${s}`}`);
}

// ── drawing ──────────────────────────────────────────────────────────────────

const STYLE = `
main.cp-main{width:min(76rem,100% - 32px)}
.ad-table{border-collapse:collapse;width:100%;font-size:.85rem}
.ad-table th,.ad-table td{border-bottom:1px solid var(--line);padding:.3rem .4rem;text-align:left;vertical-align:top}
.ad-flag{display:inline-block;border:1px solid var(--danger);border-radius:.6rem;padding:0 .4rem;margin:0 .2rem .2rem 0;font-size:.75rem;color:var(--danger)}
.ad-flag.ad-mild{border-color:var(--field);color:var(--ink-2)}
.ad-filters a{margin-right:.6rem}
.ad-filters a[aria-current]{font-weight:bold}
.ad-turn{border-left:3px solid var(--line);padding:.2rem .6rem;margin:.6rem 0}
.ad-turn.ad-hit{border-left-color:var(--danger)}
.ad-who{font-size:.75rem;color:var(--ink-2);text-transform:uppercase;letter-spacing:.04em}
.ad-said{white-space:pre-wrap;margin:.1rem 0 .4rem}
ul.ad-steps{font-size:.8rem;color:var(--ink);margin:.2rem 0 .4rem 1rem;padding:0;list-style:disc}
ul.ad-steps li,ul.ad-steps li+li{margin:.1rem 0;padding:0;border:0}
ol.ad-kept li+li{border:0}
.ad-code{font-family:var(--mono);font-size:.75rem;color:var(--ink-2)}
.ad-muted{color:var(--ink-2);font-size:.8rem}
`;

const when = (ms: number): string => escapeHtml(safeWhen(ms));
const mild = new Set<FlagKind>(["long", "returned", "one-message"]);
const BROKEN = "(couldn't draw this row)";

/** Draw one piece; a piece that throws (a malformed row) is drawn as fixed words, never a 500. */
function guarded(draw: () => string, fallback: string): string {
  try {
    return draw();
  } catch {
    return fallback;
  }
}

function flagChips(flags: readonly ReviewFlag[]): string {
  return flags.map((f) => `<span class="ad-flag${mild.has(f.kind) ? " ad-mild" : ""}" title="${escapeHtml(FLAG_WORDS[f.kind].rule)}">${escapeHtml(FLAG_WORDS[f.kind].label)}${f.at.length > 0 ? ` ×${String(f.at.length)}` : ""}</span>`).join("");
}

const yes = (b: boolean): string => (b ? "yes" : "");

function listHtml(all: readonly ReviewVisitor[], f: Filters, now: number): string {
  const w = windowOf(f, now);
  const shown = all.filter((v) => keep(v, f));
  const pages = Math.max(1, Math.ceil(shown.length / ADMIN_PAGE_SIZE));
  const pageNo = Math.min(f.page, pages);
  const slice = shown.slice((pageNo - 1) * ADMIN_PAGE_SIZE, pageNo * ADMIN_PAGE_SIZE);
  const link = (label: string, change: Partial<Record<keyof Filters, string | null>>, here: boolean): string => `<a href="${query(f, change)}"${here ? ' aria-current="true"' : ""}>${escapeHtml(label)}</a>`;
  const flagLinks = [link("all", { flag: null }, f.flag === null), link("any flag", { flag: "any" }, f.flag === "any"), ...(Object.keys(FLAG_WORDS) as FlagKind[]).map((k) => link(FLAG_WORDS[k].label, { flag: k }, f.flag === k))].join(" ");
  const sources = [...new Set(all.map((v) => v.source).filter((s): s is string => s !== null))].sort();
  const rows = slice
    .map((v) =>
      guarded(() => {
        if (v.broken === true) throw new Error("broken");
        return `<tr>
<td><a href="${escapeHtml(`${ADMIN_DEMO_PATH}?v=${encodeURIComponent(v.tag)}`)}">${when(v.createdAt)}</a></td>
<td>${when(v.lastAt)}</td>
<td>${String(v.messages)}</td><td>${String(v.conversations)}</td><td>${escapeHtml(v.returnedOn ?? "")}</td>
<td>${escapeHtml(v.source ?? "")}</td>
<td>${String(v.kept)}</td>
<td>${String(v.counts.corrections)} / ${String(v.counts.settles)} / ${String(v.counts.deletes)} / ${String(v.counts.retold)}</td>
<td>${yes(v.offered)}</td><td>${yes(v.keepPressed)}</td>
<td>${flagChips(v.flags)}</td>
</tr>`;
      }, `<tr><td><a href="${escapeHtml(`${ADMIN_DEMO_PATH}?v=${encodeURIComponent(v.tag)}`)}">${when(v.createdAt)}</a></td><td colspan="10" class="ad-muted">${BROKEN}</td></tr>`),
    )
    .join("\n");
  return `<h1>Demo conversations</h1>
<p class="ad-muted">Live from the demo's database: only conversations still kept (14 days from the last message; saved and cleared ones are erased at once). Nothing here is copied anywhere. Visitors last active ${escapeHtml(w.to === null ? `since ${w.from}` : `${w.from} to ${w.to}`)} (UTC): ${String(all.length)}; ${String(shown.length)} match. ${link("last 3 days", { from: null, to: null }, f.from === null && f.to === null)} ${link("all 14 days", { from: utcDayOf(now - 14 * DAY_MS), to: null }, false)}</p>
<p class="ad-filters">Flags: ${flagLinks}</p>
<p class="ad-filters">${link("save offered or keep pressed", { saved: f.saved ? null : "1" }, f.saved)} ${link("came back", { returned: f.returned ? null : "1" }, f.returned)} ${sources.length === 0 ? '<span class="ad-muted">source: none recorded yet</span>' : `source: ${[link("any", { source: null }, f.source === null), ...sources.map((s) => link(s, { source: s }, f.source === s))].join(" ")}`}</p>
<table class="ad-table"><thead><tr><th>started (UTC)</th><th>last</th><th>msgs</th><th>convs</th><th>returned</th><th>source</th><th>kept</th><th title="corrections / settles / deletes / retold">corr / settle / del / retold</th><th>offer</th><th>keep</th><th>flags</th></tr></thead>
<tbody>
${rows}
</tbody></table>
<p>${pageNo > 1 ? `<a href="${query(f, { page: String(pageNo - 1) })}">newer</a> ` : ""}page ${String(pageNo)} of ${String(pages)}${pageNo < pages ? ` <a href="${query(f, { page: String(pageNo + 1) })}">older</a>` : ""}</p>
<details><summary>How each flag is decided</summary><ul>${(Object.keys(FLAG_WORDS) as FlagKind[]).map((k) => `<li><b>${escapeHtml(FLAG_WORDS[k].label)}</b>: ${escapeHtml(FLAG_WORDS[k].rule)}</li>`).join("")}</ul></details>`;
}

function stepHtml(s: ReviewStep): string {
  return guarded(() => stepHtmlUnguarded(s), `<li class="ad-muted">${BROKEN}</li>`);
}

function stepHtmlUnguarded(s: ReviewStep): string {
  const o = s.outcome;
  const codes = o === null ? "" : [o.reason, o.settle === undefined ? null : `settle ${o.settle.ok ? "ok" : "no"}${o.settle.how === undefined ? "" : ` ${o.settle.how}`}${o.settle.reason === undefined ? "" : ` ${o.settle.reason}`}`, o.updates === undefined ? null : `updates ${o.updates.ok ? "ok" : "no"}${o.updates.held === true ? " held" : ""}${o.updates.reason === undefined ? "" : ` ${o.updates.reason}`}`].filter((x): x is string => typeof x === "string" && x !== "").join(" · ");
  const status = s.step.neutral === true ? "turned back" : s.step.ok ? "ok" : "didn't work";
  return `<li><b>${escapeHtml(String(s.step.tool))}</b> (${escapeHtml(status)}${s.step.settled === undefined ? "" : `, ${escapeHtml(String(s.step.settled))}`}): ${escapeHtml(String(s.step.summary ?? ""))}${s.step.note === undefined ? "" : ` <i>${escapeHtml(String(s.step.note))}</i>`}${codes === "" ? "" : ` <span class="ad-code">${escapeHtml(codes)}</span>`}</li>`;
}

function marksHtml(m: DemoKeptMarks | null): string {
  if (m === null) return "";
  const r = m as unknown as Record<string, unknown>;
  const num = (k: string): string | null => (typeof r[k] === "number" ? String(r[k]) : null);
  const text = (k: string): string | null => (typeof r[k] === "string" ? (r[k] as string) : null);
  const bits: string[] = [];
  const add = (label: string, v: string | null): void => {
    if (v !== null) bits.push(`${label} ${v}`);
  };
  add("salience", num("salience"));
  add("weight", num("weight"));
  const feelings = Array.isArray(r["feelings"]) ? (r["feelings"] as unknown[]).filter((x): x is string => typeof x === "string") : [];
  if (feelings.length > 0) bits.push(`feels ${feelings.join(", ")}`);
  add("said by", text("saidBy"));
  add("kind", text("kind"));
  add("status", text("status"));
  add("comes back", text("eventDate"));
  add("strength", num("strengthToday"));
  const changed = r["changed"];
  if (changed !== null && typeof changed === "object" && typeof (changed as { was?: unknown }).was === "string") bits.push(`updated from: ${(changed as { was: string }).was}`);
  return bits.length === 0 ? "" : ` <span class="ad-code">${escapeHtml(bits.join(" · "))}</span>`;
}

function visitorHtml(v: ReviewVisitor): string {
  if (v.broken === true) return `<p><a href="${ADMIN_DEMO_PATH}">All visitors</a></p><h1>Visitor since ${when(v.createdAt)}</h1><p class="ad-muted">${BROKEN}</p>`;
  const hits = new Map<string, FlagKind[]>();
  for (const f of v.flags) for (const at of f.at) hits.set(at, [...(hits.get(at) ?? []), f.kind]);
  const turnHtml = (t: ReviewTurn): string => {
    const key = turnKey(t);
    const fired = [...(hits.get(key) ?? []), ...(hits.get(`${String(t.conversation)}.*`) ?? [])];
    const facts = [t.facts.ms === null ? null : `${String(Math.round(t.facts.ms / 100) / 10)}s`, t.facts.outcome, t.facts.verdict === null || t.facts.verdict === "none" ? null : `check: ${t.facts.verdict}`, t.gapMs === null ? null : `${String(Math.round(t.gapMs / 1000))}s since the last reply`].filter((x): x is string => x !== null);
    return `<div class="ad-turn${fired.length > 0 ? " ad-hit" : ""}">
<div class="ad-muted">conversation ${String(t.conversation)}, ${t.status ? "a turn with no reply line" : t.turn === 0 ? "opener" : t.user !== null ? "message" : t.threw ? "steps" : "reply"} · ${when(t.at)}${facts.length === 0 ? "" : ` · ${escapeHtml(facts.join(" · "))}`}${t.threw ? " · steps logged, no reply line (the turn failed part-way)" : ""}${fired.length === 0 ? "" : ` ${fired.map((k) => `<span class="ad-flag">${escapeHtml(FLAG_WORDS[k].label)}</span>`).join("")}`}</div>
${t.user === null ? "" : `<div class="ad-who">visitor</div><p class="ad-said">${escapeHtml(t.user)}</p>`}
${t.steps.length === 0 ? "" : `<ul class="ad-steps">${t.steps.map(stepHtml).join("")}</ul>`}
${t.reply === null ? "" : `<div class="ad-who">counterpart</div><p class="ad-said">${escapeHtml(t.reply)}</p>`}
</div>`;
  };
  const bot = v.flags.find((f) => f.kind === "bot");
  return `<p><a href="${ADMIN_DEMO_PATH}">All visitors</a></p>
<h1>Visitor since ${when(v.createdAt)}</h1>
<p class="ad-muted">Last message ${when(v.lastAt)} · ${String(v.messages)} messages · ${String(v.conversations)} conversations${v.returnedOn === null ? "" : ` · came back ${escapeHtml(v.returnedOn)}`}${v.source === null ? "" : ` · source ${escapeHtml(v.source)}`} · save offered: ${v.offered ? "yes" : "no"} · keep pressed: ${v.keepPressed ? "yes" : "no"}${v.quietConversations.length === 0 ? "" : ` · crisis check flagged conversation ${escapeHtml(v.quietConversations.join(", "))}`}</p>
<p>${flagChips(v.flags)}${bot === undefined ? "" : ` <span class="ad-muted">(${escapeHtml(bot.why.join("; "))})</span>`}</p>
<h2>Conversation</h2>
${v.createdAt >= DEMO_FIRST_LINE_SINCE ? `<p class="ad-muted">Conversation 1 opened with the fixed first line (not a stored line).</p>\n` : ""}${v.turns.map((t) => guarded(() => turnHtml(t), `<div class="ad-turn ad-muted">${BROKEN}</div>`)).join("\n")}
<h2>What it kept</h2>
${v.keptItems.length === 0 ? '<p class="ad-muted">Nothing kept.</p>' : `<ol class="ad-kept">${v.keptItems.map((k) => guarded(() => `<li>${escapeHtml(k.text)}${k.state === null ? "" : ` <b>(${escapeHtml(k.state)})</b>`}${marksHtml(k.marks)}</li>`, `<li class="ad-muted">${BROKEN}</li>`)).join("")}</ol>`}
${v.forgotten === 0 ? "" : `<p class="ad-muted">${String(v.forgotten)} forgotten (their words are gone).</p>`}`;
}

// ── the route ────────────────────────────────────────────────────────────────

export interface AdminDemoRouteOptions {
  /** The signed-in person (`Pages#personOf`): the account page's own session. */
  readonly personOf: (req: IncomingMessage) => string | null;
  /** `adminAllowlist(...)`: fail-closed. */
  readonly isAdmin: (personId: string) => boolean;
  /** The demo's reads (`Demo#reviewRows`, `Demo#reviewPeople`), or null when the demo isn't wired (then a 404 too). */
  readonly demo: { reviewRows(scope?: { since?: number; until?: number; personId?: string }): DemoReviewRows; reviewPeople(): { personId: string }[] } | null;
  /** The app's own origin: a request naming another (`Origin`) falls through. */
  readonly publicOrigin: string;
  /** The app's clock (the list's default window). */
  readonly now?: () => number;
}

/**
 * The review page's route. Anything but an admin's same-origin GET (or HEAD) of exactly `/admin/demo` returns false
 * before reading the request, so the next routes answer it as they answer any unknown path.
 */
export function adminDemoRoute(opts: AdminDemoRouteOptions): Route {
  // A visitor's tag in the URL: keyed per process, so no id reaches a browser's history (a restart changes them).
  const key = randomBytes(32);
  const tagOf = (personId: string): string => createHmac("sha256", key).update(personId).digest("base64url").slice(0, 22);
  return (req: IncomingMessage, res: ServerResponse, url: URL): boolean => {
    const demo = opts.demo;
    if (url.pathname !== ADMIN_DEMO_PATH || demo === null) return false;
    if (req.method !== "GET" && req.method !== "HEAD") return false;
    // Same-origin, typed, or a top-level navigation from a link elsewhere (the session cookie is SameSite=Lax, and the
    // page can't be framed or read cross-origin); any other cross-site request (a fetch, an image, a frame) falls through.
    const site = req.headers["sec-fetch-site"];
    const navigation = req.headers["sec-fetch-mode"] === "navigate" && (req.headers["sec-fetch-dest"] === undefined || req.headers["sec-fetch-dest"] === "document");
    if (site !== undefined && site !== "same-origin" && site !== "none" && !navigation) return false;
    const from = req.headers["origin"];
    if (from !== undefined && from !== opts.publicOrigin) return false;
    const personId = opts.personOf(req);
    if (personId === null || !opts.isAdmin(personId)) return false;
    req.resume();
    const headers = { "X-Robots-Tag": "noindex, nofollow, noarchive", "Referrer-Policy": "no-referrer" };
    const nonce = randomBytes(16).toString("base64");
    const head = `<meta name="robots" content="noindex, nofollow">\n<style nonce="${nonce}">${STYLE}</style>`;
    const v = url.searchParams.get("v");
    if (v !== null) {
      // The tag's person from the visitors table alone (one HMAC a row), then that one visitor's rows.
      const who = demo.reviewPeople().find((p) => tagOf(p.personId) === v);
      const rows = who === undefined ? null : demo.reviewRows({ personId: who.personId });
      const one = rows === null ? undefined : reviewModel(rows, tagOf)[0];
      if (one === undefined) {
        page(res, 404, { title: "Demo visitor", nonce, head, headers, body: `<p><a href="${ADMIN_DEMO_PATH}">All visitors</a></p><h1>Not here</h1><p>This visitor was erased (cleared, saved, or 14 days quiet), or the server restarted since the link was made.</p>` });
        return true;
      }
      page(res, 200, { title: "Demo visitor", nonce, head, headers, body: visitorHtml(one) });
      return true;
    }
    const f = filtersOf(url.searchParams);
    const rows = demo.reviewRows(windowOf(f, (opts.now ?? Date.now)()));
    page(res, 200, { title: "Demo conversations", nonce, head, headers, body: listHtml(reviewModel(rows, tagOf), f, rows.now) });
    return true;
  };
}
