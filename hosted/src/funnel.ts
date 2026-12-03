/**
 * `main.ts funnel` (FUN1, 2026-12-03): HOW FAR EACH SIGN-UP GOT, AS COUNTS, safe to paste anywhere.
 *
 * The sibling of `signups.ts`, built the same way: the driver opened read-only by the same code (no
 * `Accounts`, no `OidcStore`: their opens make directories, run schemas and write), failures in fixed
 * words, and output that names nobody. It reads two control files and nothing else: no person's store
 * is opened, made or looked at, because every stage below is on record in control.
 *
 * WHO IS LEFT OUT: our own and test accounts, as one count. A person is ours when any email identity of
 * theirs matches an address pattern in `OUR_ADDRESSES` (built in: the ones safe to keep in a public
 * repo) or in `HOSTED_FUNNEL_OURS` (comma-separated, for personal addresses that don't belong in the
 * code), or when the account is a reviewer's (`people.kind`, as `Accounts#counts` leaves them out).
 * The match runs in SQL and comes back as a yes or no, so no address reaches this process's memory.
 * `--include-ours` counts everyone.
 *
 * THE STAGES, the deepest one each person reached, tested deepest first (a later signal survives
 * where an earlier one may not: a disconnect deletes the grant, a tool call's day stays):
 *   - used, last 7 days: `people.last_seen_on` (a tool call's UTC day, `Accounts#noteSeen`) in the last
 *     7 UTC days, today included, as `counts().active7d`;
 *   - used, earlier: `last_seen_on` set, older. Written since about 2026-11-10 (back-filled from the
 *     last wake then), so a floor for older accounts;
 *   - connected, no tool call: a grant in `oauth.sqlite` for the person, or an `oauth.allowed` account
 *     event (kept 365 days; a grant goes at a disconnect). An Allow the library then failed leaves its
 *     `oauth.allowed` row too, so this can count one connect that never worked;
 *   - store opened, no AI: `stores.opened_at` (the store's files were made once: a first chat, a download
 *     from the account page, a restore; a look at the account page or the dashboard makes none);
 *   - signed up only: a `people` row and nothing after.
 * A link asked for and never clicked is not counted: `login_links` rows are erased a day after they
 * expire, so it can't be told by week, and the output says so.
 *
 * WHICH AI, for the connected and the used: from each person's grants and `oauth.allowed` events, the
 * client id, named in fixed words: claude.ai, Claude Code, ChatGPT (`KNOWN_CLIENTS`, exact CIMD URLs),
 * Gemini (`isGeminiRelay`, from the registered client's row, read here, never fetched), else "other".
 * Never the client's own name or host. A person with two is counted under both.
 *
 * DELETED ACCOUNTS are a line of their own: `markDeleted` erases their addresses and their last tool
 * call, so they can be neither staged nor checked against the exclusions.
 *
 * SMALL NUMBERS print as they are, the same reasoning as `signups.ts`: a beta of about 20 is all small
 * cells, and a count with a week's date names nobody.
 */
import { existsSync } from "node:fs";

import { isLocked } from "../../src/core/store/db.js";
import { utcDay } from "./accounts.js";
import { isGeminiRelay, KNOWN_CLIENTS } from "./oauth.js";
import { BUSY_WAIT_MS, openReadOnly, weekLabel, weekStart } from "./signups.js";
import type { ReadOnlyDb } from "./signups.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/**
 * OUR OWN AND TEST ADDRESSES, the one list (globs over the whole lowercased address; `*` is any run of
 * characters). Personal addresses stay out of this public repo: they go in `HOSTED_FUNNEL_OURS` on the
 * server, in the same form, and are added to these.
 */
// `etienne*@` is the walk account and its `+` aliases (and any other etienne… address on our own domain). One
// glob, never a whole address: no address sits in a string in hosted/src (the SU3 guard).
export const OUR_ADDRESSES: readonly string[] = ["etienne*@counterparts.ai", "*cptest*"];
export const OURS_ENV = "HOSTED_FUNNEL_OURS";

export type Stage = "signedUp" | "opened" | "connected" | "used" | "used7d";
export const STAGES: readonly Stage[] = ["signedUp", "opened", "connected", "used", "used7d"];
export type Ai = "claude.ai" | "Claude Code" | "ChatGPT" | "Gemini" | "other" | "unknown";
export const AIS: readonly Ai[] = ["claude.ai", "Claude Code", "ChatGPT", "Gemini", "other", "unknown"];

/** One counted person, as the renderer sees them: no id, no address, no name. */
export interface FunnelPerson {
  readonly week: number;
  readonly stage: Stage;
  /** Their last tool call was on a later UTC day than their sign-up. */
  readonly cameBack: boolean;
  /** For the connected and the used: which AIs (empty for the rest). */
  readonly ais: readonly Ai[];
}

export interface FunnelInput {
  readonly people: readonly FunnelPerson[];
  /** Left out as ours (address patterns or reviewer); null under `--include-ours`. */
  readonly excluded: number | null;
  /** How many patterns came from `HOSTED_FUNNEL_OURS`. */
  readonly extraPatterns: number;
  readonly deleted: number;
  /** oauth.sqlite wasn't there: connections were read from account events only. */
  readonly noOauthDb: boolean;
}

const pad = (s: string, n: number): string => s.padStart(n);

/** The whole output. Everything in it is a count, a week's date, or fixed words. */
export function renderFunnel(input: FunnelInput, now: number): string {
  const { people } = input;
  const lines = ["funnel: how far each sign-up got (counts only; weeks start Monday 00:00 UTC)"];
  if (input.excluded === null) lines.push("excluded: none (--include-ours: our own, test and reviewer accounts are counted)");
  else {
    const where = input.extraPatterns > 0 ? `built-in patterns and ${String(input.extraPatterns)} from ${OURS_ENV}` : `built-in patterns only; ${OURS_ENV} is not set`;
    lines.push(`excluded: ${String(input.excluded)} (our own, test and reviewer accounts; ${where})`);
  }
  lines.push(`counted: ${String(people.length)} (accounts that exist now, a pending delete included)`);
  lines.push(`deleted: ${String(input.deleted)} (accounts deleted since; their records are wiped, so they are neither staged nor checked against the exclusions)`);
  lines.push("not counted: a link asked for and never clicked (links are erased a day after they expire, so it can't be told by week)");
  if (input.noOauthDb) lines.push("note: there is no control/oauth.sqlite; connections were read from account events only");
  lines.push("");
  lines.push("deepest stage reached, per sign-up week:");
  const cols = ["signed up", "opened", "connected", "used", "used 7d", "total"];
  const head = `  ${"week".padEnd(10)}${cols.map((c) => pad(c, 11)).join("")}`;
  lines.push(head);
  const row = (label: string, group: readonly FunnelPerson[]): string =>
    `  ${label.padEnd(10)}${[...STAGES.map((s) => group.filter((p) => p.stage === s).length), group.length].map((n) => pad(String(n), 11)).join("")}`;
  if (people.length > 0) {
    const current = weekStart(now);
    const weeks = people.map((p) => p.week);
    for (let w = Math.min(...weeks); w <= Math.max(current, ...weeks); w += WEEK_MS) {
      lines.push(`${row(weekLabel(w), people.filter((p) => p.week === w))}${w === current ? " (so far)" : ""}`);
    }
  }
  lines.push(row("all", people));
  lines.push("");
  lines.push("the stages:");
  lines.push("  signed up: clicked the sign-up link and nothing after (looking at the account page or the dashboard makes no store)");
  lines.push("  opened:    the store exists but no AI connection is on record (a first chat makes it; so do a download from the account page and a restore)");
  lines.push("  connected: an AI was allowed (a connection now, or its account event; an Allow that then failed counts too); no tool call on record");
  lines.push("  used:      a tool call on record, the last one more than 7 days ago (recorded since about 2026-11-10, so a floor before that)");
  lines.push("  used 7d:   the last tool call in the last 7 UTC days, today included");
  const used = people.filter((p) => p.stage === "used" || p.stage === "used7d");
  lines.push(`of the ${String(used.length)} who used it, ${String(used.filter((p) => p.cameBack).length)} made their last tool call on a later UTC day than they signed up (a floor for coming back)`);
  lines.push("");
  const linked = people.filter((p) => p.ais.length > 0);
  lines.push(`which AI, for the ${String(linked.length)} connected or used (a person with more than one is counted under each; people with more than one: ${String(linked.filter((p) => p.ais.length > 1).length)}):`);
  for (const ai of AIS) lines.push(`  ${ai.padEnd(12)}${pad(String(linked.filter((p) => p.ais.includes(ai)).length), 4)}`);
  lines.push("  (unknown: used, but its connection is gone and its account event erased)");
  return lines.join("\n");
}

/** A glob over a whole address as a LIKE pattern, `\` escaping. */
export function likeOf(glob: string): string {
  return glob.trim().toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\*/g, "%");
}

/** The patterns: the built-in list and the env's, the env's empty entries dropped. */
export function patternsFrom(env: Record<string, string | undefined>): { all: string[]; extra: number } {
  const extra = (env[OURS_ENV] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return { all: [...OUR_ADDRESSES, ...extra], extra: extra.length };
}

/** A client id in fixed words. `client` is the registered client's stored metadata, for a non-https id. */
export function aiOf(clientId: string, client: { redirect_uris?: unknown; client_name?: unknown } | undefined): Ai {
  if (Object.hasOwn(KNOWN_CLIENTS, clientId)) {
    // A name added to KNOWN_CLIENTS later, and not to AIS, reads as "other" rather than dropping out.
    const name = KNOWN_CLIENTS[clientId]!;
    return (AIS as readonly string[]).includes(name) ? (name as Ai) : "other";
  }
  if (client !== undefined) {
    const uris = Array.isArray(client.redirect_uris) ? client.redirect_uris.filter((u): u is string => typeof u === "string") : [];
    if (isGeminiRelay(clientId, uris, typeof client.client_name === "string" ? client.client_name : undefined)) return "Gemini";
  }
  return "other";
}

const NAME = "funnel";
const refusals = (file: string): Record<"missing" | "busy" | "unsettled" | "unreadable", string> => ({
  missing: `${NAME}: there is no ${file} on this volume (under HOSTED_DATA_ROOT). Nothing was made.`,
  busy: `${NAME}: ${file} is busy just now. Nothing was changed. Try again in a minute; if it keeps failing, tell the coordinator.`,
  unsettled: `${NAME}: ${file} has only one of its -wal and -shm files, and reading it would make the other. Nothing was changed. Run it again once any start or restore has finished; if it still says this, tell the coordinator.`,
  unreadable: `${NAME}: ${file} couldn't be read (damaged, not permitted, or not the database it should be). Nothing was changed, and waiting won't fix this: tell the coordinator.`,
});

class Refused extends Error {}

/** Read one control file read-only, as `signupsCommand` does; a refusal in fixed words. null: missing and `optional`. */
function readFile<T>(path: string, file: string, optional: boolean, read: (db: ReadOnlyDb) => T): T | null {
  const words = refusals(file);
  if (!existsSync(path)) {
    if (optional) return null;
    throw new Refused(words.missing);
  }
  const wal = existsSync(`${path}-wal`);
  if (wal !== existsSync(`${path}-shm`)) throw new Refused(words.unsettled);
  try {
    const db = openReadOnly(path, !wal);
    try {
      db.exec(`PRAGMA busy_timeout = ${String(BUSY_WAIT_MS)}`);
      return read(db);
    } finally {
      db.close();
    }
  } catch (err) {
    // `isLocked` answers yes or no; the driver's words go no further.
    throw new Refused(isLocked(err) ? words.busy : words.unreadable);
  }
}

interface PersonRow {
  id: string;
  created_at: number;
  state: string;
  last_seen_on: string | null;
  ours: number;
  opened: number;
}

/** Read both control files and render, or a refusal in fixed words. Never makes, changes or migrates anything. */
export function funnelCommand(
  paths: { accounts: string; oauth: string },
  opts: { includeOurs?: boolean; env?: Record<string, string | undefined>; now?: number } = {},
): { text: string } | { refusal: string } {
  const now = opts.now ?? Date.now();
  const patterns = patternsFrom(opts.env ?? {});
  try {
    const control = readFile(paths.accounts, "control/accounts.sqlite", false, (db) => {
      const likes = patterns.all.map(likeOf);
      const match = likes.map(() => "i.value LIKE ? ESCAPE '\\'").join(" OR ");
      const people = db
        .prepare(
          `SELECT p.id, p.created_at, p.state, p.last_seen_on,
             (p.kind IS 'reviewer' OR EXISTS (SELECT 1 FROM identities i WHERE i.person_id = p.id AND i.kind = 'email' AND (${match}))) AS ours,
             EXISTS (SELECT 1 FROM stores s WHERE s.person_id = p.id AND s.opened_at IS NOT NULL) AS opened
           FROM people p`,
        )
        .all(...likes) as PersonRow[];
      const allowed = db.prepare("SELECT person_id, detail FROM audit WHERE action = 'oauth.allowed' AND person_id IS NOT NULL").all() as { person_id: string; detail: string | null }[];
      return { people, allowed };
    })!;
    const oauth = readFile(paths.oauth, "control/oauth.sqlite", true, (db) => {
      const grants = db.prepare("SELECT account_id, json_extract(payload, '$.clientId') AS client_id FROM oidc WHERE model = 'Grant' AND account_id IS NOT NULL").all() as { account_id: string; client_id: string | null }[];
      const clients = new Map<string, { redirect_uris?: unknown; client_name?: unknown }>();
      for (const r of db.prepare("SELECT key, payload FROM oidc WHERE model = 'Client'").all() as { key: string; payload: string }[]) {
        try {
          clients.set(r.key, JSON.parse(r.payload) as { redirect_uris?: unknown; client_name?: unknown });
        } catch {
          /* an unreadable client reads as "other" */
        }
      }
      return { grants, clients };
    });

    // Each person's client ids, from their grants and their Allow events. Kept in this function only.
    const clientIds = new Map<string, Set<string>>();
    const add = (person: string, client: string | null): void => {
      if (client === null || client.length === 0) return;
      const set = clientIds.get(person) ?? new Set<string>();
      set.add(client);
      clientIds.set(person, set);
    };
    for (const g of oauth?.grants ?? []) add(g.account_id, g.client_id);
    // The audit detail is the client id, cut at 120 characters (oauth.ts): every id we name is shorter.
    for (const a of control.allowed) add(a.person_id, a.detail);

    const since = utcDay(now - 6 * DAY_MS);
    let excluded = 0;
    let deleted = 0;
    const people: FunnelPerson[] = [];
    for (const p of control.people) {
      if (p.state === "deleted") {
        deleted += 1;
        continue;
      }
      if (p.ours === 1 && opts.includeOurs !== true) {
        excluded += 1;
        continue;
      }
      const ids = clientIds.get(p.id);
      const connected = ids !== undefined;
      const stage: Stage = p.last_seen_on !== null ? (p.last_seen_on >= since ? "used7d" : "used") : connected ? "connected" : p.opened === 1 ? "opened" : "signedUp";
      const ais: Ai[] = connected ? [...new Set([...ids].map((c) => aiOf(c, oauth?.clients.get(c))))] : stage === "used" || stage === "used7d" ? ["unknown"] : [];
      people.push({ week: weekStart(p.created_at), stage, cameBack: p.last_seen_on !== null && p.last_seen_on > utcDay(p.created_at), ais: AIS.filter((a) => ais.includes(a)) });
    }
    return { text: renderFunnel({ people, excluded: opts.includeOurs === true ? null : excluded, extraPatterns: patterns.extra, deleted, noOauthDb: oauth === null }, now) };
  } catch (err) {
    if (err instanceof Refused) return { refusal: err.message };
    return { refusal: refusals("control").unreadable };
  }
}
