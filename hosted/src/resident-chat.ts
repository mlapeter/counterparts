/**
 * A PRIVATE CHAT WITH A RESIDENT (RES1c, 2026-12-17; brief `2026-12-17-briefs/RES1c-private-chat.md`, Mike 12-17:
 * "token in url etc to keep it private for just me and you to use").
 *
 * Two people, one link each, per resident: Mike and Étienne (`RESIDENT_CHAT_HOLDERS`). The site's page
 * (`counterparts.ai/r/<name>/#k=<token>`, the site's lane) talks to three doors here, JSON, POST only:
 *
 *   POST /resident/<name>/state   {k}          who this link is, the open conversation's lines and steps, the panel
 *                                              (recent memories, its page, last night's dream and reflection), the spend
 *   POST /resident/<name>/turn    {k, text}    one message, as its holder: opens a conversation when none is open
 *                                              (TRY10: `cameToMind`, what came to mind with it, by id; `state` too)
 *   POST /resident/<name>/close   {k}          "end conversation": the lines go now, then the close runs
 *   POST /resident/<name>/past    {k[, id]}    RES1e: its kept conversations (date, who, lines), or one read-only
 *
 * THE TOKEN: 32 random bytes (256 bits), base64url, made by the CLI only (`main.ts resident <name> chat-link
 * mike|etienne [--rotate]`) and printed there once; only its SHA-256 is kept, in the control database
 * (`resident_chat_links`). It travels in the URL's FRAGMENT, which a browser never sends, and the page posts it in
 * the BODY (`k`) or a header (`x-counterparts-key`), never a path or a query, so no access log sees it. The Origin
 * check (`RESIDENT_ORIGINS`, exact origins only) is the CSRF guard beside it, never a way in. Nothing here
 * writes it anywhere: no log, event, error or answer.
 *
 * THE SAME 404 BY CONSTRUCTION: a missing, malformed, wrong or rotated token, another resident's token, a token only
 * in the query, a page from another origin, a resident that doesn't exist, and residents off (no key) all return
 * `false` from the route, so the server's own 404 answers, word for word what an unknown path gets. So does a
 * preflight while residents are off. That 404 carries no CORS headers: to the page it reads as a failed fetch.
 *
 * WHAT THE RESIDENT KNOWS: the conversation is named in its frame for the holder who opened it, with both holders
 * named (`residents.ts#residentChatWith`), and EVERY message starts with who wrote it (`[From Étienne]`), so either
 * may write in the same conversation. The engine's `saidBy` can't name a person (owner, itself, inferred), so the
 * frame asks it to say whose words a memory holds in the memory itself. Its tools are memory tools only
 * (`RESIDENT_TOOLS.chat`: remember, which also settles; recall; delete_memory; self_page): no phone, no work files.
 *
 * TRANSCRIPTS ONLY ONCE IT AGREED (RES1e, `resident-transcripts.ts`): with the resident's `transcripts` switch on, each
 * line is also kept in its diary as it is said (from switch-on only, and only a speaker whose page acknowledged the
 * notice: `state` and a turn's answer carry `transcripts`, on or off, the top line, the notice until acked, `since`,
 * and how many kept conversations there are; the page's `told: <since>` on a later call is the ack), an open kept
 * conversation comes back after a
 * restart (`reload`), and `past` lists and opens the kept ones. With it off, everything below holds word for word.
 *
 * NO TRANSCRIPT (RES1 decision 3): the page's lines live in this process's memory only while the conversation is
 * open, and go when it ends: "end conversation" drops them at once (before the close runs), and an idle conversation
 * is closed by the app's 10-minute timer (`sweep`, `RESIDENT_IDLE_CLOSE_MS`), whatever `RESIDENT_SCHEDULE` says (the
 * schedule still gates nights and beats). The resident's own history (what its close writes up from) is the frame's
 * (`Residents`), kept only until its close has run. ONE store, no copies: the resident's own.
 *
 * SPEND: the resident's own pot and cap (RES1a): resting at the cap (no new conversation), a conversation that
 * crosses it finishes and is told, the ceiling stops a reply. The page shows the month's spend as one line.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

import type { McpServer } from "../../src/adapters/mcp/server.js";
import type { MemoryRow } from "../../src/core/store/operational.js";
import type { Store } from "../../src/core/store/index.js";
import { isResolutionPair } from "../../src/core/types.js";
import type { Accounts } from "./accounts.js";
import { demoSteps, keptMarks, recallDelivered, storeKeptState } from "./demo.js";
import type { DemoKeptMarks, DemoKeptState, DemoStep } from "./demo.js";
import { NO_USAGE } from "./model.js";
import { RESIDENT_CHAT_HOLDERS, RESIDENT_NAME, chatTokenHash } from "./resident-registry.js";
import { residentKeptNotice, residentKeptTopLine } from "./resident-transcripts.js";
import { RESIDENT_CEILING_SHARE, RESIDENT_IDLE_CLOSE_MS, RESIDENT_SLOW_SHARE, RESIDENT_WORDS, ResidentRefused, monthTurns, residentChatWith } from "./residents.js";
import type { ResidentPace, ResidentReply, Residents } from "./residents.js";
import { callsBeforeThrow } from "./turn.js";
import type { ToolCall } from "./turn.js";
import { RateLimit } from "./web.js";

/** The longest message (a letter fits: Étienne's first message is one). */
export const RESIDENT_CHAT_MAX_CHARS = 40_000;
/** The largest body a door reads. */
export const RESIDENT_CHAT_MAX_BODY_BYTES = 256 * 1024;
/** Per link: messages and closes an hour, and state reads an hour (loose; tighten on a real issue). */
export const RESIDENT_CHAT_TURNS_PER_HOUR = 60;
export const RESIDENT_CHAT_READS_PER_HOUR = 600;
/** How many recent memories the panel lists. */
export const RESIDENT_CHAT_MEMORIES = 20;
/** The header a page may carry the token in, instead of the body. */
export const RESIDENT_CHAT_KEY_HEADER = "x-counterparts-key";
/** A token's shape: 32 bytes, base64url, no padding. */
export const RESIDENT_CHAT_TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** An origin the doors may answer: exact, `scheme://host[:port]`. Never a wildcard, `null` or a path. */
export const RESIDENT_ORIGIN = /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;

/** The steward among the holders (named so in the frame). */
const STEWARD = "mike";

/** "Reel" from `reel`. */
export function residentDisplayName(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/** What the page is told when nothing could start or go through (for a person, never the operator's commands). */
export const RESIDENT_CHAT_WORDS = {
  busy: (who: string): string => `${who} is busy just now (another conversation, its night, or closing the last one). Try again in a few minutes.`,
  resting: (who: string, turns: string): string => `${who} has used this month's budget and rests until ${turns}.`,
  paused: (who: string): string => `${who} is paused just now.`,
  gone: (who: string): string => `${who} can't be reached just now.`,
  failed: "That didn't go through. Try again in a moment.",
  tooLong: `That message is too long (at most ${String(RESIDENT_CHAT_MAX_CHARS)} characters).`,
  slowDown: "Too many messages for now. Try again in a little while.",
} as const;

export interface ResidentChatOptions {
  /** Browser origins the doors answer (CORS, and the Origin every POST must carry): `RESIDENT_ORIGINS`, else the site's. Only exact ones are kept. */
  readonly origins: readonly string[];
  readonly turnsPerHour?: number;
  readonly readsPerHour?: number;
}

export interface ResidentChatDeps {
  readonly residents: Residents;
  readonly accounts: Accounts;
  /** Whether residents are on (their key is set). Off: every door answers as an unknown path. */
  readonly on: () => boolean;
  readonly now?: () => number;
  /** Told an error that became a 500 (never the token: nothing here puts it in an error). */
  readonly onError?: (err: unknown) => void;
}

/** A step the panel shows: the demo's (`demo.ts#demoSteps`), and the page's own read or rewrite. */
export type ResidentChatStep = DemoStep | { readonly tool: "self_page"; readonly ok: boolean; readonly summary: string };

interface ChatLine {
  readonly role: "user" | "assistant";
  /** Who wrote it: a holder's name, or the resident's. */
  readonly who: string;
  readonly text: string;
  readonly turn: number;
  readonly at: number;
}

/** An open conversation's page side, in memory only: dropped the moment the conversation ends. */
interface Open {
  readonly conversation: string;
  readonly lines: ChatLine[];
  readonly steps: { turn: number; steps: ResidentChatStep[]; came?: readonly string[] }[];
  turn: number;
  /** Its last message: past `RESIDENT_IDLE_CLOSE_MS` its lines go at the next sweep, whatever its close does. */
  lastAt: number;
  /** A message is being answered now: never idle, whatever `lastAt` says (it is set when the reply lands). */
  inFlight: boolean;
}

class BadBody extends Error {}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const type = req.headers["content-type"];
  if (typeof type !== "string" || !/^application\/json\s*(;|$)/i.test(type)) throw new BadBody();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const b = chunk as Buffer;
    size += b.length;
    if (size > RESIDENT_CHAT_MAX_BODY_BYTES) throw new BadBody();
    chunks.push(b);
  }
  if (size === 0) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    if (v === null || typeof v !== "object" || Array.isArray(v)) throw new BadBody();
    return v as Record<string, unknown>;
  } catch {
    throw new BadBody();
  }
}

const dollars = (micros: number): string => `$${(micros / 1e6).toFixed(2)}`;

/**
 * The steps of one turn: the demo's for remember, recall and delete_memory; the page's own in fixed words. RES1d:
 * first, when the engine's own per-turn recall brought memories to mind with the message (`cameToMind`, a count),
 * a recall step in fixed words, so the panel counts it as Retrieval (Mike's 12-17 chat: Reel recalled and the
 * counters stayed at 0, because that recall is no tool call).
 */
export function chatSteps(calls: readonly ToolCall[], session: string | null, cameToMind = 0): ResidentChatStep[] {
  const out: ResidentChatStep[] = [];
  if (cameToMind > 0) out.push({ tool: "recall", ok: true, summary: `came to mind: ${String(cameToMind)} ${cameToMind === 1 ? "memory" : "memories"}` });
  for (const c of calls) {
    if (c.name === "self_page") {
      const wrote = typeof c.input["body"] === "string" || typeof c.input["short"] === "string";
      out.push({ tool: "self_page", ok: c.ok, summary: !c.ok ? "its page: that didn't work" : wrote ? "rewrote its page" : "read its page" });
      continue;
    }
    out.push(...demoSteps({ text: "", calls: [c], usage: NO_USAGE, ended: "end_turn" }, session));
  }
  return out;
}

// ── the panel's memories (RES1d) ──────────────────────────────────────────

/** A memory id inside words (the engine's shape, `demo.ts#MEM_ID`): never shown to a person. */
const MEM_ID_IN_TEXT = /\bmem_[0-9a-z]{4,40}\b/gi;
/** Anything that starts like one, a fragment cut short by a truncation included: dropped when it isn't named. */
const MEM_ID_ANY = /\bmem_[0-9a-z]*/gi;
/** Characters of a memory's words that name it in place of its id, when it has no title. */
export const RESIDENT_ID_NAME_CHARS = 60;

/**
 * Sources of memories the resident didn't live in a conversation (RES1d): its night's (the reflection's, a dream's),
 * a chapter's copy (the note it writes when a conversation closes) and a starter note. Listed, never "on its mind".
 */
const NOT_LIVED_SOURCES: ReadonlySet<string> = new Set(["reflection", "dreamed", "episode", "accommodation", "told"]);

/** The ids a text names, lowercased. */
export function idsIn(text: string): string[] {
  return [...text.matchAll(MEM_ID_IN_TEXT)].map((m) => m[0].toLowerCase());
}

/** How a memory is named in place of its id: its title, else the start of its words. */
export function nameOfRow(row: Pick<MemoryRow, "title" | "body">): string | null {
  // Ids out before the cut, so no fragment of one is left at the end.
  const title = (row.title ?? "").replace(MEM_ID_ANY, "").replace(/\s+/g, " ").trim();
  if (title.length > 0) return title.length <= RESIDENT_ID_NAME_CHARS ? title : `${title.slice(0, RESIDENT_ID_NAME_CHARS - 1).trimEnd()}…`;
  const body = row.body.replace(MEM_ID_ANY, "").replace(/\s+/g, " ").trim();
  if (body.length === 0) return null;
  return body.length <= RESIDENT_ID_NAME_CHARS ? body : `${body.slice(0, RESIDENT_ID_NAME_CHARS - 1).trimEnd()}…`;
}

/**
 * Words with every memory id taken out (RES1d, Mike's 12-17 chat: "Duplicate of mem_c3c50ff97694, …" on the page): each
 * id in `names` becomes that memory's name in quotes (`nameOfRow`); any other, and a fragment of one a truncation left,
 * is dropped and the spacing mended. Words with no `mem_` come back exactly as they were.
 */
export function withoutIds(text: string, names: ReadonlyMap<string, string>): string {
  if (!/\bmem_/i.test(text)) return text;
  return text
    .replace(MEM_ID_ANY, (id) => {
      const n = names.get(id.toLowerCase());
      return n === undefined ? "" : `“${n}”`;
    })
    .replace(/\(\s*\)/g, "")
    .replace(/[ \t]+([,.;:!?)])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/^[ \t,;:]+/gm, "")
    .trim();
}

/** A memory as the panel lists it: `/demo/state`'s kept shape (marks, state), plus its title, day and `housekeeping`. */
export type ResidentChatMemory = {
  readonly id: string;
  readonly title: string | null;
  readonly text: string;
  readonly kind: string;
  readonly learnedOn: string;
  readonly state?: DemoKeptState;
  readonly stateBy?: string;
  /**
   * RES1d: not a memory it lived: the night's, a chapter's copy, or a note about other memories (its words name one
   * by id: the note a settle or a tidy-up leaves). Listed; never the one "on its mind" or the close-up's default.
   */
  readonly housekeeping?: true;
} & DemoKeptMarks;

/**
 * The memory this one changed (a settled `changed` pair it holds, over another), or null; never one it forgot (`denied`).
 * Not a resolution (2026-12-21, #1074): a fix did not change its incident, it resolves it, and the incident stays current.
 */
function changedFromOf(store: Store, id: string, denied: ReadonlySet<string>): string | null {
  const pairs = store.contradictionsOf([id]).get(id) ?? [];
  const over = pairs.find((p) => p.state === "settled" && p.how === "changed" && !isResolutionPair(p) && p.holds === id && typeof p.over === "string" && p.over !== id)?.over ?? null;
  return over === null || denied.has(over) ? null : over;
}

/**
 * The panel's memories, read from the resident's store (RES1d): each with `/demo/state`'s marks (`keptMarks`: importance,
 * feelings, weight, said by, kind, status, novelty, strength today, what it changed) and state (`storeKeptState`), the
 * forgetting curve on the newest it lived only, and ids in its words named. Store reads only: no model call.
 */
export function panelMemories(store: Store, rows: readonly MemoryRow[], denied: ReadonlySet<string>): { memories: ResidentChatMemory[]; name: (id: string) => string | null } {
  const listed = new Set(rows.map((r) => r.id));
  const named = new Map<string, string | null>();
  const name = (id: string): string | null => {
    if (!named.has(id)) {
      // A memory it forgot is never named: on its undo hold, its hold claimed by an erase (`isHeld` turns false then),
      // or erased (`deniedIds`, read once per panel). Its words went when it forgot it.
      const r = denied.has(id) || store.isHeld(id) ? undefined : store.row(id);
      named.set(id, r === undefined ? null : nameOfRow(r));
    }
    return named.get(id) ?? null;
  };
  let curveGiven = false;
  const memories = rows.map((r): ResidentChatMemory => {
    const st = storeKeptState(store, r.id, (x) => listed.has(x));
    const housekeeping = NOT_LIVED_SOURCES.has(r.source ?? "") || idsIn(r.body).length > 0;
    const lived = st === null && !housekeeping;
    const marks = keptMarks(store, r.id, changedFromOf(store, r.id, denied), lived && !curveGiven) ?? {};
    if (lived) curveGiven = true;
    return {
      id: r.id,
      title: r.title,
      text: r.body,
      kind: r.kind,
      learnedOn: r.learned_on,
      ...marks,
      ...(st === null ? {} : { state: st.state, ...(st.by === null ? {} : { stateBy: st.by }) }),
      ...(housekeeping ? { housekeeping: true as const } : {}),
    };
  });
  return { memories, name };
}

/** Every id the given words name, each with its name when the store knows it. */
function namesFor(texts: readonly string[], name: (id: string) => string | null): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of texts) {
    for (const id of idsIn(t)) {
      if (out.has(id)) continue;
      const n = name(id);
      if (n !== null) out.set(id, n);
    }
  }
  return out;
}

/** A step with the memory ids in its words named. */
function namedStep(x: ResidentChatStep, names: ReadonlyMap<string, string>): ResidentChatStep {
  const summary = withoutIds(x.summary, names);
  return summary === x.summary ? x : { ...x, summary };
}

/** A memory's words (its text, its title, what it changed) with ids named. */
function namedMemory(m: ResidentChatMemory, names: ReadonlyMap<string, string>): ResidentChatMemory {
  return {
    ...m,
    text: withoutIds(m.text, names),
    title: m.title === null ? null : withoutIds(m.title, names),
    ...(m.changed === undefined ? {} : { changed: { was: withoutIds(m.changed.was, names) } }),
  };
}

export class ResidentChat {
  private readonly deps: ResidentChatDeps;
  private readonly origins: ReadonlySet<string>;
  private readonly now: () => number;
  private readonly turns: RateLimit;
  private readonly reads: RateLimit;
  /** The page side of each resident's open private-chat conversation, by resident name. */
  private readonly open = new Map<string, Open>();

  constructor(deps: ResidentChatDeps, opts: ResidentChatOptions) {
    this.deps = deps;
    this.origins = new Set(opts.origins.filter((o) => RESIDENT_ORIGIN.test(o)));
    this.now = deps.now ?? ((): number => Date.now());
    this.turns = new RateLimit(opts.turnsPerHour ?? RESIDENT_CHAT_TURNS_PER_HOUR, 60 * 60 * 1000, this.now);
    this.reads = new RateLimit(opts.readsPerHour ?? RESIDENT_CHAT_READS_PER_HOUR, 60 * 60 * 1000, this.now);
    // A conversation that ends anywhere (this door's close, the sweep, its close's last try) takes its lines with it.
    deps.residents.onEnded((conversation) => {
      for (const [name, o] of this.open) if (o.conversation === conversation) this.open.delete(name);
    });
  }

  /**
   * The app's timer: an idle chat's lines dropped first (so a close that then fails, or waits on the ceiling, never
   * keeps them on the page), then idle private-chat conversations closed (and a failed close tried again), whatever
   * the schedule says. Never throws.
   */
  async sweep(): Promise<number> {
    for (const [name, o] of this.open) if (!o.inFlight && this.now() - o.lastAt >= RESIDENT_IDLE_CLOSE_MS) this.open.delete(name);
    if (!this.deps.on()) return 0;
    try {
      return await this.deps.residents.sweepConversations({ chatOnly: true });
    } catch {
      return 0;
    }
  }

  /** Open conversations with page lines, for a status line and tests. */
  openChats(): number {
    return this.open.size;
  }

  /**
   * RES1e: at start, the open conversations that kept their lines come back (`Residents#reopenKept`) with their page
   * lines, so the page shows them and "end conversation" still writes up. Never throws. Returns how many came back.
   */
  async reload(): Promise<number> {
    if (!this.deps.on()) return 0;
    try {
      const holders = Object.values(RESIDENT_CHAT_HOLDERS);
      const steward = RESIDENT_CHAT_HOLDERS[STEWARD] ?? "Mike";
      const back = await this.deps.residents.reopenKept((opener) => ({ withWhom: residentChatWith(opener, holders, steward), keptWithWhom: residentChatWith(opener, holders, steward, true) }));
      for (const b of back) {
        const lines: ChatLine[] = [];
        let turn = 0;
        for (const l of b.lines) {
          if (l.role === "user") turn += 1;
          lines.push({ role: l.role, who: l.who, text: l.text, turn: Math.max(1, turn), at: l.at });
        }
        this.open.set(b.name, { conversation: b.conversation, lines, steps: [], turn, lastAt: this.now(), inFlight: false });
      }
      return back.length;
    } catch {
      return 0;
    }
  }

  /**
   * RES1e: "Past conversations", for a link's holder only (the route's gate): the kept ones listed (date, who, a line
   * count), or one of them read-only with `id`. Never a forgotten or erased one. A resident that never kept one lists
   * none, whatever its switch says.
   */
  private async pastBody(name: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const kept = this.deps.residents.keeps(name);
    const id = typeof body["id"] === "string" ? body["id"] : null;
    if (id === null) return { resident: name, transcripts: kept, conversations: this.deps.residents.pastConversations(name) };
    let lines: Awaited<ReturnType<Residents["pastConversation"]>> = null;
    try {
      lines = /^[0-9a-f-]{36}$/.test(id) ? await this.deps.residents.pastConversation(name, id) : null;
    } catch (err) {
      if (!(err instanceof ResidentRefused)) throw err;
    }
    if (lines === null) return { resident: name, transcripts: kept, conversation: null };
    // Kept as said; memory ids named now, as the open conversation's are (RES1d), so a memory forgotten since is never named.
    const names = (await this.panel(name, lines.filter((l) => l.role === "assistant").map((l) => l.text))).names;
    return { resident: name, transcripts: kept, conversation: { id, lines: lines.map((l) => ({ role: l.role, who: l.who, text: l.role === "assistant" ? withoutIds(l.text, names) : l.text, at: l.at })) } };
  }

  // ── the doors ─────────────────────────────────────────────────────────────

  private headers(req: IncomingMessage): Record<string, string> {
    const from = req.headers["origin"];
    return {
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin",
      ...(typeof from === "string" && this.origins.has(from) ? { "Access-Control-Allow-Origin": from } : {}),
    };
  }

  private json(req: IncomingMessage, res: ServerResponse, status: number, body: Record<string, unknown>): void {
    if (res.headersSent) return;
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...this.headers(req) });
    res.end(`${JSON.stringify(body)}\n`);
  }

  /** The route (`server.ts#Route`). `false` for anything that isn't a good link's request: the server's own 404 answers. */
  readonly route = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> => {
    if (!url.pathname.startsWith("/resident/")) return false;
    if (!this.deps.on()) return false;
    const m = /^\/resident\/([^/]+)\/(state|turn|close|past)$/.exec(url.pathname);
    if (m === null || !RESIDENT_NAME.test(m[1] ?? "")) return false;
    const from = req.headers["origin"];
    if (typeof from !== "string" || !this.origins.has(from)) return false;
    if (req.method === "OPTIONS") {
      // A preflight carries no token: it says nothing about whether this resident exists.
      req.resume();
      res.writeHead(204, { ...this.headers(req), "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": `content-type, ${RESIDENT_CHAT_KEY_HEADER}`, "Access-Control-Max-Age": "600" });
      res.end();
      return true;
    }
    if (req.method !== "POST") return false;
    let body: Record<string, unknown> | null;
    try {
      body = await readBody(req);
    } catch {
      body = null;
    }
    const name = m[1] as string;
    const holder = this.holderOf(req, body, name);
    if (holder === null) return false;
    if (body === null) return this.json(req, res, 400, { error: "body" }), true;
    const door = m[2] as "state" | "turn" | "close" | "past";
    try {
      if (!(door === "state" || door === "past" ? this.reads : this.turns).take(holder.hash)) return this.json(req, res, 429, { error: "slow-down", reply: RESIDENT_CHAT_WORDS.slowDown }), true;
      // RES1e: the page SHOWED this speaker the notice for the switch's current `since` (its ack rides every call after):
      // told from now, before anything this call says is kept. An old page that never shows it never acks.
      this.ackTold(name, holder.name, body["told"]);
      if (door === "past") this.json(req, res, 200, await this.pastBody(name, body));
      else if (door === "state") this.json(req, res, 200, await this.stateBody(name, holder.name));
      else if (door === "turn") await this.turn(req, res, name, holder.name, body);
      else await this.close(req, res, name);
    } catch (err) {
      try {
        this.deps.onError?.(err);
      } catch {
        /* a log, not a gate */
      }
      this.json(req, res, 500, { error: "failed", reply: RESIDENT_CHAT_WORDS.failed });
    }
    return true;
  };

  /** The link's holder, when the token (body `k`, else the header) is a live link to THIS resident; else null. */
  private holderOf(req: IncomingMessage, body: Record<string, unknown> | null, name: string): { name: string; hash: string } | null {
    const header = req.headers[RESIDENT_CHAT_KEY_HEADER];
    const k = typeof body?.["k"] === "string" ? body["k"] : typeof header === "string" ? header : null;
    if (k === null || !RESIDENT_CHAT_TOKEN.test(k)) return null;
    const hash = chatTokenHash(k);
    const link = this.deps.accounts.residents.chatLinkByHash(hash);
    if (link === null || link.name !== name || this.deps.accounts.residents.get(name) === null) return null;
    const holder = Object.hasOwn(RESIDENT_CHAT_HOLDERS, link.holder) ? RESIDENT_CHAT_HOLDERS[link.holder] : undefined;
    return holder === undefined ? null : { name: holder, hash };
  }

  /** The page side of the resident's open conversation, when the frame still has it open. */
  private openOf(name: string): Open | null {
    const o = this.open.get(name);
    if (o === undefined) return null;
    if (this.deps.residents.isOpen(o.conversation)) return o;
    this.open.delete(name);
    return null;
  }

  private spend(name: string, pace: ResidentPace): Record<string, unknown> {
    const b = this.deps.residents.budget(name);
    const used = b.spentMicros + b.reservedMicros;
    return {
      month: b.month,
      spent: dollars(used),
      cap: dollars(b.capMicros),
      pace,
      line: `${dollars(used)} of ${dollars(b.capMicros)} this month${pace === "slow" ? ` (past ${String(Math.round(RESIDENT_SLOW_SHARE * 100))}%)` : pace === "resting" ? ` (resting until ${monthTurns(this.now())})` : ""}; a conversation stops only at ${String(Math.round(RESIDENT_CEILING_SHARE * 100))}%.`,
    };
  }

  /**
   * The panel, read from the resident's own store: recent memories (RES1d: with their marks and states), its page, last
   * night's dream and reflection; and `names`, every memory id in those words or in `also` (a turn's reply and steps)
   * with its name, for `withoutIds`. Store reads only, in its queue.
   */
  private async panel(name: string, also: readonly string[] = []): Promise<{ body: Record<string, unknown>; names: ReadonlyMap<string, string> }> {
    try {
      return await this.deps.residents.read(name, (server: McpServer) => {
        const c = server.counterpart;
        const store = c.store;
        const today = store.today();
        const since = new Date(Date.parse(`${today}T12:00:00Z`) - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const recentIds = store.list({ type: "memory", archived: false, notSource: "told", learnedOnFrom: since });
        const ids = recentIds.length >= RESIDENT_CHAT_MEMORIES ? recentIds : store.list({ type: "memory", archived: false, notSource: "told" });
        // A memory it deleted is on a hold (undoable for a while): not listed, as the engine's own reads don't; nor one
        // whose hold an erase has claimed, or that is erased (the deny-list).
        const held = new Set(store.holds().map((h) => h.id));
        const denied = new Set(store.deniedIds());
        const rows = ids
          .flatMap((id) => {
            if (held.has(id) || denied.has(id)) return [];
            const r = store.row(id);
            return r === undefined ? [] : [r];
          })
          .sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0) || (a.id < b.id ? 1 : -1))
          .slice(0, RESIDENT_CHAT_MEMORIES);
        const listed = panelMemories(store, rows, denied);
        const page = c.selfPage();
        const dream = store.dreams({ limit: 5 }).find((d) => d.state !== "undone" && d.journal !== null) ?? null;
        const reflection = store.reflections({ limit: 5 }).find((x) => x.entry !== null) ?? null;
        const words = [
          ...listed.memories.flatMap((m) => [m.text, m.title ?? "", m.changed?.was ?? ""]),
          page?.body ?? "",
          dream?.journal ?? "",
          dream?.title ?? "",
          reflection?.entry ?? "",
          ...also,
        ];
        const names = namesFor(words, listed.name);
        return {
          body: {
            memories: listed.memories.map((m) => namedMemory(m, names)),
            page: page === null ? null : { body: withoutIds(page.body, names), revisedOn: page.revisedOn },
            night: {
              dream: dream === null ? null : { date: dream.date, title: dream.title === null ? null : withoutIds(dream.title, names), journal: withoutIds(dream.journal ?? "", names) },
              reflection: reflection === null ? null : { date: reflection.date, entry: withoutIds(reflection.entry ?? "", names) },
            },
          },
          names,
        };
      });
    } catch (err) {
      if (err instanceof ResidentRefused) return { body: { memories: [], page: null, night: { dream: null, reflection: null } }, names: new Map() };
      throw err;
    }
  }

  private async stateBody(name: string, you: string): Promise<Record<string, unknown>> {
    const pace = this.deps.residents.pace(name);
    const o = this.openOf(name);
    // The lines and steps are kept as said; memory ids are named now, so one forgotten since is dropped (RES1d).
    const said = o === null ? [] : o.lines.filter((l) => l.role === "assistant").map((l) => l.text);
    const stepWords = o === null ? [] : o.steps.flatMap((t) => t.steps.map((x) => x.summary));
    const panel = await this.panel(name, [...said, ...stepWords]);
    const step = (x: ResidentChatStep): ResidentChatStep => namedStep(x, panel.names);
    return {
      resident: name,
      name: residentDisplayName(name),
      you,
      pace,
      spend: this.spend(name, pace),
      open: o !== null,
      // A message is being answered now (the page can hold a resend).
      inFlight: o?.inFlight ?? false,
      lines: o === null ? [] : o.lines.map((l) => ({ role: l.role, who: l.who, text: l.role === "assistant" ? withoutIds(l.text, panel.names) : l.text, turn: l.turn })),
      steps: o === null ? [] : (o.steps.at(-1)?.steps ?? []).map(step),
      // TRY10: the last turn's `cameToMind` (the turn door's), none before the first.
      cameToMind: o === null ? [] : [...(o.steps.at(-1)?.came ?? [])],
      allSteps: o === null ? [] : o.steps.flatMap((t) => t.steps.map((s) => ({ ...step(s), turn: t.turn }))),
      ...panel.body,
      // RES1e: whether this resident keeps transcripts, the page's top line when it does, and the one-time notice.
      transcripts: this.keptBlock(name, you),
    };
  }

  /**
   * RES1e: the transcripts block a page shows: off, `{on: false}` (its own line stays); on, the top line, `since` (the
   * switch's current on, which the page's ack names) and, until this speaker's page acks it, the notice. A speaker is
   * told only by that ack (`ackTold`), never by the notice being sent: a page that doesn't show it never acks, and
   * nothing that speaker says is kept.
   */
  private keptBlock(name: string, you: string): { on: boolean; line: string | null; notice: string | null; past: number; since: number | null; keptHere: boolean } {
    // How many kept conversations a "Past conversations" fold would list (a page shows the fold when there are any),
    // and whether the open conversation kept any line (the page's end words say the transcript stays only then).
    const past = this.deps.residents.pastConversations(name).length;
    const o = this.openOf(name);
    const here = o === null ? null : this.deps.accounts.residents.conversation(o.conversation);
    const keptHere = here !== null && here.lines > 0 && here.forgottenAt === null && here.erasedAt === null;
    const row = this.deps.accounts.residents.get(name);
    if (row === null || row.transcripts !== "on" || row.transcriptsSince === null) return { on: false, line: null, notice: null, past, since: null, keptHere };
    const who = residentDisplayName(name);
    const told = this.deps.accounts.residents.toldOfTranscripts(name, you);
    return { on: true, line: residentKeptTopLine(who, Object.values(RESIDENT_CHAT_HOLDERS)), notice: told ? null : residentKeptNotice(who), past, since: row.transcriptsSince, keptHere };
  }

  /** RES1e: a page's ack (`told`: the `since` of the notice it showed); counted only for the switch's current `since`. */
  private ackTold(name: string, you: string, told: unknown): void {
    if (typeof told !== "number") return;
    const row = this.deps.accounts.residents.get(name);
    if (row === null || row.transcripts !== "on" || row.transcriptsSince !== told) return;
    if (!this.deps.accounts.residents.toldOfTranscripts(name, you)) this.deps.accounts.residents.noteToldOfTranscripts(name, you, Math.max(this.now(), told));
  }

  private refusal(req: IncomingMessage, res: ServerResponse, name: string, err: ResidentRefused): void {
    const who = residentDisplayName(name);
    if (err.reason === "busy" || err.reason === "closed") return this.json(req, res, 409, { error: "busy", reply: RESIDENT_CHAT_WORDS.busy(who) });
    if (err.reason === "resting") return this.json(req, res, 503, { error: "resting", reply: RESIDENT_CHAT_WORDS.resting(who, monthTurns(this.now())) });
    if (err.reason === "paused") return this.json(req, res, 503, { error: "paused", reply: RESIDENT_CHAT_WORDS.paused(who) });
    return this.json(req, res, 503, { error: "gone", reply: RESIDENT_CHAT_WORDS.gone(who) });
  }

  private async turn(req: IncomingMessage, res: ServerResponse, name: string, you: string, body: Record<string, unknown>): Promise<void> {
    const text = typeof body["text"] === "string" ? body["text"].replace(/\r\n?/g, "\n").trim() : "";
    if (text.length === 0) return this.json(req, res, 400, { error: "empty" });
    if (text.length > RESIDENT_CHAT_MAX_CHARS) return this.json(req, res, 400, { error: "too-long", reply: RESIDENT_CHAT_WORDS.tooLong });
    const residents = this.deps.residents;
    let o = this.openOf(name);
    let opened = false;
    if (o === null) {
      // Opened only when there is a message to send (its wake claims as it is composed: INTERFACE-GAPS).
      try {
        const holders = Object.values(RESIDENT_CHAT_HOLDERS);
        const steward = RESIDENT_CHAT_HOLDERS[STEWARD] ?? "Mike";
        // RES1e: the with-line it gets while the switch is on (read at each message), beside today's.
        const { conversation } = await residents.open(name, residentChatWith(you, holders, steward), { chat: true, keptWithWhom: residentChatWith(you, holders, steward, true) });
        o = { conversation, lines: [], steps: [], turn: 0, lastAt: this.now(), inFlight: false };
        this.open.set(name, o);
        opened = true;
      } catch (err) {
        if (err instanceof ResidentRefused) return this.refusal(req, res, name, err);
        throw err;
      }
    }
    let reply: ResidentReply;
    const answering = o;
    // A message while another is being answered is refused BEFORE the flag is touched, so only the turn that set
    // `inFlight` clears it (a refused second message must not let the sweep drop a conversation mid-answer).
    if (answering.inFlight) return this.refusal(req, res, name, new ResidentRefused("busy", RESIDENT_WORDS.busy));
    answering.inFlight = true;
    try {
      reply = await residents.say(o.conversation, text, { from: you });
    } catch (err) {
      // RES1d: a turn that failed after some of its tool calls landed (a later model call refused or overloaded: the
      // live server makes each call once) still did them: they are this conversation's steps, so the panel shows and
      // counts what its memory really did. The message gets no lines (it failed: the page puts it back in the box).
      const landed = callsBeforeThrow(err);
      if (landed.length > 0) {
        o.turn += 1;
        o.steps.push({ turn: o.turn, steps: chatSteps(landed, null, 0) });
        o.lastAt = this.now();
      }
      // A conversation this message opened that has nothing in it is closed at once (no model call): never left busy.
      if (opened && o.lines.length === 0 && landed.length === 0) await residents.close(o.conversation).catch(() => undefined);
      if (err instanceof ResidentRefused) return this.refusal(req, res, name, err);
      throw err;
    } finally {
      answering.inFlight = false;
    }
    const at = this.now();
    o.lastAt = at;
    o.turn += 1;
    const turn = o.turn;
    const who = residentDisplayName(name);
    const said = reply.reply.length === 0 ? "(no reply)" : reply.reply;
    // Kept as said (RES1d): memory ids are named only in an answer, so a memory forgotten since is never named later.
    o.lines.push({ role: "user", who: you, text, turn, at }, { role: "assistant", who, text: said, turn, at });
    const raw = chatSteps(reply.calls, null, reply.cameToMind ?? 0);
    // TRY10: what came to mind, by id: the engine's own per-turn recall first, then what the model's recalls delivered.
    const came = [...new Set([...(reply.cameToMindIds ?? []), ...reply.calls.flatMap((c) => (c.name === "recall" && c.ok && c.structured !== null ? recallDelivered(c.structured) : []))])].slice(0, 20);
    o.steps.push({ turn, steps: raw, came });
    // Named as the panel names them: a step's words stay the same as its memory's (the page matches them by words).
    const panel = await this.panel(name, [said, ...raw.map((x) => x.summary)]);
    const named = withoutIds(said, panel.names);
    const steps = raw.map((x) => namedStep(x, panel.names));
    const pace = residents.pace(name);
    this.json(req, res, 200, {
      reply: named,
      turn,
      steps,
      open: true,
      ...(reply.toldOverCap ? { overCap: true } : {}),
      ...(reply.ended === "ceiling" ? { ceiling: true } : {}),
      spend: this.spend(name, pace),
      memories: panel.body["memories"],
      // RES1e: as `state` gives it (a speaker who wasn't told yet is told here; their next line is kept).
      transcripts: this.keptBlock(name, you),
      // TRY10: what came to mind with this message, by id (its own store's, ids only): the page's Subconscious shows the
      // ones its list has, and is quiet when there are none. The state door gives the last turn's.
      cameToMind: came,
    });
  }

  /** "End conversation": the page's lines go first, then the close (its write-up) runs, however long it takes. */
  private async close(req: IncomingMessage, res: ServerResponse, name: string): Promise<void> {
    const o = this.openOf(name);
    if (o === null) return this.json(req, res, 200, { closed: false, open: false });
    this.open.delete(name);
    let wroteUp = false;
    try {
      const done = await this.deps.residents.close(o.conversation);
      wroteUp = !done.kept && done.ended !== "empty";
    } catch (err) {
      // Busy (a message mid-answer) leaves it open, with its lines. Any other failure keeps
      // the conversation for its write-up, which the sweep tries again (`Residents#close`).
      if (err instanceof ResidentRefused && err.reason === "busy") {
        if (this.deps.residents.isOpen(o.conversation)) this.open.set(name, o);
        return this.refusal(req, res, name, err);
      }
      if (!(err instanceof ResidentRefused)) {
        try {
          this.deps.onError?.(err);
        } catch {
          /* a log */
        }
      }
    }
    this.json(req, res, 200, { closed: true, open: false, wroteUp });
  }
}
