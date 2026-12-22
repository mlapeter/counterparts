/**
 * THE PRE-SEND CHECK (PAGE-LAB v3 §5 test 4, fidelity arm c; 2026-12-21). A
 * lab switch, the same one as SOURCED-PAGE (`sourced.ts#sourcedPageOn`), off
 * unless a store turns it on. Claude Code only: it rides a PreToolUse hook.
 *
 * A page line that carries a number, a date, a result or a quote can say more
 * than its source, and an outgoing post, letter or email can carry it further.
 * Before words go out (`isOutward`), this matches the draft's factual
 * sentences against memory and hands the model what the sources say, word for
 * word, so it can keep each claim within them:
 *
 *   1. the page lines the draft echoes (the word matcher, page line → draft),
 *      and for a cited one its sources (`sourcesOfLine`, the seam), with what
 *      replaced one that moved;
 *   2. for an uncited line, and for a draft sentence the page doesn't hold,
 *      candidate sources: the text index's best hits for the sentence
 *      (`Store#search`), kept only when DEL1's distinctive-word matcher
 *      (`mentionMatcher`, at the marks' looser thresholds) says the sentence
 *      holds the memory's words.
 *
 * NEVER BLOCKS. It adds context and nothing else: no permission decision, and
 * the hook exits 0 on every path. A PreToolUse hook runs after the model has
 * written the call, so what it says reaches the model with the tool's result:
 * BEFORE a send for a draft tool (`create_draft`), and AFTER it for a direct
 * send, where it can only prompt a correction. Measured 2026-12-21; holding
 * the call would be a block, and that is not this module's to decide.
 *
 * SMALL: the whole text is capped at `CONTEXT_BYTES`. Reads only.
 */
import type { Store } from "../store/index.js";
import { mentionMatcher } from "./mentions.js";
import type { MatchThresholds } from "./mentions.js";
import { findPageRow, pageClaims } from "./page.js";
import type { SelfPage } from "./page.js";
import { contentWords } from "./set-down.js";
import { SOURCED_TUNABLES, isFactual, pageSources, sourcesOfLine } from "./sourced.js";
import type { SentenceSource } from "./sourced.js";

/** Working defaults, held lightly. */
export const PRE_SEND_TUNABLES = {
  /**
   * WHICH TOOLS SEND WORDS TO OTHER PEOPLE: an MCP tool whose name ends, after
   * its last `__`, in one of these (`mcp__<server>__send_message`). Covers
   * the shapes of mail (send, draft, reply, forward), phone and chat letters,
   * and social posts and comments. A tunable: add a host's own name here.
   */
  OUTWARD_TOOLS: [
    "send_message",
    "send_email",
    "send_mail",
    "create_draft",
    "update_draft",
    "reply",
    "reply_all",
    "forward",
    "post",
    "create_post",
    "submit_post",
    "send_post",
    "post_reply",
    "reply_to_post",
    "create_comment",
    "add_comment",
    "reply_comment",
    "reply_shared_comment",
    "publish",
    "tweet",
  ] as readonly string[],
  /** A Bash command that posts words for others: a gh comment, issue, PR body, review or release note. */
  OUTWARD_BASH: [
    String.raw`\bgh\s+(?:pr|issue)\s+(?:comment|create|edit|review)\b`,
    String.raw`\bgh\s+release\s+(?:create|edit)\b`,
    String.raw`\bgh\s+api\b[^\n]*/comments\b`,
  ] as readonly string[],
  /** The input fields that hold the words going out, read on an outward MCP tool. */
  TEXT_FIELDS: ["subject", "title", "text", "body", "message", "content", "comment", "reply", "post", "caption", "description", "note"] as readonly string[],
  /** The whole added text, at most (UTF-8 bytes). */
  CONTEXT_BYTES: 1600,
  /** Draft sentences checked, at most (the factual ones, in order). */
  CLAIMS_MAX: 4,
  /** Sources shown per draft sentence. */
  SOURCES_PER_CLAIM: 2,
  /** One source's excerpt, at most (bytes): its title and its sentence nearest the claim. */
  EXCERPT_BYTES: 280,
  /** The text index's hits read per sentence, before the word matcher keeps some. */
  SEARCH_K: 12,
  /**
   * THE CHECK'S OWN TOKEN MATCH (`Rarity`), beside DEL1's matcher at the
   * marks' thresholds: a token held by at most 5% of the store, two shared.
   * Looser than the marks', because a wrong hit here costs a few bytes of
   * context and a missed source is the error the check exists for. Measured
   * on a 14.8k-memory copy: a product name or a mid-sized number sits at
   * 1-3%, so 2% let a short line ("On <name> we scored <n>%") match nothing.
   */
  MATCH: { rareShare: 0.05, keyShared: 2 } as { readonly rareShare: number; readonly keyShared: number },
  /** A draft longer than this is read up to here (bytes). */
  DRAFT_BYTES: 20_000,
};

// ── which calls are outward, and their words ────────────────────────────────

const OUTWARD_BASH = PRE_SEND_TUNABLES.OUTWARD_BASH.map((p) => new RegExp(p, "u"));

/**
 * THE WORDS A TOOL CALL WOULD SEND, or null when the call is not outward.
 * Pure and cheap: the hook asks it before it opens anything.
 */
export function outwardDraft(toolName: string, input: unknown): string | null {
  const t = PRE_SEND_TUNABLES;
  const fields = input !== null && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  if (toolName === "Bash") {
    const command = typeof fields["command"] === "string" ? fields["command"] : "";
    if (!OUTWARD_BASH.some((re) => re.test(command))) return null;
    return clip(bashWords(command), t.DRAFT_BYTES);
  }
  const tail = toolName.startsWith("mcp__") ? toolName.slice(toolName.lastIndexOf("__") + 2) : "";
  if (tail === "" || !t.OUTWARD_TOOLS.includes(tail)) return null;
  const words = t.TEXT_FIELDS.map((f) => fields[f]).filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  return words.length === 0 ? null : clip(words.join("\n\n"), t.DRAFT_BYTES);
}

/** A gh command's words: its heredoc bodies and quoted `--body`/`--title` values, else the command. */
function bashWords(command: string): string {
  const out: string[] = [];
  for (const m of command.matchAll(/<<-?\s*['"]?(\w+)['"]?[^\n]*\n([\s\S]*?)\n\s*\1\b/gu)) out.push(m[2] ?? "");
  for (const m of command.matchAll(/(?:--body|--title|-b|-t|-m|--message|--notes)[ =](?:"((?:[^"\\]|\\.)*)"|'([^']*)')/gu)) out.push(m[1] ?? m[2] ?? "");
  const words = out.filter((w) => w.trim().length > 0);
  return words.length > 0 ? words.join("\n\n") : command;
}

/** Is this a tool the hook should look at at all (the settings matcher's own test)? */
export function preSendMatcher(): string {
  const tails = PRE_SEND_TUNABLES.OUTWARD_TOOLS.map((n) => n.replace(/[^A-Za-z0-9_]/g, "")).join("|");
  return `^(?:Bash|mcp__.+__(?:${tails}))$`;
}

// ── the check ───────────────────────────────────────────────────────────────

/** What the check found, and the text the hook adds. */
export interface PreSendResult {
  readonly text: string;
  readonly bytes: number;
  /** Draft sentences named. */
  readonly claims: number;
  /** Sources quoted. */
  readonly sources: number;
}

interface Found {
  readonly id: string;
  /** "page line n" when it came through a page line. */
  readonly via: string | null;
  readonly cited: boolean;
  readonly note: string | null;
  readonly shared: number;
}

const SENTINEL = "\u0000pre-send";

/**
 * WHAT MEMORY HOLDS FOR A DRAFT'S CLAIMS: the text the hook adds, or null
 * when the draft states nothing factual or nothing was found. `page` is the
 * page as stored (null: no page, the candidates only); `hidden` are page
 * sentence keys DEL1 keeps out of the wake, never opened here; `closed`
 * says a memory's folder is closed to this session (the turn's own fence,
 * `dream/slices.ts#memoryClosedTo`), and it is never shown. Reads only.
 * Never throws (null on any fault).
 */
export function preSendCheck(
  store: Store,
  page: SelfPage | null,
  draft: string,
  opts: { dayOf: (ms: number) => string; hidden?: ReadonlySet<string>; closed?: (id: string) => boolean },
): PreSendResult | null {
  try {
    const t = PRE_SEND_TUNABLES;
    const claims = [...new Set(pageClaims(draft))].filter(isFactual);
    if (claims.length === 0) return null;
    const size = store.countMemories({ type: "memory", archived: false });
    const th: MatchThresholds = { ...SOURCED_TUNABLES.MARK_MATCH, size };
    const rare = new Rarity(store, size, t.MATCH);
    const denied = new Set(store.deniedIds());
    const hidden = opts.hidden ?? new Set<string>();
    const all: readonly SentenceSource[] = page === null ? [] : pageSources(store, page).filter((s) => !hidden.has(s.key));
    // Each page line as a "memory" whose distinctive words a draft sentence may hold: built once.
    const lineHits = all.map((s) => ({ s, hit: mentionMatcher(store, SENTINEL, { body: s.text }, null, th) }));
    const pageRow = page === null ? null : pageRowOf(store);
    const used = new Set<string>();
    const blocks: string[] = [];
    let named = 0;
    let quoted = 0;
    for (const claim of claims) {
      if (named >= t.CLAIMS_MAX) break;
      const found: Found[] = [];
      const add = (f: Found): void => {
        if (denied.has(f.id) || found.some((x) => x.id === f.id) || opts.closed?.(f.id) === true) return;
        found.push(f);
      };
      for (const { s, hit } of lineHits) {
        if (!hit(claim) && rare.shared(claim, s.text) < rare.need) continue;
        if (s.cites.length > 0) {
          const opened = sourcesOfLine(store, page as SelfPage, s.n, opts.dayOf, all);
          for (const src of opened?.sources ?? []) {
            const moved = src.sinceChanged;
            const note = moved === undefined ? null : `since changed ${moved.on}${moved.head === null ? "" : `; now ${moved.head.id}: ${oneLine(moved.head.title ?? moved.head.body)}`}`;
            add({ id: src.id, via: `page line ${String(s.n)}`, cited: true, note, shared: Number.MAX_SAFE_INTEGER });
          }
        } else {
          for (const c of candidates(store, s.text, claim, page?.body ?? null, th, rare, pageRow)) add({ ...c, via: `page line ${String(s.n)}, uncited` });
        }
      }
      for (const c of candidates(store, claim, claim, page?.body ?? null, th, rare, pageRow)) add(c);
      // A cited source first, then one found through a page line the draft echoes, then by the claim's tokens it holds.
      found.sort((a, b) => Number(b.cited) - Number(a.cited) || Number(b.via !== null) - Number(a.via !== null) || b.shared - a.shared);
      const shown = found.filter((f) => !used.has(f.id)).slice(0, t.SOURCES_PER_CLAIM);
      if (shown.length === 0 && found.length > 0) continue; // its sources are already shown above
      const lines = [`- Draft: "${clip(oneLine(claim), 160)}"`];
      if (shown.length === 0) lines.push("  no source found in memory for this.");
      for (const f of shown) {
        used.add(f.id);
        lines.push(`  · ${sourceLine(store, f, claim)}`);
      }
      blocks.push(lines.join("\n"));
      named += 1;
      quoted += shown.length;
    }
    if (blocks.length === 0 || quoted === 0) return null;
    return fitted(blocks, named, quoted);
  } catch {
    return null;
  }
}

/** The hook's text: the head, then as many claim blocks as fit `CONTEXT_BYTES`. */
function fitted(blocks: readonly string[], named: number, quoted: number): PreSendResult | null {
  const head =
    "Counterparts pre-send check (it never holds the send): what memory says for the factual claims in these outgoing words. Keep each claim within its source: what was measured, on what, how many, when, who said it; cut or scope what isn't there.";
  const cap = PRE_SEND_TUNABLES.CONTEXT_BYTES;
  const kept: string[] = [];
  for (const b of blocks) {
    const more = blocks.length - kept.length - 1;
    const tail = more > 0 ? `\n(${String(more)} more claim${more === 1 ? "" : "s"} unchecked: recall them before sending.)` : "";
    if (bytesOf([head, ...kept, b].join("\n") + tail) > cap) break;
    kept.push(b);
  }
  if (kept.length === 0) kept.push(clip(blocks[0] ?? "", cap - bytesOf(head) - 2));
  const left = blocks.length - kept.length;
  let text = [head, ...kept].join("\n");
  if (left > 0) text += `\n(${String(left)} more claim${left === 1 ? "" : "s"} unchecked: recall them before sending.)`;
  text = clip(text, cap);
  return { text, bytes: bytesOf(text), claims: Math.min(named, kept.length), sources: quoted };
}

/**
 * NUMBERS COUNT AS WORDS HERE. A claim's number is often its most specific
 * part, and DEL1's matcher reads letters only (a word under four letters is
 * not one, and "86.7" is two short tokens). So beside `mentionMatcher`, two
 * texts match when they share `keyShared` tokens few memories hold, where a
 * token is a content word or a number of two or more digits (a year is not
 * distinctive). Rarity is the text index's own count, as DEL1 reads it.
 */
class Rarity {
  private readonly df = new Map<string, number>();
  private readonly store: Store;
  private readonly limit: number;
  readonly need: number;
  constructor(store: Store, size: number, th: MatchThresholds) {
    this.store = store;
    this.limit = Math.max(3, Math.ceil(size * (th.rareShare ?? 0)));
    this.need = th.keyShared ?? 2;
  }

  /** The distinctive tokens of `text`, by key, with the surface form the index counts. */
  rareOf(text: string): Map<string, string> {
    const toks = tokensOf(text);
    const ask = [...toks.values()].filter((w) => !this.df.has(w));
    if (ask.length > 0) {
      const got = this.store.docFrequency(ask);
      for (const w of ask) this.df.set(w, got.get(w) ?? 0);
    }
    // Not counted against a token: one holder, the memory being matched (it is indexed too).
    return new Map([...toks].filter(([, w]) => (this.df.get(w) ?? 0) - 1 <= this.limit));
  }

  shared(a: string, b: string): number {
    const ra = this.rareOf(a);
    let n = 0;
    for (const k of tokensOf(b).keys()) if (ra.has(k)) n += 1;
    return n;
  }

  /** How strongly `b` holds `a`'s distinctive tokens, for ranking: a shared number counts twice. */
  weight(a: string, b: string): number {
    const ra = this.rareOf(a);
    let n = 0;
    for (const k of tokensOf(b).keys()) if (ra.has(k)) n += k.startsWith("#") ? 2 : 1;
    return n;
  }
}

/** A text's tokens that can be distinctive: content-word stems, and numbers of two or more digits other than years. */
function tokensOf(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of text.toLowerCase().replace(/[’‘]/gu, "'").split(/[^\p{L}\p{N}']+/u)) {
    const w = raw.replace(/'s$/u, "").replace(/'/gu, "");
    if (w.length < 2) continue;
    if (/^\p{N}+$/u.test(w)) {
      const n = Number(w);
      if (!(n >= 1900 && n <= 2100)) out.set(`#${w}`, w);
      continue;
    }
    const stem = [...contentWords(w)][0];
    if (stem !== undefined && !out.has(stem)) out.set(stem, w);
  }
  return out;
}

/**
 * CANDIDATE SOURCES FOR A SENTENCE: the text index's best hits for its
 * distinctive tokens, kept when the sentence holds the memory's distinctive
 * words (`mentionMatcher` at `th`) or shares enough rare tokens with it
 * (`Rarity`). Live memories only, never the page row itself.
 */
function candidates(store: Store, sentence: string, claim: string, pageBody: string | null, th: MatchThresholds, rare: Rarity, pageRow: string | null): Found[] {
  const out: Found[] = [];
  const cue = [...rare.rareOf(sentence).values()].join(" ");
  for (const h of store.search(cue.length > 0 ? cue : sentence, PRE_SEND_TUNABLES.SEARCH_K)) {
    if (h.id === pageRow) continue;
    const row = store.row(h.id);
    if (row === undefined || row.type !== "memory" || row.archived === 1 || row.superseded_by !== null) continue;
    let doc: { title: string | null; body: string };
    try {
      const p = store.readProse(h.id);
      doc = { title: p.title ?? null, body: p.body };
    } catch {
      continue;
    }
    const text = `${doc.title ?? ""}\n${doc.body}`;
    if (!mentionMatcher(store, h.id, doc, pageBody, th)(sentence) && rare.shared(sentence, text) < rare.need) continue;
    out.push({ id: h.id, via: null, cited: false, note: null, shared: rare.weight(claim, text) });
  }
  return out;
}

/** The page row, never a candidate source for itself. */
function pageRowOf(store: Store): string | null {
  try {
    return findPageRow(store);
  } catch {
    return null;
  }
}

/** One source as the hook shows it: id, date, how it was found, its title and its sentence nearest the claim. */
function sourceLine(store: Store, f: Found, claim: string): string {
  const row = store.row(f.id);
  const doc = store.readProse(f.id);
  const where = [f.via, row?.learned_on ?? null, f.note].filter((x): x is string => x !== null && x.length > 0).join("; ");
  const title = oneLine(doc.title ?? "");
  const near = nearest(doc.body, claim);
  const words = title.length > 0 && !near.startsWith(title) ? `${title}: ${near}` : near;
  return `${f.id} (${where}): "${clip(words, PRE_SEND_TUNABLES.EXCERPT_BYTES)}"`;
}

/** The body's sentence sharing the most words with the claim (the first on a tie). */
function nearest(body: string, claim: string): string {
  const want = contentWords(claim);
  let best = "";
  let score = -1;
  for (const s of oneLine(body).split(/(?<=[.!?])\s+/u)) {
    let n = 0;
    for (const w of contentWords(s)) if (want.has(w)) n += 1;
    if (n > score) {
      best = s;
      score = n;
    }
  }
  return best;
}

const enc = new TextEncoder();
const bytesOf = (s: string): number => enc.encode(s).length;
const oneLine = (s: string): string => s.replace(/\s+/gu, " ").trim();

/** At most `max` UTF-8 bytes, cut on a character, with "…" (3 bytes) when cut. */
function clip(s: string, max: number): string {
  if (bytesOf(s) <= max) return s;
  let out = "";
  let n = 0;
  for (const ch of s) {
    const b = bytesOf(ch);
    if (n + b > max - 3) break;
    out += ch;
    n += b;
  }
  return `${out}…`;
}
