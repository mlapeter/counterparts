/**
 * WHAT THE GEMINI ADDRESS OFFERS AND ANSWERS (2026-12-27): five tools over the person's saved notes, and results that
 * hold the notes and plain facts alone.
 *
 * Every call still goes through the same doors as on `/mcp` (`recall`, `remember`, `delete_memory`), behind the same
 * limiter, so each check, refusal and withholding there holds here. This file stands in front of them: it answers
 * `initialize` and the list itself, turns its five tools into those calls, and builds each result from a LIST OF WHAT MAY
 * BE SAID. Nothing a door answered passes through: a search gives up its ids only, and each note is read from the store
 * again, as the result is built.
 *
 * LEFT OUT (`mayShow`): the counterpart's notes about itself or about the two of them, its page, dreams, reflections,
 * chapters and their summaries, handoffs, cards, beliefs, and the starter notes. A night's merge of the person's own
 * notes stays: it stands in their place. A core memory with no mark saying whose it is is left out too, since most are
 * the counterpart's own.
 *
 * Results go in the text part only, as JSON. A call that throws is told in this file's words, never the shared ones,
 * which speak to the assistant.
 */
import type { McpServer } from "../../src/adapters/mcp/index.js";
import { ERROR_CODES, failure, negotiateVersion, success } from "../../src/adapters/mcp/index.js";
import type { Id, Request, Response } from "../../src/adapters/mcp/index.js";
import { shownTitle } from "../../src/adapters/mcp/deliberate.js";
import type { HttpMcpServer } from "../../src/adapters/remote/http.js";
import { isCounterpartIdentityRow, isReaderSelfRow } from "../../src/core/reader-note.js";
import { headOf, requestsOf } from "../../src/core/recall/standing.js";
import { CONDITION_CHARS } from "../../src/core/said-line.js";
import { shownBody } from "../../src/core/self/mentions.js";
import { rowTombstoned } from "../../src/core/store/index.js";
import { isTold } from "../../src/core/told.js";
import { QUOTA_CONTACT } from "./limits.js";

type Json = Record<string, unknown>;
type Store = McpServer["counterpart"]["store"];

/** A search shows a note whole up to this many characters; past it, its start, and says so. */
export const SEARCH_TEXT_CHARS = 1_200;
/** How many of the inner search's pages one search may go through when everything on a page is left out. */
const SEARCH_PAGES = 3;

/** How long a note counts as shown to a connection, how many each keeps, and how many connections are kept. */
export const SHOWN_MS = 60 * 60_000;
export const SHOWN_MAX = 200;
export const CONNECTIONS_MAX = 2_000;

// ── what a connection was shown ─────────────────────────────────────────────

export interface ShownHere {
  add(id: string): void;
  has(id: string): boolean;
}

/**
 * WHICH NOTES EACH CONNECTION WAS SHOWN (one sign-in is one connection, through every refresh): only these can be
 * deleted or updated from it. Kept in this process alone, so a restart forgets it and the person is told to search
 * first. Not on the store's own server: that one closes after ten idle minutes.
 */
export class ShownThere {
  private readonly grants = new Map<string, Map<string, number>>();
  private readonly now: () => number;
  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }
  /** No grant named: nothing is kept, so nothing can be deleted or updated. */
  of(grant: string | undefined): ShownHere {
    return {
      add: (id) => {
        if (grant === undefined) return;
        const ids = this.grants.get(grant) ?? new Map<string, number>();
        ids.delete(id);
        ids.set(id, this.now());
        if (ids.size > SHOWN_MAX) ids.delete(ids.keys().next().value as string);
        this.grants.delete(grant);
        this.grants.set(grant, ids);
        if (this.grants.size > CONNECTIONS_MAX) this.grants.delete(this.grants.keys().next().value as string);
      },
      has: (id) => {
        const at = grant === undefined ? undefined : this.grants.get(grant)?.get(id);
        return at !== undefined && this.now() - at < SHOWN_MS;
      },
    };
  }
}

// ── the five tools ──────────────────────────────────────────────────────────

export const GEMINI_INSTRUCTIONS =
  "Counterparts keeps the notes a person has chosen to save, and shares them between the AI apps they connect. Results are saved notes, in the words they were saved in, with their dates. A note may say who should not be told about it; that wish comes with the note.";

const str = (description: string): Json => ({ type: "string", description });
const ID = str("The note's id, as a search gave it.");
const annotations = (title: string, writes: boolean): Json => ({ title, readOnlyHint: !writes, destructiveHint: writes, idempotentHint: !writes, openWorldHint: false });
const tool = (name: string, title: string, writes: boolean, description: string, properties: Json, required: string[]): Json => ({ name, title, description, inputSchema: { type: "object", properties, required }, annotations: annotations(title, writes) });

export const GEMINI_TOOLS: readonly Json[] = [
  tool("search_memories", "Search saved notes", false, "Finds the person's saved notes that match a question, by words, meaning and dates. Returns up to ten a page.", { query: str("What to look for, in plain words. A time, such as last week, narrows it."), page: { type: "integer", minimum: 1, description: "Which page of results; 1 when left out." } }, ["query"]),
  tool("get_memory", "Open a saved note", false, "Returns one saved note whole.", { id: ID }, ["id"]),
  tool("save_memory", "Save a note", true, "Saves one new note to the person's memory. Every AI app connected to the account can read it.", { text: str("What to save, complete enough to make sense later."), title: str("A short title.") }, ["text"]),
  tool("update_memory", "Update a saved note", true, "Replaces a saved note with new words. The earlier version is kept behind the new one.", { id: ID, text: str("The whole note as it now stands."), title: str("A short title; the old one is kept when left out.") }, ["id", "text"]),
  tool("delete_memory", "Delete a saved note", true, "Deletes one saved note. It is hidden at once and erased after 24 hours; until then, undo brings it back.", { id: ID, undo: { type: "boolean", description: "true brings back a note deleted in the last 24 hours." } }, ["id"]),
];

const NAMES: ReadonlySet<string> = new Set(GEMINI_TOOLS.map((t) => String(t["name"])));

// ── what may be said ────────────────────────────────────────────────────────

const WHAT = "Saved notes, in the words they were saved in. What a note says about who may be told still holds.";
const PRIVATE_LONG = "This note says who may be told about it, at more length than fits here, so neither its title nor its text is shown. Opened by its id, it comes whole.";
const SEARCH_FIRST = "no note with that id was shown on this connection in the last hour. Search for it first.";
const TROUBLE = "something went wrong on the server";

/** Why a call did nothing, by the doors' own reason codes. A code not here is `TROUBLE`. */
const WHY: Readonly<Record<string, string>> = {
  "scope-off": `memory is off for this account. It can be turned back on from Claude or ChatGPT, once one is connected to the same account, or by writing to ${QUOTA_CONTACT}.`,
  "text-required": "there was no text.",
  "secret-in-name": "the title held a password, key or card number.",
  "empty-after-redaction": "without the password, key or card number in it, nothing was left to keep.",
  "content-empty": "there was no text.",
  "content-stub": "there was too little in it to keep.",
  "content-too-short": "the text was too short to keep.",
  "content-too-few-words": "the text was too short to keep.",
  "duplicate-content": "a note with exactly these words is already saved.",
  "store-full": `this memory is full. Everything already saved is still there. More room can be asked for at ${QUOTA_CONTACT}.`,
  "store-busy": "the memory was busy. It may work in a moment.",
  "night-under-way": "this memory's nightly tidying is under way. It can be done once that has finished.",
  "not-held": "that note is not deleted, so there is nothing to bring back.",
  "already-removed": "that note was erased for good, and can't be brought back.",
  "already-erasing": "that note's 24 hours have passed, and it can't be brought back.",
  "unknown-id": "there is no deleted note with that id.",
  "not-shown": SEARCH_FIRST,
  "no-query": "there was no question.",
  "bad-page": "page is a whole number, from 1.",
  "bad-undo": "undo is true or false.",
};

/** How each tool says it did nothing: the field, and how its sentence opens. */
const NOT: Readonly<Record<string, readonly [string, string]>> = {
  search_memories: ["searched", "Nothing was searched"],
  get_memory: ["found", "The note was not opened"],
  save_memory: ["saved", "Not saved"],
  update_memory: ["updated", "Not updated"],
  delete_memory: ["deleted", "Not deleted"],
  undo: ["restored", "Not brought back"],
};

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** May this row be shown here at all? On top of what ordinary recall withholds, which the caller has already asked. */
function mayShow(store: Store, id: string): ReturnType<Store["row"]> {
  const row = store.row(id);
  if (row === undefined || row.type !== "memory" || rowTombstoned(row) || store.deniedIds().includes(id)) return undefined;
  if (isTold(row) || isReaderSelfRow(row) || row.about === "me" || row.about === "us") return undefined;
  const whose = row.about === "owner" || row.about === "work" || row.about === "world";
  if (!whose && (row.kind === "self" || isCounterpartIdentityRow(row))) return undefined;
  if (row.source === "episode" || row.source === "dreamed" || row.source === "reflection" || (row.origin_ref ?? "").startsWith("reflection:")) return undefined;
  let meta: Json;
  try {
    meta = JSON.parse(row.meta || "{}") as Json;
  } catch {
    return undefined; // what it is can't be told
  }
  return ["chapter", "chapterSummary", "reflection", "dreamed"].some((k) => k in meta) ? undefined : row;
}

/** The start of a long text, ended at a sentence or a word. */
function startOf(body: string): string {
  const cut = body.slice(0, SEARCH_TEXT_CHARS);
  const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  const end = sentence > SEARCH_TEXT_CHARS / 2 ? sentence + 1 : cut.search(/\s\S*$/);
  return `${cut.slice(0, end > 0 ? end : SEARCH_TEXT_CHARS - 1).trimEnd()} …`;
}

/** One note as this address says it, or null when it may not be shown. `whole`: never cut. */
function noteOf(store: Store, id: string, whole: boolean): { note: Json; shown: boolean } | null {
  const row = mayShow(store, id);
  if (row === undefined) return null;
  const body = shownBody(store, id, row.body);
  const title = shownTitle(row.title);
  const cut = !whole && body.length > SEARCH_TEXT_CHARS;
  const said = cut ? startOf(body) : body;
  // WHO MAY BE TOLD travels with the note: whatever it asks that these words leave out, its newer version's asks too.
  const here = oneLine(`${title ?? ""} ${said}`);
  const asks = requestsOf(store, id).filter((a) => !here.includes(a)).join(" ");
  const newer = headOf(store, id);
  const plain = {
    saved_on: row.learned_on.slice(0, 10),
    ...(row.occurred_on == null ? {} : { happened_on: row.occurred_on }),
    ...(row.event_date === null ? {} : { due_on: row.event_date }),
    ...(newer === null || mayShow(store, newer) === undefined ? {} : { replaced_by: newer }),
  };
  if (!whole && asks.length > CONDITION_CHARS) return { note: { id, ...plain, note: PRIVATE_LONG }, shown: false };
  return {
    note: { id, ...(title === null || title.length === 0 ? {} : { title }), text: said, ...(asks.length === 0 ? {} : { who_may_be_told: asks }), ...plain, ...(cut ? { cut: `This is the start of a longer note (${String(body.length)} characters). Opened by its id, it comes whole.` } : {}) },
    shown: true,
  };
}

// ── the door ────────────────────────────────────────────────────────────────

export interface GeminiServerOptions {
  readonly store: Store;
  readonly shown: ShownHere;
  /** A call that did nothing, for the log: the tool and a reason code, never a word of the call. */
  readonly onRefused?: (tool: string, reason: string) => void;
  /** A call that threw. */
  readonly onError?: (err: unknown) => void;
}

/** Did nothing, and why, by code. */
class Refusal extends Error {
  readonly code: string;
  readonly why: string;
  constructor(code: string, why = WHY[code] ?? `${TROUBLE}.`) {
    super(code);
    this.code = code;
    this.why = why;
  }
}

/** `inner` (the store's server, behind the limiter) as the Gemini address shows it, for one request. */
export function geminiServer(inner: HttpMcpServer, opts: GeminiServerOptions): HttpMcpServer {
  const { store, shown } = opts;
  let client: string | null = null;
  let version: string | null = null;

  /** One of the store's own tools, belonging to no chat. Its answer is read for facts and never passed on. */
  const ask = async (name: string, args: Json, seen: readonly string[] = []): Promise<Json> => {
    const answer = await inner.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } as Request, { client: null, apart: new Set(seen) });
    const said = answer !== null && "result" in answer ? answer.result["structuredContent"] : null;
    if (said === null || typeof said !== "object") throw new Error(`${name} gave no result`);
    const body = said as Json;
    if (body["stoodDown"] === true) throw new Refusal("scope-off");
    const code = typeof body["reason"] === "string" ? body["reason"] : "";
    if (code === "rate-limited") throw new Refusal(code, `there were too many calls in a short time. It will work again in about ${Number(body["retryAfterSeconds"]) > 60 ? "ten minutes" : "a minute"}.`);
    if (code === "scope-off" || code === "store-full" || code === "store-busy") throw new Refusal(code);
    return body;
  };
  /** A note this connection was shown, that is still there and current. */
  const mine = (id: string): boolean => shown.has(id) && mayShow(store, id) !== undefined;

  const search = async (args: Json): Promise<Json> => {
    const query = text(args["query"]);
    if (query.length === 0) throw new Refusal("no-query");
    const from = args["page"] === undefined || args["page"] === null ? 1 : Number(args["page"]);
    if (!Number.isInteger(from) || from < 1) throw new Refusal("bad-page");
    for (let page = from; ; page++) {
      // `ids: []` keeps a question a question: a few exact ones ("what's still open") are a list of their own without it.
      const got = await ask("recall", { question: query, mode: "facts", page, ids: [] });
      if (!Array.isArray(got["ids"])) throw new Refusal(String(got["reason"]));
      const found = [...new Set(got["ids"] as string[])].flatMap((id) => noteOf(store, id, false) ?? []);
      const more = Number(got["pages"]) > page;
      if (found.length === 0 && more && page < from + SEARCH_PAGES - 1) continue;
      for (const f of found) if (f.shown) shown.add(String(f.note["id"]));
      return { about: WHAT, notes: found.map((f) => f.note), page, ...(more ? { next_page: page + 1 } : {}), ...(found.length > 0 || more ? {} : { message: "No saved note matches." }) };
    }
  };

  const get = async (args: Json): Promise<Json> => {
    const id = text(args["id"]);
    const missing = new Refusal("not-found", "there is no saved note with that id.");
    // Only a note's own id: the door behind also opens titles, nights and chapters.
    if (!/^mem_[0-9a-z]+$/i.test(id)) throw missing;
    const got = await ask("recall", { ids: [id] });
    const opened = Array.isArray(got["memories"]) && (got["memories"] as Json[]).some((m) => m["id"] === id);
    const note = opened ? noteOf(store, id, true) : null;
    if (note === null) throw missing;
    shown.add(id);
    return { about: WHAT, note: note.note };
  };

  /** Save, or update `over`. */
  const write = async (args: Json, over?: string): Promise<Json> => {
    const title = text(args["title"]);
    const got = await ask("remember", { text: text(args["text"]), ...(title.length === 0 ? {} : { title }), ...(over === undefined ? {} : { updates: over, how: "changed" }) });
    const id = got["id"];
    if (got["stored"] !== true || typeof id !== "string") throw new Refusal(String(got["gate"] ?? got["reason"]));
    shown.add(id);
    const removed = typeof got["removed"] === "string" ? { left_out: "A password, key or card number was taken out before saving; the rest was kept." } : {};
    if (over === undefined) return { saved: true, id, ...removed };
    if (headOf(store, over) === id) return { updated: true, id, replaces: over, earlier_version: "kept", ...removed };
    const unrelated = (got["settled"] as Json | undefined)?.["held"] === true ? ", because the two look unrelated" : "";
    return { updated: false, saved: true, id, message: `The new words were saved as a note of their own. The earlier note was left as it was${unrelated}.`, ...removed };
  };

  const update = async (args: Json): Promise<Json> => {
    const id = text(args["id"]);
    if (text(args["text"]).length === 0) throw new Refusal("text-required");
    if (!mine(id)) throw new Refusal("not-shown");
    if (headOf(store, id) !== null) throw new Refusal("replaced", "a newer version has replaced that note. Search for it first.");
    return write(args, id);
  };

  const remove = async (args: Json): Promise<Json> => {
    const id = text(args["id"]);
    // An undo only restores, and a search can't find a deleted note, so it doesn't ask what was shown.
    if (args["undo"] === true) {
      const back = await ask("delete_memory", { id, undo: true }, [id]);
      if (back["ok"] !== true) throw new Refusal(String(back["reason"]));
      return { restored: true, id };
    }
    if (args["undo"] !== undefined && args["undo"] !== null && args["undo"] !== false) throw new Refusal("bad-undo");
    if (!mine(id)) throw new Refusal("not-shown");
    const gone = await ask("delete_memory", { id }, [id]);
    if (gone["ok"] !== true) throw new Refusal(String(gone["reason"]));
    return { deleted: true, id, can_be_undone_until: String(gone["erasedAfter"]) };
  };

  const call = async (id: Id, name: string, args: Json): Promise<Response> => {
    const answer = (body: Json, isError: boolean): Response => success(id, { content: [{ type: "text", text: JSON.stringify(body) }], isError });
    try {
      return answer(await (name === "search_memories" ? search(args) : name === "get_memory" ? get(args) : name === "save_memory" ? write(args) : name === "update_memory" ? update(args) : remove(args)), false);
    } catch (err) {
      const [field, opens] = NOT[name === "delete_memory" && args["undo"] === true ? "undo" : name] as readonly [string, string];
      const refused = err instanceof Refusal;
      opts.onRefused?.(name, refused ? err.code : "threw");
      if (refused) return answer({ [field]: false, message: `${opens}: ${err.why}` }, true);
      opts.onError?.(err);
      // It may have failed after its write.
      const reads = name === "search_memories" || name === "get_memory";
      return answer(reads ? { [field]: false, message: `${opens}: ${TROUBLE}.` } : { message: `It isn't certain whether this was done: ${TROUBLE} partway. A search shows what is saved.` }, true);
    }
  };

  return {
    get clientName() {
      return client;
    },
    get clientVersion() {
      return version;
    },
    async handle(request) {
      const { id, method } = request;
      const params = request.params ?? {};
      if (id === undefined) return null;
      switch (method) {
        // Answered here, never by the store's server: that one would take this client's name for everyone's, and mark the
        // account as one that runs no nights.
        case "initialize": {
          const info = params["clientInfo"] as Json | null | undefined;
          if (typeof info?.["name"] === "string") client = info["name"].slice(0, 128);
          if (typeof info?.["version"] === "string") version = info["version"].slice(0, 64);
          return success(id, { protocolVersion: negotiateVersion(params["protocolVersion"]), capabilities: { tools: { listChanged: false } }, serverInfo: { name: "counterparts", title: "Counterparts", version: "1" }, instructions: GEMINI_INSTRUCTIONS });
        }
        case "ping":
          return success(id, {});
        case "tools/list":
          return success(id, { tools: GEMINI_TOOLS });
        case "tools/call": {
          const name = params["name"];
          if (typeof name !== "string" || !NAMES.has(name)) return failure(id, ERROR_CODES.METHOD_NOT_FOUND, "unknown tool");
          const args = params["arguments"] ?? {};
          if (typeof args !== "object" || Array.isArray(args)) return failure(id, ERROR_CODES.INVALID_PARAMS, "arguments must be an object");
          return call(id, name, args as Json);
        }
        default:
          return failure(id, ERROR_CODES.METHOD_NOT_FOUND, "unknown method");
      }
    },
  };
}
