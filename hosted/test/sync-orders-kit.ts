/**
 * EVERY ORDER OF A FEW STEPS, for what an erase has to leave nowhere (`sync-orders.test.ts`). Two computers, a third that
 * joins, and the online memory with the account's log in its own file. One memory, M, holds an invented word; something
 * else, Q, quotes it. A step is done through the memory server's own tools; a turn is the real round (`syncRound`), the
 * erase sweep and the background worker; the online memory answers as its door does (`DoorLog`, as `sync-door.ts#answer`
 * and the turn's end in `app.ts`). Not here, for speed: HTTP and the sign-in. `sync-end-to-end-kit.ts` has those, its
 * clock is this one's, and what is found here is tried again there (`sync-orders-doors.ts`).
 *
 * NO DOOR: the carrier `own` and the rewording of it in place, which are written as core writes them
 * (`Store#put`, `Store#revise`): said at each.
 *
 * Invented words only. Hermetic: each order is one temp folder, removed.
 */
import { cpSync, constants, existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { run as cli } from "../../src/adapters/cli/index.js";
import { runOnce } from "../../src/adapters/claude-code/bin/runner.js";
import { sweepHeldRemovals, sweepSteps } from "../../src/adapters/cli/removal.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import type { McpServer } from "../../src/adapters/mcp/index.js";
import { syncRound, turnOn } from "../../src/adapters/sync/round.js";
import type { Store } from "../../src/core/store/index.js";
import { settleDeletes } from "../../src/core/sync/deletes.js";
import { ONLY_HERE } from "../../src/core/sync/made-from.js";
import { asWritten } from "../../src/core/sync/as-written.js";
import type { AccountLog } from "../../src/core/sync/log.js";
import { drain, sendAgain, settle } from "../src/sync-copy.js";
import { StoreLog } from "../src/sync-log.js";
import { tempRoot } from "./helpers.js";
import { DAY, HOUR, MINUTE, START, ZONE, time } from "./sync-end-to-end-kit.js";

type Said = Record<string, unknown>;

/** In M and in what quotes it, and in nothing else: not in a folder's name, a session's or an id. */
export const WORD = "zorblat";
/** In M's title alone, where the carrier is `update`. */
const TITLE_WORD = "quimbel";
export const M_SAYS = "The zorblat kettle stands behind seven copper pans on the third shelf of the boathouse.";
/** M whole: long enough to fill pages of its own in the database file, which a row that is emptied leaves behind there. */
const M_WHOLE = `${M_SAYS} ${Array.from({ length: 110 }, (_, i) => `Hook ${String(i)} holds ladle number ${String(i * 7 + 3)}.`).join(" ")} The last ladle is the zorblat one.`;
/** The second memory, N, that the same row may quote (`sync-orders-steps.ts`: n, x, v, e). Its word is in it and in what quotes it. */
const N_WORD = "plimsook";
const N_SAYS = "Old Farrow wound the plimsook clock eleven turns before walking down to chapel.";
const N_WHOLE = `${N_SAYS} ${Array.from({ length: 60 }, (_, i) => `Weight ${String(i)} drops after ${String(i * 3 + 2)} minutes.`).join(" ")} Nobody else winds the plimsook one.`;
/** Which of the two: each is looked at by what became of it. */
export type Who = "M" | "N";
/**
 * The words of a feeling about another memory, which an erase doesn't look through, with or without sync (`owner-op-seam.ts`:
 * only copies of its own feelings go). With `felt` every order is red for that one cause, so it is run to show it and no more.
 */
const NOT_CHASED = /^feelings\.carried_by|\((?:mark\.feelings|save)(?: \w+)?\)$/;
/** Shares a phrase of five words with M, and is to be as it was whatever happens. */
const CONTROL = "Tomas wants the third shelf of the larder painted before the frost.";
const CONTROL_WHY = "he said so beside the third shelf of the larder";
const PAIR = ["The rowing club meets on Tuesday evenings in spring.", "The rowing club meets on Friday mornings in spring."] as const;
const MARKED = "Ines carries the spare oars down to the slipway herself.";

// ── what quotes it ──────────────────────────────────────────────────────────

/**
 * `night`   a reflection that tells M word for word, by the tool, citing nothing: its entry, its share, and its own memory
 * `cited`   the same, and it names M where it was shown it
 * `own`     a reflection's own memory and no reflection beside it (NO DOOR), citing nothing
 * `settle`  why a pair of two other memories was settled
 * `page`    why my page was rewritten
 * `mark`    why another memory was marked as about the owner
 * `update`  a newer wording of M without the word, that took over M's title, which has it
 * `feeling` a newer wording of M without the word, with M's feeling copied, whose words have it
 * `rich`    as `own`, with a feeling about it whose words say M and a tag that is it
 * `late`    what was felt about M itself, later, by somebody who may not have heard (by the tool)
 * `felt`    what was felt about another memory (by the tool)
 * `tag`     a newer wording of M without the word, where one of M's tags is the word
 * `away`    why a reflection's own memory, in clean words, was put away (NO DOOR): the words stand, the reason goes
 * `all`     settle, mark, page, night and late at once, for the longer orders: what one of them makes an erase do may hide
 *           another's fault, so the shorter ones are run of each alone
 *
 * The marked memory and one of the pair were saved on both computers before they met, so that they have two ids.
 */
export const CARRIERS = ["own", "rich", "night", "cited", "settle", "page", "mark", "update", "feeling", "late", "felt", "tag", "away", "all"] as const;
export type Carrier = (typeof CARRIERS)[number];
/** Made of store calls: no tool, command or night that is known makes or rewords these so. Every other order is made of doors alone. */
export const NO_DOOR: ReadonlySet<Carrier> = new Set(["own", "rich", "away"]);

// ── places ──────────────────────────────────────────────────────────────────

export type Name = "A" | "B" | "C" | "D" | "O";

interface Place {
  readonly name: Name;
  readonly dir: string;
  readonly server: McpServer;
  readonly store: Store;
  log: DoorLog | null;
}

/** The account's log as a computer meets it: the door's own order of things around each call, and the online memory's turn after it. */
class DoorLog implements AccountLog {
  private readonly online: Store;
  private readonly computer: string;
  private readonly after: () => Promise<void>;
  constructor(online: Store, computer: string, after: () => Promise<void>) {
    this.online = online;
    this.computer = computer;
    this.after = after;
  }
  private async turn<T>(reads: number | undefined, fn: (l: StoreLog) => Promise<T>): Promise<T> {
    const l = new StoreLog(this.online);
    if (!l.seen(this.computer, reads, `con_${this.computer}`)) throw new Error("not-registered");
    if (reads !== undefined && l.owesRows(reads)) await sendAgain(this.online);
    await drain(this.online);
    const out = JSON.parse(JSON.stringify(await fn(l))) as T;
    await this.after();
    return out;
  }
  identity = (): ReturnType<AccountLog["identity"]> => this.turn(undefined, (l) => l.identity());
  append: AccountLog["append"] = (log, batch) => this.turn(undefined, (l) => l.append(log, JSON.parse(JSON.stringify(batch)) as typeof batch));
  read: AccountLog["read"] = (log, after, limit, how) => this.turn(how?.looking === true ? undefined : after, (l) => l.read(log, after, limit ?? 200));
  blank: AccountLog["blank"] = (log, ids, entries) => this.turn(undefined, (l) => l.blank(log, ids, entries));
  reset: AccountLog["reset"] = (why) => this.turn(undefined, (l) => l.reset(why));
  claimNight: AccountLog["claimNight"] = (log, ask) => this.turn(undefined, (l) => l.claimNight(log, ask));
  endNight: AccountLog["endNight"] = (log, end) => this.turn(undefined, (l) => l.endNight(log, end));
}

const open = (root: string, name: Name): Place => {
  const dir = join(root, name);
  const server = openServer({ dir, session: `sess_${name}`, scope: name === "O" ? "claude-ai:home" : `/work/${name}`, timeZone: ZONE });
  return { name, dir, server, store: server.counterpart.store, log: null };
};
const sc = (r: { structuredContent?: Said }): Said => r.structuredContent ?? {};

/** A start that every order copies: made once for each test file. */
export interface Template {
  readonly root: string;
  readonly ids: { readonly control: string; readonly pair: readonly [string, string]; readonly marked: string };
  readonly at: number;
  remove(): void;
}

export interface Finding {
  readonly what: string;
  /** Where a word is: place, file or table and column. */
  readonly where: string;
}

// ── one order's world ───────────────────────────────────────────────────────

export class Orders {
  readonly root: string;
  private readonly gone: () => void;
  readonly places = new Map<Name, Place>();
  readonly carrier: Carrier;
  private readonly t: Template | null;
  /** M's ids, by where each was saved. */
  readonly m = new Map<Name, string>();
  /** N's, if there is one. */
  readonly n = new Map<Name, string>();
  private readonly of = (who: Who): Map<Name, string> => (who === "M" ? this.m : this.n);
  /** Q says both, also where N is saved only after it (heard in the talk, told, and then kept). */
  two = false;
  private readonly both = (): Who[] => (this.n.size === 0 ? ["M"] : ["M", "N"]);
  /** Every id that quotes, or took something of M over. */
  q: string | null = null;
  qs: string[] = [];
  readonly found: Finding[] = [];
  /** What a store had said `complete` of already, by place. */
  private readonly said = new Map<Name, Set<string>>();
  /** Deletes that were asked, and those taken back with an answer that says so. */
  readonly deleted = new Map<string, "asked" | "undone">();
  private readonly deletedN = new Map<string, "asked" | "undone">();
  private readonly askedOf = (who: Who): Map<string, "asked" | "undone"> => (who === "M" ? this.deleted : this.deletedN);
  /** When it was last deleted, anywhere. */
  private readonly askedAt = new Map<Who, number>();
  /** Where one of them was erased, `<place> <who>`: it may come back there, undone elsewhere. */
  private readonly erasedAt = new Set<string>();
  private controlWas = "";

  private constructor(root: string, gone: () => void, carrier: Carrier, t: Template | null) {
    this.root = root;
    this.gone = gone;
    this.carrier = carrier;
    this.t = t;
  }

  static async template(): Promise<Template> {
    const { root, remove } = tempRoot("orders-start");
    time.set(START);
    const w = new Orders(root, () => undefined, "own", null);
    for (const n of ["A", "B", "C", "D", "O"] as const) w.places.set(n, open(root, n));
    const a = w.at("A");
    const marked = await w.save(a, MARKED);
    const first = await w.save(a, PAIR[0]);
    await w.save(w.at("B"), MARKED);
    await w.save(w.at("B"), PAIR[0]);
    for (const n of ["A", "B"] as const) await w.join(n);
    const control = await w.save(a, CONTROL);
    const pair = [first, await w.save(a, PAIR[1])] as const;
    await a.server.call("recall", { ids: [control] });
    await a.server.call("remember", { remark: { id: control, about: "owner", why: CONTROL_WHY } });
    await w.page(a, "## Core\n\nI keep the boat notes.", "first told");
    await w.level();
    const ids = { control, pair, marked };
    w.close(false);
    const at = time.now();
    time.real();
    return { root, ids, at, remove };
  }

  static open(t: Template, carrier: Carrier): Orders {
    const { root, remove } = tempRoot("orders");
    for (const n of ["A", "B", "C", "D", "O"]) copyDir(join(t.root, n), join(root, n));
    time.set(t.at + MINUTE);
    const w = new Orders(root, remove, carrier, t);
    for (const n of ["O", "A", "B"] as const) w.places.set(n, open(root, n));
    for (const n of ["A", "B"] as const) w.tie(w.at(n));
    w.controlWas = w.control(w.at("A"));
    return w;
  }

  close(remove = true): void {
    for (const p of this.places.values()) p.server.counterpart.close();
    this.places.clear();
    if (remove) {
      time.real();
      this.gone();
    }
  }

  /** Of the start, under the id each has there. */
  private ids(p: Place): Template["ids"] {
    const here = (id: string): string => p.store.syncRead((t) => t.here(id)) ?? id;
    const { control, pair, marked } = this.t!.ids;
    return { control: here(control), pair: [here(pair[0]), here(pair[1])], marked: here(marked) };
  }
  at(n: Name): Place {
    const p = this.places.get(n);
    if (p === undefined) throw new Error(`${n} isn't here yet`);
    return p;
  }

  // ── sync ──────────────────────────────────────────────────────────────────

  /** The online memory's turn's end, and its own timer where a delete is due (`app.ts#finishDueHolds`). */
  private readonly onlineTurn = async (): Promise<void> => {
    await settle(this.at("O").store);
    this.titleTold();
  };
  private async onlineTimer(): Promise<void> {
    const o = this.at("O");
    const steps = sweepSteps(o.store, { now: time.now(), wait: false });
    while (steps.next().done !== true);
    await settle(o.store);
  }
  private tie(p: Place): void {
    p.log = new DoorLog(this.at("O").store, p.store.syncRead((t) => t.computer())!, this.onlineTurn);
  }
  async join(n: Name): Promise<void> {
    if (!this.places.has(n)) this.places.set(n, open(this.root, n));
    const p = this.at(n);
    // As `counterparts sync --on` does (`commands-sync.ts`): known to the account first, then the switch.
    const id = p.store.syncRead((t) => t.computer()) ?? `cmp_${n.toLowerCase().repeat(18)}`;
    const joined = new StoreLog(this.at("O").store).register({ computer: id, name: n, level: 1, connection: `con_${id}` });
    if (joined === null) throw new Error("account-id");
    await this.onlineTurn();
    turnOn(p.store, joined.log, { first: (t) => t.set("computer", id) });
    this.tie(p);
    await this.turn(n);
  }
  /** As `counterparts sync --off` does. */
  off(n: Name): void {
    const p = this.at(n);
    p.store.syncStep((t) => t.turnOff());
    settleDeletes(p.store);
  }
  on = (n: Name): boolean => this.at(n).store.syncRead((t) => t.on()) === true;

  /** A turn of a computer's background worker: with sync on a round with the account and the erases that are due; then what it does by itself. */
  async turn(n: Name, whole = true): Promise<void> {
    const p = this.at(n);
    time.pass(5_000);
    const apart = this.erasedApart(p);
    if (this.on(n)) {
      const r = await syncRound(p.store, () => p.log!, { between: () => void sweepHeldRemovals(p.store) });
      if (r.stopped !== null) this.found.push({ what: "a round stopped", where: `${n}: ${r.stopped} ${p.store.syncRead((t) => t.get("round.trouble")) ?? ""}` });
    }
        if (whole) await this.worker(p);
    // A KNOWN LIMIT (`sync/CONTRACT.md` 13, known difference 6): the same sentence saved on two computers, one deleted and
    // erased before that computer had heard of the other's: with sync off, or with sync on and the other's not sent yet. The
    // other's is a memory of its own, and stands. A round reads to the end and then erases, so one that it could have heard
    // of is known here by now, and both have to go.
    for (const { id, others } of apart) if (p.store.isErased(id) && others.every((x) => this.unknown(p, x))) for (const x of others) this.later.add(x);
    this.complete();
  }
  private readonly unknown = (p: Place, id: string): boolean => p.store.row(id) === undefined && p.store.syncRead((t) => t.here(id)) === id;
  /** Deleted here and not erased yet, where nothing here knows of the others with the same words. */
  private erasedApart(p: Place): { readonly id: string; readonly others: readonly string[] }[] {
    const ids = [...this.m.values()];
    return ids
      .filter((id) => this.deleted.get(`${p.name} ${id}`) === "asked" && p.store.holdState(id) !== null && !p.store.isErased(id))
      .map((id) => ({ id, others: ids.filter((x) => x !== id) }))
      .filter(({ others }) => others.length > 0 && others.every((x) => this.unknown(p, x) && ![...this.deleted.keys()].some((k) => k.endsWith(` ${x}`))));
  }
  private async worker(p: Place): Promise<void> {
    const out = await runOnce({ config: { dataDir: p.dir, timeZone: ZONE, injectionBudgetBytes: 9_000, snapshots: { enabled: false } } as never, embedder: null, build: null, session: `sess_${p.name}_w` });
    if (!out.ran) throw new Error(`${p.name}'s worker: ${String(out.code)}`);
  }
  /** Time goes by, and the server is up all the while. */
  async pass(ms: number, whole = true): Promise<void> {
    this.titleTold();
    time.pass(ms);
    await this.onlineTimer();
    if (whole) await this.worker(this.at("O"));
    await this.onlineTurn();
    this.complete();
  }
  /** Everybody twice; the worker's own half (the slow part: it writes the wake) the second time, if at all. */
  async level(whole = true): Promise<void> {
    for (let i = 0; i < 2; i += 1) for (const n of ["A", "B", "C", "D"] as const) if (this.places.get(n)?.log != null) await this.turn(n, whole && i === 1);
  }

  // ── what their AI does ────────────────────────────────────────────────────

  private async save(p: Place, text: string, more: Said = {}): Promise<string> {
    time.pass(1_000);
    const r = sc(await p.server.call("remember", { text, ...more }));
    if (r["stored"] !== true) throw new Error(`not stored: ${JSON.stringify(r).slice(0, 500)}`);
    return String(r["id"]);
  }
  private async page(p: Place, body: string, reason: string): Promise<void> {
    const r = sc(await p.server.call("self_page", { body, reason }));
    if (r["stored"] !== true) throw new Error(`page: ${JSON.stringify(r).slice(0, 500)}`);
  }
  /** M said again where the delete wasn't heard of, after it was made: the person's own, later words, and they stay. */
  private later = new Set<string>();
  async saveM(n: Name): Promise<void> {
    // An open item, so that it stands in the wake the worker saves.
    const more: Said = { settles: "when it is mended", title: this.carrier === "update" ? "The quimbel kettle and its pans" : "Where a kettle stands" };
    if (this.carrier === "feeling") more["feelings"] = [{ whose: "self", core: "happy", emotion: "proud", strength: 0.7, carriedBy: `how the zorblat lid caught the light that evening${this.two ? `. ${N_SAYS}` : ""}` }];
    if (this.carrier === "tag") more["tags"] = [WORD, "boats"];
    const id = await this.save(this.at(n), M_WHOLE, more);
    this.m.set(n, id);
    if (this.deleted.size > 0) this.later.add(id);
  }
  async saveN(n: Name): Promise<void> {
    this.n.set(n, await this.save(this.at(n), N_WHOLE, { title: "Who winds a clock" }));
  }
  /** What M (or N) says there, and the id it is under; null when nobody there can read it. */
  seen(n: Name, who: Who = "M"): string | null {
    const s = this.at(n).store;
    for (const id of this.of(who).values()) {
      const here = s.syncRead((t) => t.here(id)) ?? id;
      const row = s.row(here);
      if (row !== undefined && row.body.includes(wordOf(who)) && s.holdState(here) === null && !s.isErased(here)) return here;
    }
    return null;
  }
  held(n: Name, who: Who = "M"): string | null {
    const s = this.at(n).store;
    for (const id of this.of(who).values()) {
      const here = s.syncRead((t) => t.here(id)) ?? id;
      if (s.row(here)?.body.includes(wordOf(who)) === true && s.holdState(here) !== null && !s.isErased(here)) return here;
    }
    return null;
  }
  /** Online too by `remember`: its `delete_memory` is a name the hosted door gives to this. */
  async remove(n: Name, who: Who = "M"): Promise<void> {
    const id = this.seen(n, who)!;
    if (this.qs.some((x) => this.at(n).store.row(x) !== undefined)) this.titleStays = true;
    time.pass(1_000);
    await this.at(n).server.call("recall", { ids: [id] });
    const r = sc(await this.at(n).server.call("remember", { remove: { id } }));
    const got = r["remove"] as Said;
    this.askedAt.set(who, time.now());
    if (got["ok"] !== true) throw new Error(`remove: ${JSON.stringify(r).slice(0, 400)}`);
    this.askedOf(who).set(`${n} ${id}`, "asked");
  }
  /** At once, by the command, whether or not it was on a delete already. */
  async erase(n: Name, who: Who): Promise<void> {
    const id = this.seen(n, who) ?? this.held(n, who)!;
    time.pass(1_000);
    const told: string[] = [];
    const code = await cli(["remove", id, "--confirm", "--dir", this.at(n).dir], { io: { out: (l) => void told.push(l), err: (l) => void told.push(l), prompt: async () => id } });
    if (code !== 0) throw new Error(`erase: ${told.join(" ").slice(0, 400)}`);
    this.askedOf(who).set(`${n} ${id}`, "asked");
  }
  /** False: the 24 hours were over, and it was said so. */
  async undo(n: Name, who: Who = "M"): Promise<boolean> {
    const id = this.held(n, who)!;
    time.pass(1_000);
    await this.at(n).server.call("recall", { handle: "deleted" });
    const r = sc(await this.at(n).server.call("remember", { remove: { id, undo: true } }));
    const got = r["remove"] as Said | undefined;
    if (got?.["ok"] !== true && got?.["reason"] === "not-shown" && time.now() - (this.askedAt.get(who) ?? 0) > 24 * HOUR) return false;
    // Sent already: it is asked for, and counts once it reaches the account.
    if (got?.["ok"] !== true && got?.["reason"] !== "waits-for-account") throw new Error(`undo: ${JSON.stringify(r).slice(0, 400)}`);
    this.askedOf(who).set(`${n} ${id}`, "undone");
    return true;
  }

  /** Something felt about M, where it can be read. */
  async feel(n: Name): Promise<void> {
    await this.felt(this.at(n), this.seen(n)!, `the zorblat lid rattled on ${n} that day`);
  }
  private async felt(p: Place, id: string, words: string): Promise<void> {
    time.pass(1_000);
    await p.server.call("recall", { ids: [id] });
    const r = sc(await p.server.call("remember", { feelingsNow: [{ id, emotion: "glad", core: "happy", strength: 0.6, whose: "mine", carried_by: words }] }));
    if (!p.store.feelingsFor(id).some((f) => (f.carried_by ?? "").includes(WORD))) throw new Error(`felt: ${JSON.stringify(r).slice(0, 400)}`);
  }
  private async reflect(p: Place, entry: string, cites: readonly string[]): Promise<boolean> {
    const session = `sess_${p.name}`;
    const b = sc(await p.server.call("reflect", { phase: "begin", session }));
    if (typeof b["reflection"] !== "string") return false;
    const r = sc(await p.server.call("reflect", { phase: "finish", session, reflection: b["reflection"], entry, cites, share: { text: `This morning I thought of it. ${entry}`, cites } }));
    if (r["error"] !== undefined || r["ok"] === false) throw new Error(`reflect: ${JSON.stringify(r).slice(0, 500)}`);
    return true;
  }
  /** False: this can't be done there now (one reflection a day, say), so there is no such order. */
  async quote(n: Name): Promise<boolean> {
    if (this.carrier !== "all") return await this.quoteAs(n, this.carrier);
    for (const c of ["settle", "mark", "page", "night", "late"] as const) await this.quoteAs(n, c);
    return true;
  }
  private async quoteAs(n: Name, as: Carrier): Promise<boolean> {
    const p = this.at(n);
    const id = this.seen(n)!;
    time.pass(1_000);
    await p.server.call("recall", { ids: [id] });
    const before = new Set(p.store.list());
    // With N there, the one row says both.
    const says = !this.two ? M_SAYS : `${M_SAYS} ${N_SAYS}`;
    const tells = `What stays with me this week: ${M_WHOLE}${!this.two ? "" : ` ${N_WHOLE}`}`;
    switch (as) {
      case "late":
        await this.felt(p, id, !this.two ? `the zorblat lid rattled on ${n} that day` : says);
        break;
      case "felt":
        await this.felt(p, this.ids(p).marked, says);
        break;
      case "own":
      case "rich": {
        // NO DOOR: a reflection's own memory, written as `Reflections.finish` writes it, and told as it is.
        const made = (p.store as unknown as { withAction(w: () => string, d: (x: string) => unknown): string }).withAction(
          () => p.store.put({ type: "memory", kind: "fact", title: "Reflected: the week", body: tells, meta: { reflection: `rfl_${n.toLowerCase()}week`, cites: [] }, ...(as === "rich" ? { tags: [WORD, "boats"] } : {}), source: "reflection", learnedOn: "2035-04-02" }),
          (x) => [{ kind: "save", payload: { memory: asWritten(p.store, x)! } }],
        );
        this.q = made;
        // NO DOOR: nobody feels a reflection by the tool, and an older version's rows have it.
        if (as === "rich") (p.store as unknown as { withAction(w: () => unknown): unknown }).withAction(() => p.store.addFeelings(made, [{ whose: "self", core: "happy", emotion: "glad", strength: 0.6, carriedBy: M_SAYS }]));
        break;
      }
      case "away": {
        const text = "What stays with me this week is how the river smelled of rain.";
        this.q = (p.store as unknown as { withAction(w: () => string): string }).withAction(() => p.store.put({ type: "memory", kind: "fact", title: "Reflected: the river", body: text, meta: { reflection: "rfl_river", cites: [] }, source: "reflection", learnedOn: "2035-04-02" }));
        (p.store as unknown as { withAction(w: () => unknown): unknown }).withAction(() => p.store.archive(this.q!, `because ${M_SAYS}`));
        this.clean = { id: this.q, text };
        break;
      }
      case "night":
      case "cited":
        if (!(await this.reflect(p, tells, as === "cited" ? [id] : []))) return false;
        break;
      case "settle": {
        const [holds, over] = this.ids(p).pair;
        await p.server.call("recall", { ids: [holds, over] });
        const r = sc(await p.server.call("remember", { settle: { holds, over, how: "corrected", why: `she told me so: ${says}` } }));
        if (!/"(?:ok|settled)":true/.test(JSON.stringify(r))) return false;
        break;
      }
      case "page":
        await this.page(p, `## Core\n\nI keep the boat notes, and ${n} adds to them.`, `because ${says}`);
        break;
      case "mark": {
        const { marked } = this.ids(p);
        await p.server.call("recall", { ids: [marked] });
        const r = sc(await p.server.call("remember", { remark: { id: marked, about: "us", why: `since ${says}` } }));
        if (JSON.stringify(r).includes('"ok":false')) return false;
        break;
      }
      case "update":
      case "feeling":
      case "tag":
        this.q = await this.save(p, "It was sold to a neighbour last week, lid and all.", { updates: id, how: "changed" });
        break;
    }
    for (const x of p.store.list()) if (!before.has(x) && p.store.row(x)?.type === "memory") this.qs.push(x);
    this.q ??= this.qs.find((x) => p.store.row(x)?.body.includes(WORD)) ?? "";
    return true;
  }
  /** What Q was told again as, which has nothing of M in it: it stands everywhere at the end, whatever became of M. */
  private clean: { readonly id: string; readonly text: string } | null = null;
  /** Q told again without the word, where it was quoted or where it came to. */
  rewordable(n: Name): boolean {
    const s = this.at(n).store;
    if (this.q === null || ["late", "felt", "away"].includes(this.carrier)) return false;
    if (this.carrier === "settle") return s.contradictionBetween(...this.ids(this.at(n)).pair)?.state === "settled";
    if (["page", "mark", "all"].includes(this.carrier)) return true;
    const here = s.syncRead((t) => t.here(this.q!)) ?? this.q;
    const row = s.row(here);
    return row !== undefined && row.archived === 0 && s.holdState(here) === null && !s.isErased(here);
  }
  async reword(n: Name): Promise<boolean> {
    if (this.carrier !== "all") return await this.rewordAs(n, this.carrier);
    for (const c of ["settle", "mark", "page"] as const) if (c !== "settle" || this.at(n).store.contradictionBetween(...this.ids(this.at(n)).pair)?.state === "settled") await this.rewordAs(n, c);
    return true;
  }
  private async rewordAs(n: Name, as: Carrier): Promise<boolean> {
    const p = this.at(n);
    time.pass(1_000);
    const s = p.store;
    const here = s.syncRead((t) => t.here(this.q!)) ?? this.q!;
    switch (as) {
      case "own":
      case "rich":
        // NO DOOR: in place, so that the old words are an earlier version of it.
        (s as unknown as { withAction(w: () => unknown): unknown }).withAction(() => s.revise(here, { body: `What stays with me this week is how quiet the boats are, ${n} thinks.`, reason: "said better" }));
        this.clean = { id: here, text: s.row(here)!.body };
        return true;
      case "settle": {
        const pair = s.contradictionBetween(...this.ids(p).pair)!;
        const code = await cli(["settle", "--undo", pair.id, "--dir", p.dir], { io: { out: () => undefined, err: () => undefined, prompt: async () => "yes" } });
        return code === 0;
      }
      case "page":
        await this.page(p, `## Core\n\nI keep the boat notes, and ${n} tidied them.`, "said better");
        this.clean = { id: "page", text: p.server.counterpart.self.page()!.body };
        return true;
      case "mark": {
        const { marked } = this.ids(p);
        await p.server.call("recall", { ids: [marked] });
        await p.server.call("remember", { remark: { id: marked, about: "owner", why: "seen again" } });
        return true;
      }
      default:
        await p.server.call("recall", { ids: [here] });
        this.q = await this.save(p, `${n} sees it otherwise now, and leaves the boats alone for a month.`, { updates: here, how: "changed" });
        this.qs.push(this.q);
        this.clean = { id: this.q, text: s.row(this.q)!.body };
        return true;
    }
  }

  // ── looking ───────────────────────────────────────────────────────────────

  /** Where the word is in a place: `table.column [row's kind]`, or `file` with why no row says it. */
  words(p: Place, who: Who = "M"): string[] {
    if (who === "N") {
      const all = this.saying(p, N_WORD);
      // What was felt about a memory that stands isn't looked through for another memory's words: `felt`, and the head of `NOT_CHASED`.
      return (this.carrier === "late" || this.carrier === "feeling") && this.stands(p) !== "gone" ? all.filter((x) => !NOT_CHASED.test(x)) : all;
    }
    return [...this.saying(p, WORD), ...(this.carrier === "update" && !this.titleStays ? this.saying(p, TITLE_WORD).map((x) => `M's title in ${x}`) : [])];
  }
  /**
   * A TITLE THAT A NEWER WORDING TOOK OVER stays with it, where that one was there as the delete was made, or had reached
   * the account before the old one was erased there: others have it under that title by then (`World.takenOver` in
   * `sync-end-to-end-kit.ts`). Any other goes.
   */
  private titleStays = false;
  private titleTold(): void {
    const o = this.places.get("O");
    if (this.carrier !== "update" || o === undefined || this.m.size === 0) return;
    if (this.stands(o) !== "gone" && this.qs.some((id) => o.store.row(id)?.title?.includes(TITLE_WORD) === true)) this.titleStays = true;
  }
  private saying(p: Place, WORD: string): string[] {
    const out: string[] = [];
    const files = filesSaying(p.dir, WORD);
    if (files.length === 0) return out;
    const rows = p.store.syncRead((t) =>
      t.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").flatMap(({ name }) => {
        try {
          return t.db.all<Said>(`SELECT * FROM "${name}"`).flatMap((row) =>
            Object.entries(row).filter(([, v]) => typeof v === "string" && v.toLowerCase().includes(WORD)).map(([k]) => `${name}.${k}${name === "sync_log" || name === "sync_queue" || name === "sync_aside" ? `(${String(row["kind"])}${row["state"] === undefined ? "" : ` ${String(row["state"])}`})` : name === "memories" ? `(${kindOf(String(row["id"]), this)})` : name === "events" ? `(${String(row["name"])})` : ""}`));
        } catch {
          return [];
        }
      })) ?? [];
    out.push(...new Set(rows));
    for (const f of files) {
      if (!/\.sqlite(?:-wal)?$/.test(f)) out.push(`file ${f.replace(/(?:epi|rfl|mem)_\w+/g, "*")}`);
      else if (rows.length === 0) out.push(`${f.endsWith("-wal") ? "write-ahead file" : "freed pages"} of ${f}`);
    }
    return out;
  }
  /** `complete` is never said while a word is there: looked at as it is said. */
  private complete(): void {
    for (const p of this.places.values()) {
      const had = this.said.get(p.name) ?? new Set<string>();
      this.said.set(p.name, had);
      const now = p.store.syncRead((t) => t.db.all<{ k: string; id: string }>("SELECT seq AS k, memory_id AS id FROM removal_record WHERE stage = 'complete'")) ?? [];
      const fresh = now.filter((r) => !had.has(String(r.k)));
      for (const r of fresh) had.add(String(r.k));
      for (const who of this.both()) {
        const ours = [...this.of(who).values()].flatMap((id) => [id, p.store.syncRead((t) => t.here(id)) ?? id]);
        if (ours.some((id) => p.store.isErased(id))) this.erasedAt.add(`${p.name} ${who}`);
        if (!fresh.some((r) => ours.includes(r.id)) || this.stands(p, who) !== "gone") continue;
        // What is due to others stays in the log till they have read it, and waits for its time there (`sync/CONTRACT.md` 12).
        for (const where of this.words(p, who)) this.found.push({ what: `complete was said with ${theWord(who)} there`, where: `${p.name}: ${where}` });
      }
    }
  }
  /** M there, whichever id it has: one that can be read, one on a delete, one that is only on this computer, or none. */
  stands(p: Place, who: Who = "M"): "here" | "held" | "only here" | "gone" {
    let out: "here" | "held" | "only here" | "gone" = "gone";
    for (const id of this.of(who).values()) {
      const here = p.store.syncRead((t) => t.here(id)) ?? id;
      const row = p.store.row(here);
      if (row === undefined || row.body === "" || p.store.isErased(here)) continue;
      if (p.store.holdState(here) !== null) out = out === "gone" ? "held" : out;
      else if (p.store.syncRead((t) => t.whyHere(here)) === ONLY_HERE) out = "only here";
      else return "here";
    }
    return out;
  }
  private laterStands(p: Place): boolean {
    return [...this.later].some((id) => ((here) => p.store.row(here)?.body.includes(WORD) === true && !p.store.isErased(here))(p.store.syncRead((t) => t.here(id)) ?? id));
  }
  private control(p: Place): string {
    const { control, pair, marked } = this.ids(p);
    return JSON.stringify([control, ...pair, marked].map((id) => [p.store.row(id)?.title, p.store.row(id)?.body]).concat([[p.store.row(control)?.about, ...(p.name === "C" || p.name === "D" ? [CONTROL_WHY] : p.store.syncRead((t) => t.db.all<{ r: string }>("SELECT reason AS r FROM core_events WHERE memory_id = ? ORDER BY 1", control))!.map((x) => x.r.replace(/^owner \(was \w+\): /, "")))]] as never));
  }

  /** Everybody hears everybody, every clock runs out, and a new computer joins: then everything is looked at. */
  async finish(): Promise<readonly Finding[]> {
    for (const n of ["A", "B", "C"] as const) if (this.places.has(n) && !this.on(n)) await this.join(n);
    await this.level();
    await this.pass(25 * HOUR, false);
    await this.level(false);
    await this.pass(25 * HOUR);
    await this.level();
    await this.pass(MINUTE * 11, false);
    this.look(true);
    await this.join("D");
    // Longer than words stay in the log, and than a computer waits for the account.
    await this.pass(32 * DAY, false);
    await this.level(false);
    await this.pass(11 * MINUTE);
    await this.level();
    this.look(false);
    return this.found;
  }
  private look(early: boolean): void {
    for (const who of this.both()) this.lookAt(who, early);
    const all = [...this.places.values()];
    if (!early && this.clean !== null)
      for (const p of all) {
        const { id, text } = this.clean;
        const now = id === "page" ? p.server.counterpart.self.page()?.body : p.store.row(p.store.syncRead((t) => t.here(id)) ?? id)?.body;
        if (now !== text) this.found.push({ what: "the clean new text of Q doesn't stand", where: `${p.name}: ${now === undefined ? "never here" : `"${now.slice(0, 70)}"`}` });
      }
    if (!early) for (const p of all) if (this.control(p) !== this.controlWas) this.found.push({ what: "what only shared a phrase was changed", where: `${p.name}: ${this.control(p)} was ${this.controlWas}` });
  }
  private lookAt(who: Who, early: boolean): void {
    const all = [...this.places.values()];
    const is = all.map((p) => [p.name, this.stands(p, who)] as const);
    const laterStands = who === "M" && this.laterStands(all[0]!);
    // The other one went, and took its words out of what says both.
    const otherWent = this.both().some((x) => x !== who && all.every((p) => this.stands(p, x) === "gone"));
    /**
     * A KNOWN LIMIT (`sync/CONTRACT.md` 13, known difference 2): erased there by its own clock, and undone elsewhere. It
     * comes back there, and what that erase emptied in other rows doesn't, on that computer alone.
     */
    const emptied = (p: Place): boolean => this.both().some((x) => this.erasedAt.has(`${p.name} ${x}`) && this.stands(p, x) !== "gone");
    const anywhere = is.filter(([, s]) => s !== "gone");
    const say = (what: string, where: string): void => void this.found.push({ what, where });
    if (anywhere.length === 0) {
      for (const p of all)
        for (const where of this.words(p, who)) {
          // An entry that quotes and names nobody waits in the log for its time, and goes then.
          if (early && /^sync_(?:log|aside)\./.test(where)) continue;
          say(early ? `${theWord(who)} is there two days after` : `${theWord(who)} is there at the end`, `${p.name}: ${where}`);
        }
    } else if (!early) {
      const only = anywhere.filter(([, s]) => s === "only here");
      if (only.length === anywhere.length) {
        for (const p of all) if (this.stands(p, who) === "gone") for (const where of this.words(p, who)) say("only on one computer, and the word is on another", `${p.name}: ${where}`);
      } else {
        if (anywhere.length < all.length || anywhere.some(([, s]) => s !== "here")) say(`${who} stands in some places and not in others`, is.map(([n, s]) => `${n} ${s}`).join(", "));
        else if (this.askedOf(who).size > 0 && [...this.askedOf(who).values()].every((x) => x === "asked") && !laterStands) say(`${who} was deleted, never undone, and is there`, is.map(([n, s]) => `${n} ${s}`).join(", "));
        const body = (p: Place, id: string): string =>
          ((here) => ((r) => (r === undefined ? "never here" : `${r.title ?? ""} | ${r.body} | ${p.store.feelingsFor(here).map((f) => f.carried_by ?? "").sort().join(" + ")}`))(p.store.row(here)))(p.store.syncRead((t) => t.here(id)) ?? id);
        for (const id of new Set([...this.of(who).values(), ...this.qs, ...(this.carrier === "felt" ? [this.t!.ids.marked] : [])])) {
          const isQ = ![...this.of(who).values()].includes(id);
          // One was said again and stays, and the one that was deleted went, with what quoted it then.
          if (laterStands && !this.later.has(id)) continue;
          const texts = new Map(all.filter((p) => !isQ || !emptied(p)).map((p) => [p.name, body(p, id)]));
          if (new Set(texts.values()).size > 1) say("undone, and not the same words everywhere", `${kindOf(id, this)}: ${[...texts].map(([n, t]) => `${n} "${t.slice(0, 60)}"`).join("; ")}`);
          else if (!(isQ && otherWent) && /redacted|taken out/i.test([...texts.values()][0] ?? "")) say("undone, and its words are gone", kindOf(id, this));
        }
        // One that joins once the log has let its words go gets a reason's place without the reason, with no delete at all.
        if (!laterStands && !otherWent) for (const p of all.filter((x) => x.name !== "C" && x.name !== "D" && !emptied(x))) for (const t of ["taken out with a deleted memory", "no longer kept"]) if (p.store.syncRead((x) => JSON.stringify(x.db.all("SELECT why AS w FROM contradiction_settles UNION ALL SELECT reason FROM core_events UNION ALL SELECT reason FROM versions UNION ALL SELECT meta FROM memories")).includes(t)) === true) say("undone, and a reason is gone", p.name);
      }
    }
  }
}
const wordOf = (who: Who): string => (who === "M" ? WORD : N_WORD);
const theWord = (who: Who): string => (who === "M" ? "the word" : "N's word");

const kindOf = (id: string, w: Orders): string => ([...w.m.values()].includes(id) ? "M" : [...w.n.values()].includes(id) ? "N" : id === w.q || w.qs.includes(id) ? "Q" : "another");

/** A clone where the disk can, so that it costs no room. */
function copyDir(from: string, to: string): void {
  if (!existsSync(from)) return;
  cpSync(from, to, { recursive: true, mode: constants.COPYFILE_FICLONE });
}
function filesSaying(dir: string, word: string): string[] {
  const out: string[] = [];
  const wide = [...word].join("\0");
  for (const f of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue;
    const at = join(f.parentPath, f.name);
    const text = readFileSync(at).toString("latin1").toLowerCase();
    if (text.includes(word) || text.includes(wide)) out.push(at.slice(dir.length + 1));
  }
  return out;
}
