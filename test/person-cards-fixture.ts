/**
 * Person cards for the showing tests (`person-cards-show.test.ts`,
 * `person-cards-start.test.ts`): a store seeded as the night leaves it, and the
 * real hooks run as child processes on it. Every name and word is made up.
 */
import { Database } from "bun:sqlite";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { setScope, writeScopes } from "../src/adapters/scopes.js";
import type { ScopeMode } from "../src/adapters/scopes.js";
import { Counterpart } from "../src/core/counterpart.js";
import { CARDS_READ_KEY, OWNER_CARD_ID, PERSON_CARD_PREFIX, readWordsAgain } from "../src/core/person-card.js";
import type { Relation } from "../src/core/person-card.js";
import { CARDS_SHOW_KEY } from "../src/core/person-cards-show.js";
import { CARDS_START_KEY, Holds, holdRecord, saveHold } from "../src/core/person-hold.js";
import type { CardsShow } from "../src/core/person-cards-show.js";
import { DATABASE_FILE } from "../src/core/store/index.js";

const CLAUDE_HOOK = new URL("../src/adapters/claude-code/bin/hook.ts", import.meta.url).pathname;
const CODEX_HOOK = new URL("../src/adapters/codex/bin/hook.ts", import.meta.url).pathname;

export const NOW = Date.now();
export const WRITER = "bbbb2222-0000-4000-8000-000000000002";

/** What a card says, as a test writes it. A fact is its words, or its words with where they came from. */
export interface CardSpec {
  readonly who?: "person" | "ai";
  readonly role?: Relation;
  readonly facts?: readonly (string | { readonly text: string; readonly source?: string; readonly saidBy?: "owner" | "self" | "inferred"; readonly scope?: string })[];
  readonly best?: readonly string[];
}

/** Different enough that nothing merges them. */
const NOTES = ["over soup at the long table", "while the kettle was on", "from the back of a van", "at the bus stop in sleet", "during the quiz interval", "beside the broken swing", "queueing for stamps", "on the ferry ramp", "under the station clock", "by the allotment tap", "after the fire drill", "halfway up the ladder", "in the seed aisle", "between two parades", "on a crackling phone line", "at the tyre place", "behind the marquee", "near the duck pond", "outside the locksmith", "in the lift"] as const;

export class CardWorld {
  readonly root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-cards-")));
  readonly store = join(this.root, "store");
  readonly conf = join(this.root, "conf");
  readonly here: string;
  readonly there: string;
  private live: Counterpart | null = null;
  private notes = 0;
  /** Leave "(you said, May 2026)" on what the hooks say; most tests are about the words before it. */
  whose = false;

  constructor(folders?: { readonly here: string; readonly there: string }) {
    this.here = folders?.here ?? join(this.root, "garden");
    this.there = folders?.there ?? join(this.root, "bakery");
    for (const d of [this.here, this.there, this.conf, join(this.root, "home")]) mkdirSync(d, { recursive: true });
    this.scopes({ [this.here]: "on", [this.there]: "on" });
  }

  /** The same store in a world of its own; the folders are this one's. */
  copy(): CardWorld {
    this.live?.close();
    this.live = null;
    const other = new CardWorld({ here: this.here, there: this.there });
    cpSync(this.store, other.store, { recursive: true });
    return other;
  }

  scopes(modes: Readonly<Record<string, ScopeMode>>): void {
    let reg = null;
    for (const [dir, mode] of Object.entries(modes)) reg = setScope(reg, dir, mode, { at: "2026-09-22" });
    if (reg !== null) writeScopes(join(this.conf, "scopes.json"), reg);
  }

  /** The store, open; the hooks may run beside it. */
  get c(): Counterpart {
    this.live ??= Counterpart.open({ dir: this.store, timeZone: "UTC" });
    return this.live;
  }

  done(): void {
    try {
      this.live?.close();
    } catch {
      /* already closed */
    }
    rmSync(this.root, { recursive: true, force: true });
  }

  show(mode: CardsShow): void {
    this.c.store.setMeta(CARDS_SHOW_KEY, mode);
    if (mode === "named-and-start") this.read();
  }

  /** As after a night that read everything told so far and answered for everyone (decision 24, `person-cards-hold.test.ts`). */
  read(): void {
    const { store } = this.c;
    store.setMeta(CARDS_START_KEY, JSON.stringify({ since: NOW, looked: Date.now() }));
    // And what was told in confidence so far.
    store.setMeta(CARDS_READ_KEY, JSON.stringify({ rules: 0, at: Date.now(), said: [] }));
    readWordsAgain(store);
    for (const id of new Holds(store).carded()) {
      const was = holdRecord(store, id);
      saveHold(store, id, { ...was, read: Object.fromEntries(store.memoriesNamingAs(id).map((m) => [m.id, m.hash])) });
    }
  }

  memory(body: string, more: { title?: string; scope?: string; saidBy?: "owner" | "self" | "inferred"; meta?: Record<string, unknown>; status?: "planned" | "asked"; eventDate?: string } = {}): string {
    return this.c.store.put({
      type: "memory",
      kind: "fact",
      body,
      ...(more.title === undefined ? {} : { title: more.title }),
      ...(more.meta === undefined ? {} : { meta: more.meta }),
      ...(more.status === undefined ? {} : { status: more.status }),
      ...(more.eventDate === undefined ? {} : { eventDate: more.eventDate }),
      ...(more.saidBy === undefined ? {} : { saidBy: more.saidBy }),
      about: "owner",
      salience: { relevance: 0.6, emotional: 0.3, predictive: 0.4 },
      origin: { session: WRITER, scope: more.scope ?? this.here },
    });
  }

  /** A person's card row, as a mention makes it. */
  person(name: string, aliases: readonly string[] = []): string {
    return this.c.schemas.mention({ name, kind: "person", source: [name, ...aliases].join(" and "), chunkRef: name, aliases, day: this.c.store.livedDay() }).id as string;
  }

  /** The night's work for one person: the facts as memories with their sources, and the record. */
  card(person: string, spec: CardSpec): { facts: string[]; sources: string[]; best: string[] } {
    const sources: string[] = [];
    const facts = (spec.facts ?? []).map((f) => {
      const text = typeof f === "string" ? f : f.text;
      const from: { source?: string; saidBy?: "owner" | "self" | "inferred"; scope?: string } = typeof f === "string" ? {} : f;
      const src = this.memory(from.source ?? `Heard ${String((this.notes += 1))}: ${NOTES[this.notes % NOTES.length] as string}`, from.scope === undefined ? {} : { scope: from.scope });
      sources.push(src);
      const at = { [src]: this.c.store.row(src)?.revision };
      return this.c.store.put({
        type: "memory",
        kind: "fact",
        body: text,
        source: "dreamed",
        ...(from.saidBy === undefined ? {} : { saidBy: from.saidBy }),
        meta: { sources: [src], card: { person, run: "t", at } },
        about: "owner",
        salience: { relevance: 0.6, emotional: 0.3, predictive: 0.4 },
        origin: { session: WRITER, scope: from.scope ?? this.here },
      });
    });
    const best = (spec.best ?? []).map((t) => this.memory(`${t}, told at more length than its title.`, { title: t }));
    const roleFrom = spec.role === undefined ? null : this.memory(`Introduced ${String((this.notes += 1))}: ${NOTES[this.notes % NOTES.length] as string}`);
    this.c.store.setMeta(
      `${PERSON_CARD_PREFIX}${person}`,
      JSON.stringify({
        who: person === OWNER_CARD_ID ? null : (spec.who ?? "person"),
        role: roleFrom === null ? null : { is: spec.role, at: { [roleFrom]: this.c.store.row(roleFrom)?.revision } },
        facts,
        best: best.map((id) => ({ id, since: 0 })),
        read: [],
        checkedAt: Date.now() + 1,
      }),
    );
    return { facts, sources, best };
  }

  private env(extra: Readonly<Record<string, string>>): Record<string, string> {
    return {
      PATH: "/usr/bin:/bin",
      HOME: join(this.root, "home"),
      CODEX_HOME: join(this.root, "codex"),
      COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1",
      COUNTERPARTS_DATA_DIR: this.store,
      COUNTERPARTS_CONFIG: join(this.conf, "claude-code.json"),
      ...extra,
    };
  }

  /** One hook event through the real entry, as its own process; what the model is handed. */
  hook(event: "SessionStart" | "UserPromptSubmit", session: string, more: Record<string, unknown> = {}, opts: { env?: Record<string, string>; budget?: number; codex?: boolean } = {}): string {
    writeFileSync(join(this.conf, "claude-code.json"), JSON.stringify({ dataDir: this.store, timeZone: "UTC", embedder: { enabled: false }, ...(opts.budget === undefined ? {} : { injectionBudgetBytes: opts.budget }) }));
    const r = spawnSync(process.execPath, ["run", opts.codex === true ? CODEX_HOOK : CLAUDE_HOOK], {
      encoding: "utf8",
      input: JSON.stringify({ session_id: session, hook_event_name: event, cwd: this.here, ...(opts.codex === true ? { transcript_path: null, model: "gpt-5.5", permission_mode: "default", turn_id: "t1" } : {}), ...more }),
      env: this.env({ ...(opts.codex === true ? {} : { CLAUDE_CODE_SESSION_ATTENDED: "1", CLAUDE_CODE_ENTRYPOINT: "cli" }), ...(opts.env ?? {}) }),
      timeout: 60_000,
    });
    if (r.status !== 0) throw new Error(`hook exit ${String(r.status)}: ${r.stderr}`);
    const bare = (t: string): string => (this.whose ? t : withoutWhose(t));
    if (!r.stdout.startsWith("{")) return bare(r.stdout);
    return bare(String((JSON.parse(r.stdout) as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext ?? ""));
  }

  start(session: string, opts: { env?: Record<string, string>; budget?: number; codex?: boolean; source?: string } = {}): string {
    return this.hook("SessionStart", session, { source: opts.source ?? "startup" }, opts);
  }

  say(session: string, prompt: string, opts: { env?: Record<string, string>; budget?: number; codex?: boolean } = {}): string {
    return this.hook("UserPromptSubmit", session, { prompt }, opts);
  }

  rows<T>(sql: string): T[] {
    const db = new Database(join(this.store, DATABASE_FILE), { readonly: true });
    try {
      return db.query(sql).all() as T[];
    } finally {
      db.close();
    }
  }

  /** A write no door makes: an old day, for a test of time. */
  sql(statement: string): void {
    const db = new Database(join(this.store, DATABASE_FILE));
    try {
      db.exec(statement);
    } finally {
      db.close();
    }
  }

  /** The measuring rows, oldest first. */
  shown(): Record<string, unknown>[] {
    return this.rows<{ payload: string }>("select payload from events where name = 'person.cards.shown' order by seq").map((r) => JSON.parse(r.payload) as Record<string, unknown>);
  }
}

/** A fact without who said it and when. */
export function withoutWhose(text: string): string {
  return text.replace(/ \((?:(?:you said|I said), )?(?:Jan|Feb|March|April|May|June|July|Aug|Sept|Oct|Nov|Dec) \d{4}\)/gu, "").replace(/ \((?:you|I) said\)/gu, "").replace(/\(inferred, \w+ \d{4}\)/gu, "(inferred)");
}

/** The clock line changes by the minute; everything else must not. */
export function still(text: string): string {
  return text.replace(/^Now: .*$/mu, "Now:");
}

/** `ASKED NOT TO MENTION`, answered "no" for whoever a scripted answer doesn't say otherwise of: what a night does that finds no such ask. */
export function mentioned(read: string, answer: Record<string, unknown>): Record<string, unknown> {
  const people = answer["people"];
  if (!Array.isArray(people)) return answer;
  const ids = (person: unknown): string[] => {
    const at = read.indexOf(`(id: ${String(person)})`);
    if (at < 0) return [];
    const part = read.slice(at).split("\n## ")[0] as string;
    return /^ASKED NOT TO MENTION .*`mention`: (.*)$/mu.exec(part)?.[1]?.split(", ") ?? [];
  };
  return {
    ...answer,
    people: people.map((p: Record<string, unknown>) => {
      if (p === null || typeof p !== "object" || p["mention"] === null) return p;
      const said = (p["mention"] ?? []) as { id: string }[];
      const rest = ids(p["id"]).filter((x) => !said.some((m) => m.id === x));
      return rest.length === 0 ? p : { ...p, mention: [...said, ...rest.map((id) => ({ id, unwanted: "no" }))] };
    }),
  };
}
