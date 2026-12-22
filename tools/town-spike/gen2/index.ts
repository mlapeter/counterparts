/**
 * TOWN SPIKE, second generator: invented lives, written without sight of the first.
 *
 * Main assumptions
 *  - A life is a set of threads (jobs, home projects, habits, people), not a list
 *    of facts. A thread is born, runs in bursts, goes quiet for weeks, comes back,
 *    and is finished, dropped, or simply never mentioned again.
 *  - Most of what is typed is work on what is already on the table. Only some
 *    turns lean on something from an earlier day, usually by its use ("the paint
 *    shop is asking") and not by its name.
 *  - Notes are written because the person just said something: decisions, sums,
 *    dates, who does what, what went wrong and why, where work stopped. Some notes
 *    are chaff (a wasp, a bus). A few are the counterpart's own reflections.
 *  - Things change at a rate that belongs to the person. "Where we got to" is
 *    rewritten all the time, decisions now and then, a rash from cough syrup never.
 *  - The same few people and places turn up in every thread, and a person's
 *    projects resemble each other, so shared words are no proof of a match.
 *  - Trifles (the spare key) are said once and needed once, long after.
 *  - People differ most in how often they come, how many things they juggle, how
 *    much they change their minds, and how they type.
 *
 * How the hidden key stays honest: a slot holds one current value. A turn may want
 * it only if it was saved in an earlier session, has not been touched in this one,
 * and has not passed its date. Changing a slot is the only way to replace a fact.
 */
import type { About, Day, Fact, Generator, SaveEvent, Session, TurnEvent } from "../types.js";
import { DOMAINS, type Domain } from "./domains.js";
import * as W from "./words.js";

// ---------- chance ----------
class Dice {
  private s: number;
  private readonly decks = new Map<readonly unknown[], unknown[]>();
  constructor(seed: number) { this.s = seed >>> 0; for (let i = 0; i < 8; i++) this.f(); }
  f(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  p(x: number): boolean { return this.f() < x; }
  r(a: number, b: number): number { return a + (b - a) * this.f(); }
  i(a: number, b: number): number { return a + Math.floor(this.f() * (b - a + 1)); }
  one<T>(xs: readonly T[]): T { return xs[Math.floor(this.f() * xs.length)] as T; }
  mix<T>(xs: readonly T[]): T[] {
    const o = [...xs];
    for (let i = o.length - 1; i > 0; i--) { const j = this.i(0, i); [o[i], o[j]] = [o[j] as T, o[i] as T]; }
    return o;
  }
  /** Draw without repeats until the list runs out. */
  draw<T>(xs: readonly T[]): T {
    let d = this.decks.get(xs) as T[] | undefined;
    if (!d || d.length === 0) { d = this.mix(xs); this.decks.set(xs, d); }
    return d.pop() as T;
  }
  weigh<T>(xs: readonly T[], w: (x: T) => number): T | undefined {
    const ws = xs.map(w);
    let t = this.f() * ws.reduce((a, b) => a + b, 0);
    for (let i = 0; i < xs.length; i++) { t -= ws[i] as number; if (t < 0 && (ws[i] as number) > 0) return xs[i]; }
    return undefined;
  }
}

// ---------- invented names ----------
const F1 = ["Bre", "Dov", "Fen", "Gar", "Hul", "Ild", "Jor", "Kes", "Lum", "Mirr", "Nol", "Osk", "Pell", "Quor", "Rav", "Sib", "Tam", "Urs", "Vell", "Wex", "Yar", "Zin"];
const F2 = ["ka", "ditha", "mo", "wyn", "ota", "ric", "elle", "ben", "isha", "dra", "nick", "una", "vet", "asko", "lin", "erry"];
const S1 = ["Ack", "Bram", "Cobb", "Drey", "Esk", "Fal", "Grim", "Hesk", "Inch", "Kild", "Lant", "Mord", "Nurr", "Orl", "Prin", "Quill", "Rusk", "Stav", "Thrup", "Ulm", "Vosk", "Wend"];
const S2 = ["erby", "ow", "anter", "sley", "omb", "itt", "ander", "ell", "ock", "ivan", "ard", "umsen"];
const P1 = ["Ash", "Bul", "Crow", "Dun", "Elm", "Fos", "Gorse", "Hob", "Kettle", "Lorn", "Mar", "Nether", "Oxl", "Pen", "Rind", "Skel", "Tarn", "Wick"];
const P2 = ["bury Sound", "ley Cross", "rigg", "wick End", "stow Quay", "ham Green", "mouth Reach", "ford Vale", "by Fold", "combe Hill"];
const C1 = ["Tal", "Brun", "Vix", "Orr", "Pan", "Mel", "Zed", "Hak", "Lor", "Quen", "Sarn", "Dub"];
const C2 = ["vero", "dit", "ico", "ambry", "ostel", "uma", "ark", "enza", "olt"];
const C3 = ["", "", " Supply", " & Daughters", " Works", " Partners", " Trading", " House"];

// ---------- small helpers ----------
const MANY = [...new Set(DOMAINS.flatMap((x) => [...x.parts, ...x.choices.map((c) => c.split(" ~ ")[0] as string)]))].filter((x) => /[^su]s$/.test(x) && !/canvas|always/.test(x));
const VERB: Record<string, string> = { is: "are", was: "were", has: "have", depends: "depend", sits: "sit", waits: "wait", goes: "go", comes: "come", does: "do", matches: "match", takes: "take" };
const MANY_RE = new RegExp(`(?<!\\bof )\\b(the )(${MANY.join("|")})( still| never| now)? (${Object.keys(VERB).join("|")})\\b`, "gi");
/** "the hinges is" to "the hinges are". */
const A_MANY = new RegExp(`\\ba (?=(?:${MANY.join("|")})\\b)`, "g");
const agree = (s: string): string => s.replace(A_MANY, "").replace(MANY_RE, (_, a: string, b: string, c: string | undefined, v: string) => `${a}${b}${c ?? ""} ${VERB[v.toLowerCase()] ?? v}`);
const DAY = 86400000;
const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const cap = (s: string): string => s.replace(/^["'(]*[a-z]/, (m) => m.toUpperCase());
const bare = (s: string): string => s.replace(/^the /, "");
const split = (s: string): string[] => s.split(" ~ ").map((x) => x.trim());
const ASKS = /^(what|which|who|whose|when|where|how|did|do|does|is|are|was|were|can|could|should|would|have|why|has|didn't|wasn't)(?!')\b(?! I'm leaving)/i;
/** The person's "I" as the note-taker would put it. */
const told = (s: string): string => s.replace(/\bI wrote myself\b/g, "they wrote themselves").replace(/\bI approve\b/g, "they approve").replace(/\bmy\b/g, "their").replace(/\bmyself\b/g, "themselves").replace(/\bI\b/g, "they").replace(/\bme\b/g, "them").replace(/\bus\b/g, "them").replace(/\bour\b/g, "their");
const FIRST = /\b(I|I'd|I'm|my|me|we|us|our)\b/;

type Vars = Record<string, string>;
interface Slot {
  readonly topic: string;
  readonly t: string; readonly b: string; readonly s: string; readonly q: readonly string[];
  readonly c?: readonly string[];
  readonly vars: Vars;
  opts: string[];
  readonly sort: "choice" | "snag" | "log" | "money" | "due" | "contact" | "state" | "about" | "quirk" | "kin" | "habit" | "stash" | "dated";
  readonly kind: Fact["kind"]; readonly about: About;
  /** How readily it changes, on top of the person's own rate. */
  readonly ch: number;
  readonly temp: boolean;
  readonly thread?: Thread;
  readonly links: boolean;
  cur?: string; val?: string; dueDay?: number; dead?: number;
  sess: number; day: number; touched: number; asked: number; askedDay: number;
}
interface Thread {
  readonly topic: string; readonly d: Domain; readonly L: string; readonly A: string;
  readonly vars: Vars; readonly cast: string[];
  readonly start: number; readonly end: number; readonly fate: "done" | "dropped" | "fizzled" | "open";
  readonly bursts: readonly (readonly [number, number])[];
  readonly folder: string; readonly slots: Slot[];
  readonly choices: string[]; readonly snags: string[]; readonly roles: string[]; readonly dues: string[]; readonly logs: Set<string>;
  readonly saved: string[];
  money: boolean; begun: boolean; closed: boolean; last: number;
}

export const generate: Generator = (index, weeks) => {
  const d = new Dice(Math.imul(index + 11, 2654435761) ^ 0x51ed270b);
  const tag = `G${String(index).padStart(3, "0")}`;
  const total = weeks * 7;
  const t0 = Date.UTC(2025, 0, 6) + d.i(0, 300) * DAY;
  const iso = (n: number): string => new Date(t0 + n * DAY).toISOString().slice(0, 10);
  const dow = (n: number): number => new Date(t0 + n * DAY).getUTCDay();
  const say = (n: number): string => { const x = new Date(t0 + n * DAY); return `${DOW[x.getUTCDay()]} ${x.getUTCDate()} ${MON[x.getUTCMonth()]}`; };
  const short = (n: number): string => { const x = new Date(t0 + n * DAY); return `${x.getUTCDate()} ${(MON[x.getUTCMonth()] as string).slice(0, 3)}`; };

  // ----- who this is -----
  const names = new Set<string>();
  const firsts = d.mix(F1);
  const newName = (): string => {
    for (let k = 0; k < 60; k++) {
      const n = (firsts.pop() ?? d.one(F1)) + d.one(F2);
      if (!names.has(n)) { names.add(n); return n; }
    }
    return `${d.one(F1)}${d.one(F2)}${d.one(F2)}`;
  };
  const surname = (): string => d.one(S1) + d.one(S2);
  const me = newName();
  const meNote = d.p(0.8) ? me : "the owner";
  const places = Array.from({ length: d.i(3, 5) }, () => d.draw(P1) + d.one(P2));
  const firms = Array.from({ length: d.i(3, 5) }, () => d.draw(C1) + d.one(C2) + d.one(C3));
  const mates = Array.from({ length: d.i(4, 7) }, newName);
  const rels = d.mix(["partner", "son", "daughter", "mum", "dad", "sister", "brother", "oldest friend", "niece", "uncle"]).slice(0, d.i(1, 5));
  const kin = rels.map((rel) => ({ rel, name: newName() }));
  const everyone = [...mates, ...kin.map((k) => k.name)];
  const personTopic = new Map(everyone.map((n, i) => [n, `${tag}T${800 + i}`] as const));
  const usTopic = `${tag}T900`;
  const money = d.one(["$", "£", "€"]);

  const load = d.f();
  const size = load < 0.17 ? "light" : load < 0.8 ? "usual" : "heavy";
  const daysAWeek = size === "light" ? d.r(1, 2.8) : size === "usual" ? d.r(3.8, 6.1) : d.r(5.6, 6.9);
  const perDay = size === "light" ? d.r(1, 1.2) : size === "usual" ? d.r(1.1, 2.3) : d.r(1.9, 3.2);
  const turnsMean = size === "light" ? d.r(3, 7) : size === "usual" ? d.r(5, 12) : d.r(8, 16);
  const savesMean = size === "light" ? d.r(0.7, 1.7) : size === "usual" ? d.r(1.2, 3) : d.r(1.8, 3.8);
  const scatter = d.f() ** 1.2;
  const churn = 0.04 + 0.4 * d.f() ** 1.6;
  const lean = d.r(0.08, 0.2);
  const weekendish = d.p(0.25);
  const rambling = d.p(0.3) ? d.r(0.2, 0.45) : d.r(0, 0.1);
  const typing = d.weigh(["tidy", "plain", "lower"] as const, (x) => (x === "tidy" ? 3 : x === "plain" ? 5 : 3)) ?? "plain";
  const sloppy = d.p(0.3) ? d.r(0.05, 0.2) : 0.01;
  const oneFolder = d.p(0.35);
  const noteLong = d.r(0.2, 1);
  const chaff = d.r(0.02, 0.14);
  const noteChaff = d.r(0.1, 0.65);
  const musing = d.r(0.01, 0.22);
  const lateNotes = d.p(0.4);
  const acks = d.mix(W.ACKS).slice(0, d.i(14, 30));
  const asides = d.mix(W.ASIDES).slice(0, 7);

  const jobs = d.mix(DOMAINS.filter((x) => x.work));
  // Consecutive lives never share a job; a few people have two.
  const workKinds = DOMAINS.filter((x) => x.work);
  const mainJob = workKinds[index % workKinds.length] as Domain;
  const second = d.p(0.25 * scatter + 0.05) ? jobs.find((x) => x !== mainJob) : undefined;
  const homes = d.mix(DOMAINS.filter((x) => !x.work));

  // ----- text -----
  const base: Vars = { me: meNote, Me: cap(meNote), my: "their" };
  const fill = (s: string, v: Vars): string => {
    let o = s;
    for (let k = 0; k < 4 && /\[[^[\]]*\|[^[\]]*\]/.test(o); k++) o = o.replace(/\[([^[\]]*\|[^[\]]*)\]/g, (_, a: string) => d.one(a.split("|")));
    for (let k = 0; k < 3 && /\{[A-Za-z]\w*\}/.test(o); k++) {
      o = o.replace(/\{([A-Za-z]\w*)\}/g, (_, k2: string) => v[k2] ?? base[k2] ?? (k2 === "place" ? d.one(places) : k2 === "co" ? d.one(firms) : k2 === "S" ? surname() : d.one(everyone)));
    }
    return o;
  };
  const speak = (raw: string): string => {
    let o = agree(raw.trim());
    const block = o.includes("\n");
    if (!block && o.length > 12) {
      if (d.p(rambling)) { const a = fill(d.one(asides), {}); o = d.p(0.5) ? `${a}. ${o}` : `${o}. ${a}`; }
      else if (d.p(0.06)) o = `${d.one(["ok so", "hey,", "um", "actually", "so", "right,"])} ${o}`;
    }
    if (ASKS.test(o) && !/[?.!] /.test(o) && !/[?.!]$/.test(o) && !block && d.p(typing === "tidy" ? 0.95 : 0.5)) o += "?";
    if (typing === "tidy" && !block) { o = o.replace(/(^|[.?!] )([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase()); if (!/[.?!)]$/.test(o)) o += "."; }
    else if (typing === "lower") o = block ? o : o.toLowerCase();
    if (!block && d.p(sloppy)) {
      const ws = o.split(" ");
      const k = ws.findIndex((w, i) => i > 0 && /^[a-z]{5,}$/.test(w));
      if (k > 0) { const w = ws[k] as string; const j = d.i(1, w.length - 3); ws[k] = w.slice(0, j) + w[j + 1] + w[j] + w.slice(j + 2); o = ws.join(" "); }
      if (d.p(0.5)) o = o.replace(/'(s|t|m|re|ll|ve|d)\b/g, "$1");
    }
    return o;
  };

  // ----- the ledger -----
  const facts: Fact[] = [];
  const titles = new Set<string>();
  let nKey = 0, nTopic = 0, nMisc = 0;
  const labels = new Set<string>();
  const threads: Thread[] = [];
  const snagged = new Set<string>();
  const loose: Slot[] = [];
  const kinLeft = new Map(kin.map((k) => [k.name, d.mix(W.KIN)] as const));
  const quirkLeft = new Map(mates.map((n) => [n, d.mix(W.QUIRKS).slice(0, d.i(2, 6))] as const));
  const habitsLeft = d.mix(W.HABITS);
  const stashLeft = d.mix(W.STASH);

  const birth = (dm: Domain, start: number, old: boolean): Thread | undefined => {
    for (let k = 0; k < 8; k++) {
      const cast = d.mix(mates).slice(0, d.i(2, 3));
      if (!dm.work && kin.length) cast.unshift(d.one(kin).name);
      const vars: Vars = { S: surname(), co: d.one(firms), place: d.one(places), N: cast[0] as string };
      const [l, a] = split(d.draw(dm.projects)) as [string, string];
      const L = fill(l, vars);
      let A = fill(a, vars);
      if (labels.has(L)) continue;
      if (labels.has(A)) A = L;
      labels.add(L); labels.add(A);
      const life = dm.habit && d.p(0.75) ? 9999 : Math.round(d.r(16, 100));
      const end = start + life;
      const bursts: [number, number][] = [];
      for (let x = start; x < Math.min(end, total); ) {
        const run = d.i(4, 26);
        bursts.push([x, Math.min(end, x + run)]);
        x += run + (d.p(0.45) ? d.i(3, 9) : d.i(12, 50));
      }
      const t: Thread = {
        topic: `${tag}T${nTopic++}`, d: dm, L, A, vars, cast, start, end,
        fate: end >= total ? "open" : d.weigh(["done", "dropped", "fizzled"] as const, (x) => (x === "done" ? 6 : 2)) ?? "done",
        bursts, folder: `/town/${tag.toLowerCase()}/${oneFolder ? "notes" : d.one(dm.folders)}`, slots: [],
        choices: d.mix(dm.choices), snags: d.mix(dm.snags), roles: d.mix(dm.roles), dues: d.mix(dm.due), logs: new Set(), saved: [],
        money: false, begun: false, closed: false, last: old ? -30 : start,
      };
      threads.push(t);
      return t;
    }
    return undefined;
  };
  const firstWork = d.i(1, 1 + Math.round(scatter * 2)), firstHome = Math.round(scatter * d.r(0.4, 3.2));
  for (let i = 0; i < firstWork; i++) birth(i === 1 && second ? second : mainJob, i === 0 ? 0 : d.i(0, 9), true);
  for (let i = 0; i < firstHome; i++) birth(d.draw(homes), d.i(0, 20), true);
  const gapW = d.r(18, 60) / (0.5 + scatter), gapH = d.r(20, 80) / (0.35 + scatter);
  for (let x = d.r(6, gapW); x < total - 3; x += d.r(0.5, 1.5) * gapW) birth(second && d.p(0.35) ? second : mainJob, Math.floor(x), false);
  for (let x = d.r(6, gapH); x < total - 3; x += d.r(0.5, 1.5) * gapH) birth(d.draw(homes), Math.floor(x), false);

  // ----- one session at a time -----
  let sess = 0, today = 0;
  let events: (TurnEvent | SaveEvent)[] = [];
  let queue: { left: number; fact: Fact; thread?: Thread }[] = [];
  const written = new Set<string>();

  const flush = (all: boolean): void => {
    const keep: typeof queue = [];
    for (const q of queue) {
      if (all || --q.left <= 0) { facts.push(q.fact); written.add(q.fact.key); q.thread?.saved.push(q.fact.key); events.push({ t: "save", fact: q.fact.key }); }
      else keep.push(q);
    }
    queue = keep;
  };
  const turn = (text: string, topic: string | null, wants: readonly string[] = []): void => {
    events.push({ t: "turn", text: speak(text), topic, wants });
    flush(false);
  };
  const note = (f: Omit<Fact, "key" | "title"> & { title: string }, thread?: Thread): string => {
    let title = cap(agree(f.title.trim()));
    if (titles.has(title) && thread && !title.toLowerCase().includes(bare(thread.A).toLowerCase())) title = `${title} (${bare(thread.A)})`;
    if (titles.has(title)) title = title.includes(short(today)) ? `${title}, later on` : `${title}, ${short(today)}`;
    for (let k = 2; titles.has(title); k++) title = `${title.replace(/ no\. \d+$/, "")} no. ${k}`;
    titles.add(title);
    const key = `${tag}F${nKey++}`;
    const claimed = f.claimed ?? (d.p(0.12) ? Math.round(d.r(0.3, 0.95) * 100) / 100 : undefined);
    const tags = d.p(0.25) ? [thread ? thread.d.id : d.one(["home", "people", "small"])] : undefined;
    const fact: Fact = { ...f, key, title, body: agree(f.body), ...(claimed !== undefined ? { claimed } : {}), ...(tags ? { tags } : {}) };
    queue.push({ left: lateNotes && d.p(0.7) ? 99 : d.i(1, 3), fact, thread });
    return key;
  };

  const usable = (s: Slot): boolean =>
    s.cur !== undefined && s.sess < sess && s.touched !== sess && written.has(s.cur) && (s.dead === undefined || today <= s.dead) && (s.dueDay === undefined || today < s.dueDay);

  /** The person says a thing, and it is written down: first time or as a change. */
  const tell = (s: Slot, th?: Thread): boolean => {
    let v: string;
    let due: number | undefined;
    if (s.sort === "due" || s.sort === "dated") {
      const far = s.sort === "due" ? d.i(6, 45) : d.i(3, 32);
      due = (s.dueDay ?? today) + (s.cur ? d.one([3, 7, 7, 10, 14, 21]) : far);
      if (s.thread && s.thread.end < 9000) due = Math.max(today + 2, Math.min(due, Math.max(s.thread.end, today + 4)));
      if (due === s.dueDay) due += 1;
      if ((dow(due) === 0 || dow(due) === 6) && d.p(0.85)) due += dow(due) === 0 ? 1 : 2;
      if (due === s.dueDay) due += 1;
      v = say(due);
    } else {
      const next = s.opts.shift();
      if (next === undefined) return false;
      v = fill(next, s.vars);
    }
    const old = s.cur, oldVal = s.val;
    const change = old !== undefined;
    const vars: Vars = { ...s.vars, v, old: oldVal ?? "", ...(s.opts[0] ? { alt: told(fill(s.opts[0], s.vars)) } : {}) };
    turn(change && s.c ? fill(d.one(s.c), vars) : (change ? `${d.one(["update: ", "this has changed. ", "forget what I said before, ", "correction. ", "new info: "])}` : "") + fill(s.s, vars), s.topic);
    const nv: Vars = { ...vars, v: told(v), old: told(oldVal ?? "") };
    const parts = [cap(fill(s.b, nv))];
    if (change) {
      if (d.p(0.7)) parts.push(cap(fill(d.one(["It was {old} before.", "Until now: {old}.", "Before this it was {old}.", "That is a change from {old}."]), nv)));
      if (d.p(0.45)) parts.push(d.one([`Replaces {{${old}}}.`, `{{${old}}} is out of date now.`, `This overrides {{${old}}}.`]));
    } else if (s.links && d.p(noteLong)) {
      const r = d.draw(W.REASONS);
      if (r && !(/\{alt\}/i.test(r) && (!vars.alt || s.sort !== "choice"))) parts.push(cap(fill(r, { ...nv, part: vars.part3 ?? vars.part ?? "rest", Alt: cap(vars.alt ?? "") })));
    }
    const prior = th?.saved.filter((k) => k !== old) ?? [];
    if (parts.length < 4 && prior.length && s.links && d.p(0.16)) parts.push(d.one(["Goes with {{K}}.", "See also {{K}}.", "This has to fit with {{K}}.", "Came out of {{K}}."]).replace("K", d.one(prior.slice(-8))));
    const doomed = s.thread && s.thread.end < total && (s.temp || (s.thread.fate === "dropped" && s.sort !== "snag" && s.sort !== "about"));
    const dead = due ?? (doomed ? Math.max(today + 1, (s.thread as Thread).end + 8) : undefined);
    s.cur = note({
      topic: s.topic, title: fill(s.t, nv), body: parts.join(" "), kind: s.kind, about: s.about,
      saidBy: s.sort === "state" || s.sort === "snag" ? d.one(["owner", "owner", "inferred"] as const) : d.p(0.93) ? "owner" : "inferred",
      ...(old ? { replaces: old } : {}), ...(dead !== undefined ? { deadAfter: iso(dead) } : {}),
    }, th);
    s.val = v; s.sess = sess; s.day = today; s.touched = sess; s.asked = 0;
    s.dueDay = due; s.dead = dead;
    return true;
  };

  const slot = (x: Pick<Slot, "topic" | "t" | "b" | "s" | "q" | "sort" | "kind" | "about"> & Partial<Slot>): Slot =>
    ({ vars: {}, opts: [], ch: 1, temp: false, links: false, sess: -1, day: -1, touched: -1, asked: 0, askedDay: -99, ...x });
  const fromLine = (line: string, topic: string, vars: Vars, sort: Slot["sort"], more: Partial<Slot>): Slot => {
    const [t, b, s, q, o] = split(line) as [string, string, string, string, string?];
    const opts = !o ? [] : o === "@people" ? d.mix(everyone.filter((n) => n !== vars.P)).slice(0, 3) : d.mix(o.split(";").map((x) => x.trim()));
    // A person in the values must not change between the saying and the note.
    return slot({ topic, t, b, s, q: [q], vars: { place: d.one(places), co: d.one(firms), ...vars }, opts, sort, kind: "fact", about: "owner", ...more });
  };

  const partsOf = (th: Thread): Vars => { const [a, b, c] = d.mix(th.d.parts) as [string, string, string]; return { ...th.vars, A: th.A, L: th.L, P: d.one(th.cast), part: a, part2: b, part3: c }; };

  const makeInThread = (th: Thread): Slot | undefined => {
    const v = partsOf(th), about: About = th.d.work ? "work" : "owner";
    const common = { topic: th.topic, vars: v, thread: th, about, links: true, kind: "fact" as const };
    while (th.snags.length && snagged.has(th.snags[th.snags.length - 1] as string)) th.snags.pop();
    const what = d.weigh(["choice", "snag", "money", "due", "contact", "log"] as const, (k) =>
      k === "choice" ? (th.choices.length ? 5 : 0) : k === "snag" ? (th.snags.length ? 2 : 0) : k === "money" ? (th.d.money && !th.money ? 1.2 : 0)
        : k === "due" ? (th.dues.length && !th.slots.some((s) => s.sort === "due" && (s.dueDay ?? 0) > today) ? 1.6 : 0) : k === "contact" ? (th.roles.length ? 1.4 : 0) : 4);
    if (what === "choice") {
      const [k, q, o] = split(th.choices.pop() as string) as [string, string, string];
      return slot({ ...common, vars: { ...v, k }, sort: "choice", q: [q, q, q, d.one(W.ASK_BARE)], opts: d.mix(o.split(";").map((x) => x.trim())), c: W.CHANGED,
        t: d.one([`${bare(th.A)}: ${k}`, `${k} for ${th.A}`, `{v} (${bare(th.A)}, ${k})`, `${k} is {v}`, `${bare(th.A)}, ${k} decided`]),
        b: d.one([`${meNote} settled on {v} for the ${k} on ${th.L}.`, `For ${th.L}, the ${k} is {v}.`, `The ${k} will be {v}. This is for ${th.A}.`, `${k}: {v}. Said while working on ${th.L}.`, `Decision on ${th.A}: {v} as the ${k}.`]),
        s: d.draw(W.DECIDED) });
    }
    if (what === "snag") {
      const [sy, ca, q] = split(th.snags[th.snags.length - 1] as string) as [string, string, string];
      snagged.add(th.snags.pop() as string);
      const own = FIRST.test(sy) || FIRST.test(ca);
      return slot({ ...common, sort: "snag", kind: "skill", ch: 0, q: [q], opts: ["x"], t: own ? `${bare(th.A)}, a lesson: "${sy}"` : d.one([sy, `Why ${sy}`, `${bare(th.A)}: ${sy}`]),
        b: own ? `On ${th.L}, in ${meNote === me ? `${me}'s` : "their"} words: "${sy}". The reason: "${ca}".` : d.one([`On ${th.L}, ${sy}. Cause: ${ca}.`, `${sy}. The cause: ${ca}. This was ${th.A}.`]),
        s: d.one([`so ${sy}. turns out: ${ca}`, `solved it. ${sy}, and the reason was: ${ca}`, `you know ${sy}? ${ca}`]) });
    }
    if (what === "money") {
      th.money = true;
      const [l, lo, hi] = th.d.money as readonly [string, number, number];
      const x = d.r(lo, hi), step = hi > 8000 ? 250 : hi > 2500 ? 50 : 10;
      const opts = [1, d.r(0.7, 0.9), d.r(1.1, 1.4), d.r(0.5, 0.65)].map((m) => `${money}${(Math.max(1, Math.round((x * m) / step)) * step).toLocaleString("en-GB")}`);
      return slot({ ...common, sort: "money", temp: true, opts: [...new Set(opts)], vars: { ...v, k: l }, t: `${l}, ${th.A}`, b: `The ${l} for ${th.L} is {v}.`,
        s: d.one([`the ${l} is {v}`, `we've got {v} as the ${l}, not more`, `just had it confirmed, {v}, that's the ${l}`]), c: [`the ${l} has gone from {old} to {v}`, `bad news or good news, the ${l} is now {v}`],
        q: ["how much have I got to play with here", "someone's quoted me 15 percent over, can I live with that", `can we afford to add something to ${th.A}`] });
    }
    if (what === "due") {
      const l = th.dues.pop() as string;
      return slot({ ...common, sort: "due", vars: { ...v, k: l }, t: d.one([`${l}: {v}`, `${l} for ${th.A}`]), b: d.one([`The ${l} for ${th.L} is {v}.`, `${meNote} is working towards {v}, the ${l} on ${th.A}.`]),
        s: d.one([`the ${l} is {v}`, `so it's official, ${l} on {v}`, `they've given me {v} for the ${l}`]), c: [`the ${l} has moved to {v}`, `${l} is {v} now, not {old}`, `{P} asked to shift the ${l}, we're on {v}`],
        q: ["how long have I got left on this", `how tight is it looking for ${th.A}`, `if I take a week off now does ${th.A} fall over`, `when's the ${l} again`] });
    }
    if (what === "contact") {
      const l = th.roles.pop() as string;
      const taken = new Set(th.slots.filter((x) => x.sort === "contact").flatMap((x) => [x.val, ...x.opts]));
      const opts = d.mix(mates.filter((n) => !taken.has(n))).slice(0, 2);
      if (!opts.length) return undefined;
      return slot({ ...common, sort: "contact", kind: "person", ch: 0.6, opts, vars: { ...v, k: l }, t: d.one([`{v}, ${l}`, `${l} on ${th.A}`]), b: d.one([`{v} is the ${l} for ${th.L}.`, `On ${th.A} the ${l} is {v}.`]),
        s: d.one([`{v} is going to be the ${l} on this`, `met {v} today, that's the ${l}`, `the ${l} is someone called {v}`]), c: [`{old} is out, the ${l} is {v} now`, `new ${l}: {v}. {old} has gone elsewhere`],
        q: [`who's the ${l} again`, `I need to ring the ${l}, who am I asking for`, `what's the name of the ${l} on ${th.A}`] });
    }
    for (let k = 0; k < 6; k++) {
      const line = d.draw(W.LOGS), id = `${W.LOGS.indexOf(line)}/${v.part}`;
      if (th.logs.has(id)) continue;
      th.logs.add(id);
      const temp = /^(Who has|The \{part\} waits|Order of work|Half-agreed)/.test(line);
      return fromLine(line, th.topic, v, "log", { thread: th, about, links: true, temp, ch: temp ? 0.8 : 0 });
    }
    return undefined;
  };

  const makeLoose = (th?: Thread): Slot | undefined => {
    const k = d.weigh(["quirk", "kin", "habit", "stash", "dated"] as const, (x) => (x === "quirk" ? 4 : x === "kin" ? kin.length : x === "habit" ? 1.6 : x === "stash" ? 1.6 : 2));
    if (k === "quirk") {
      const P = d.one(th ? th.cast : mates), line = quirkLeft.get(P)?.pop();
      return line ? fromLine(line, personTopic.get(P) as string, { P }, "quirk", { kind: "person", about: "world", ch: /^(When|What \{P\} drinks|\{P\}'s)/.test(line) ? 0.5 : 0 }) : undefined;
    }
    if (k === "kin") {
      const p = d.one(kin), line = kinLeft.get(p.name)?.pop();
      return line ? fromLine(line, personTopic.get(p.name) as string, { P: p.name, rel: p.rel }, "kin", { kind: "person", ch: /allergy|calm down/.test(line) ? 0 : 0.7 }) : undefined;
    }
    if (k === "habit") { const line = habitsLeft.pop(); return line ? fromLine(line, usTopic, {}, "habit", { about: "us", ch: 0.5 }) : undefined; }
    if (k === "stash") { const line = stashLeft.pop(); return line ? fromLine(line, `misc:${tag}N${nMisc++}`, { P: d.one(everyone) }, "stash", { kind: d.p(0.25) ? "place" : "fact", ch: 0 }) : undefined; }
    const line = d.draw(W.DATED), P = d.one(everyone);
    if (loose.some((s) => s.sort === "dated" && s.t === split(line)[0] && (s.dueDay ?? 0) >= today)) return undefined;
    return fromLine(line, `misc:${tag}N${nMisc++}`, { P }, "dated", { ch: 1 });
  };

  const learn = (th?: Thread): boolean => {
    const inThread = th !== undefined && d.p(0.74);
    const pool = inThread ? (th as Thread).slots : loose;
    if (d.p(churn)) {
      const s = d.weigh(pool.filter((x) => usable(x) && today - x.day >= 2 && x.ch > 0 && x.sort !== "state" && x.sort !== "about" && (x.opts.length > 0 || x.dueDay !== undefined)), (x) => x.ch);
      if (s) return tell(s, inThread ? th : undefined);
    }
    const s = inThread ? makeInThread(th as Thread) : makeLoose(th);
    if (!s) return false;
    if (!tell(s, inThread ? th : undefined)) return false;
    pool.push(s);
    return true;
  };

  const cue = (q: string, A: string): string => d.one([`${A}: ${q}`, `for ${A}, ${q}`, `${q}? this is ${A}`, `${A} question. ${q}`, `about ${A}. ${q}`]);
  const itch = (s: Slot): number => {
    const age = today - s.day;
    const w = (0.5 + Math.min(age, 28) / 9) / (1 + 2.5 * s.asked);
    if (today - s.askedDay < 2) return 0;
    if (s.sort === "stash") return age < 9 ? 0 : s.asked ? 0.1 : 2.2;
    if (s.sort === "state" || s.sort === "about") return 0;
    return s.sort === "choice" || s.sort === "due" ? w * 1.7 : w;
  };
  const mark = (s: Slot): string => { s.asked++; s.askedDay = today; s.touched = sess; return s.cur as string; };

  /** A turn that cannot be answered well without something from another day. */
  const need = (th?: Thread): boolean => {
    const x = d.f();
    if (th && x < 0.07) {
      const st = th.slots.find((s) => s.sort === "state" && usable(s)), du = th.slots.find((s) => s.sort === "due" && usable(s));
      if (st && du) { turn(fill(d.one(["draft a short update on {A} for {P}: where it is and when it lands", "{P} wants to know if {A} is on track, what's the honest answer", "is {A} going to make it in time, going by what's left"]), partsOf(th)), th.topic, [mark(st), mark(du)]); return true; }
    }
    if (th && x < 0.14) {
      const cs = d.mix(th.slots.filter((s) => s.sort === "choice" && usable(s)));
      const [a, b] = cs;
      if (a && b) { turn(fill(d.one([`writing ${th.A} up for {P}, I need the ${a.vars.k} and the ${b.vars.k}`, `{P} is filling in for me, tell them the ${a.vars.k} and the ${b.vars.k} for ${th.A}`]), partsOf(th)), th.topic, [mark(a), mark(b)]); return true; }
    }
    if (x > 0.93) { // looking back, or the same trouble in a sister project
      const s = d.weigh(threads.filter((t) => t !== th && t.begun).flatMap((t) => t.slots).filter((s) => usable(s) && (s.sort === "choice" || s.sort === "snag") && today - s.day > 10), itch);
      if (s?.thread) {
        const q = fill(d.one(s.q), s.vars);
        const sister = s.sort === "snag" && th && th.d === s.thread.d;
        turn(sister ? `${q}. ${d.one(["we've had this before, haven't we", "same as on the other one maybe", "rings a bell"])}` : d.one([`going back to ${s.thread.A} for a sec: ${q}`, cue(q, s.thread.A)]), sister ? (th as Thread).topic : s.topic, [mark(s)]);
        return true;
      }
    }
    const near = loose.filter((s) => usable(s) && (s.sort !== "quirk" || !th || th.cast.includes(s.vars.P as string)));
    const s = (th && d.p(0.68) ? d.weigh(th.slots.filter(usable), itch) : undefined) ?? d.weigh(near, itch);
    if (!s) return false;
    const vars = s.thread || !th ? { part: "plans", ...s.vars } : { ...s.vars, part: d.one(th.d.parts) };
    let q = fill(d.one(s.q), vars);
    if (s.thread && !q.includes(s.thread.A) && d.p(0.45)) q = cue(q, s.thread.A);
    else if (d.p(0.16)) q = `${q}? ${fill(d.one(W.ASK_TAIL), partsOf(th ?? (threads[0] as Thread)))}`;
    turn(q, s.topic, [mark(s)]);
    return true;
  };

  const stopAt = (th: Thread): void => {
    let st = th.slots.find((s) => s.sort === "state");
    const v = partsOf(th);
    const how = d.one(["done", "finished", "signed off", "more or less there"]), mid = d.one(["half done", "waiting on {P}", "started, not pretty", "stuck"]), nxt = d.one(["next is the {part3}", "next time the {part3}", "then the {part3}"]);
    const line = fill(`the {part} is ${how}, the {part2} is ${mid}, ${nxt}`, v);
    if (!st) {
      st = slot({ topic: th.topic, sort: "state", kind: "fact", about: th.d.work ? "work" : "owner", thread: th, temp: true, vars: v, q: [], t: "", b: "", s: "" });
      th.slots.push(st);
    }
    if (st.touched === sess && st.sess === sess) return;
    const old = st.cur;
    turn(d.one([`so for next time: ${line}`, `where I'm leaving it: ${line}`, `${line}. stopping there`, `summary for future me on ${th.A}, ${line}`]), th.topic);
    const dead = th.end < total ? Math.max(today + 1, th.end + 8) : undefined;
    st.cur = note({
      topic: th.topic, title: d.one([`Where ${th.A} stands, ${short(today)}`, `${bare(th.A)}: state on ${short(today)}`, `${bare(th.A)}, left off ${short(today)}`]),
      body: `${d.one([`As of ${say(today)}, `, `At the end of the session on ${short(today)}: `, ""])}${line}.${old && d.p(0.35) ? ` Follows on from {{${old}}}.` : ""}`.replace(/^t/, "T"),
      kind: "fact", about: st.about, saidBy: d.one(["owner", "inferred"] as const), ...(old ? { replaces: old } : {}), ...(dead !== undefined ? { deadAfter: iso(dead) } : {}),
    }, th);
    st.sess = sess; st.day = today; st.touched = sess; st.dead = dead;
  };

  const open = (th: Thread): void => {
    const v = partsOf(th), away = today - th.last;
    const st = th.slots.find((s) => s.sort === "state"), ab = th.slots.find((s) => s.sort === "about");
    if (!th.begun) {
      th.begun = true;
      const why = fill(d.one(W.WHY), v);
      turn(fill(d.one(W.INTRO), { ...v, why }), th.topic);
      turn(fill(d.one(["the main bits are the {part}, the {part2} and the {part3}", "it comes down to the {part}, the {part2} and, if there's time, the {part3}", "I see it as three things: {part}, {part2}, {part3}"]), v), th.topic);
      const s = slot({ topic: th.topic, sort: "about", kind: "entity", about: th.d.work ? "work" : "owner", thread: th, q: [], t: "", b: "", s: "", vars: v });
      s.cur = note({ topic: th.topic, title: d.one([th.L, `${bare(th.L)}: what it is`, `New: ${th.L}`]), body: fill(d.one([`{Me} has taken on ${th.L}. The main pieces are the {part}, the {part2} and the {part3}.`, `${cap(th.L)} is ${th.d.work ? "a piece of work" : "something at home"} {me} calls "${bare(th.A)}". It comes down to the {part}, the {part2} and the {part3}.`]), v) + (th.vars.N && d.p(0.4) ? ` ${th.cast[0]} is part of it.` : ""), kind: "entity", about: s.about, saidBy: "owner" }, th);
      s.sess = sess; s.day = today; s.touched = sess;
      th.slots.push(s);
    } else if (away > 18 && st && ab && usable(st) && usable(ab) && d.p(0.75)) turn(fill(d.one(W.OPEN_AGES), v), th.topic, [mark(st), mark(ab)]);
    else if (away >= 1 && st && usable(st) && d.p(0.5)) turn(fill(d.one(W.OPEN_RESUME), v), th.topic, [mark(st)]);
    else turn(fill(d.draw(W.OPEN_PLAIN), v), th.topic);
    th.last = today;
  };

  const aside = (): void => {
    const [q, t, b] = split(d.draw(W.NOISE)) as [string, string, string];
    const v: Vars = { P: d.one(everyone), place: d.one(places), co: d.one(firms) }, topic = `misc:${tag}N${nMisc++}`;
    turn(fill(q, v), topic);
    if (d.p(noteChaff)) note({ topic, title: fill(t, v), body: cap(fill(b, v)), kind: "fact", about: d.p(0.5) ? "world" : "owner", saidBy: d.one(["owner", "inferred"] as const), deadAfter: iso(today + d.i(0, 7)) });
    if (d.p(0.5)) turn(d.one(acks), null);
  };

  const used = new Map<string, number>();
  const seldom = (k: string, times = 1): boolean => { const n = used.get(k) ?? 0; used.set(k, n + 1); return n <= times; };
  const chat = (th: Thread): void => {
    const v: Vars = { ...partsOf(th), n: String(d.i(2, 9)), n2: String(d.i(2, 9)), m: String(d.i(12, 980)) }, last = events[events.length - 1];
    // Straight after an opening or a nod there is nothing yet to nod at.
    const fresh = events.length < 2 || (last?.t === "turn" && last.topic === null);
    const gram = (): void => turn(fill(d.draw(W.GRAM), v), th.topic);
    const x = fresh ? d.r(0.65, 1) : d.f();
    if (x < 0.34) turn(d.one(acks), null);
    else if (x < 0.45) turn(d.draw(W.FOLLOW), th.topic);
    else if (x < 0.65) gram();
    else if (x < 0.77) { const k = d.draw(th.d.talk); if (seldom(k)) turn(k, th.topic); else gram(); }
    else if (x < 0.93) turn(fill(d.draw(W.WORKON), v), th.topic);
    else {
      const p = d.draw(th.d.paste);
      // The same kind of thing gets pasted again, never the same figures.
      const again = !seldom(p, 0);
      if (again && (!/\d\d/.test(p) || d.p(0.6))) gram();
      else turn(again ? p.replace(/\d+/g, (n) => (n.length < 2 ? n : String(Math.max(1, Math.round(Number(n) * d.r(0.6, 1.5)))).padStart(n.length, "0"))) : p, th.topic);
    }
  };

  const pull = (th: Thread): number => {
    if (th.start > today || th.closed || (th.end < today && th.fate === "fizzled")) return 0;
    const wk = dow(today) === 0 || dow(today) === 6;
    const fit = th.d.work ? (wk && !weekendish ? 0.25 : 1.3) : wk ? 1.4 : 0.6;
    if (th.end <= today) return th.begun ? 1.5 : 0;
    const on = th.bursts.some(([a, b]) => a <= today && today < b);
    return fit * (on ? 1 : 0.025) * (today - th.last <= 1 && th.begun ? 2.2 : 1);
  };

  const session = (): Session => {
    sess++; events = []; queue = [];
    let n = Math.max(2, Math.round(turnsMean * Math.exp(d.r(-0.75, 0.6))));
    let folder = `/town/${tag.toLowerCase()}/${oneFolder ? "notes" : "home"}`;
    if (d.p(chaff)) { aside(); if (d.p(0.3)) learn(); if (d.p(0.2)) need(); flush(true); return { folder, events }; }
    let th = d.weigh(threads, pull);
    if (!th) {
      const waiting = threads.filter((t) => t.begun && !t.closed && t.end > today);
      th = waiting.length ? d.one(waiting) : birth(d.p(0.7) ? mainJob : d.draw(homes), today, false);
    }
    if (!th) { aside(); flush(true); return { folder, events }; }
    folder = th.folder;
    const pSay = Math.min(0.55, savesMean / Math.max(4, turnsMean));
    const seen = new Set<Thread>();
    for (;;) {
      const run = th as Thread;
      seen.add(run);
      if (run.end <= today && run.begun) { // the last word on it
        run.closed = true;
        const st = run.slots.find((s) => s.sort === "state" && s.cur && s.sess < sess && s.touched !== sess);
        const done = run.fate !== "dropped";
        turn(done ? d.one([`${run.A} is finished!! can't believe it`, `well, that's ${run.A} done`, `signed off ${run.A} today, never again`]) : d.one([`I'm giving up on ${run.A}`, `${run.A} isn't happening after all`, `they've pulled the plug on ${run.A}`]), run.topic);
        const key = note({ topic: run.topic, title: done ? `${bare(run.A)} is finished` : `${bare(run.A)} is off`, body: `${done ? `${cap(run.L)} was finished around ${say(today)}.` : `${cap(run.L)} is not going ahead. ${cap(meNote)} said so on ${short(today)}.`}${d.p(0.4) ? ` ${d.one(["Relief, mostly.", "Mixed feelings about it.", "No more work planned."])}` : ""}`, kind: "fact", about: run.d.work ? "work" : "owner", saidBy: "owner", ...(st?.cur ? { replaces: st.cur } : {}) }, run);
        if (st) { st.cur = key; st.sess = sess; st.touched = sess; st.dead = undefined; }
        n = Math.min(n, 5);
      } else open(run);
      const len = d.p(0.6) ? n : d.i(3, 9);
      for (let k = 0; k < len && events.filter((e) => e.t === "turn").length < n; k++) {
        const x = d.f();
        if (x < lean) { if (!need(run)) chat(run); }
        else if (x < lean + pSay) { if (!run.closed && learn(run)) { if (d.p(0.3)) turn(d.one(acks), null); } else chat(run); }
        else if (x < lean + pSay + 0.015) aside();
        else chat(run);
      }
      if (events.filter((e) => e.t === "turn").length >= n || seen.size > 2) break;
      const other = d.weigh(threads.filter((t) => !seen.has(t)), pull);
      if (!other || d.p(0.3)) break;
      if (!run.closed && d.p(0.15)) stopAt(run);
      th = other;
    }
    const lastTh = th as Thread;
    if (!lastTh.closed && d.p(0.12 + savesMean * 0.11)) stopAt(lastTh);
    if (d.p(musing)) {
      const v = partsOf(lastTh), [t, b] = split(d.draw(W.SELF)) as [string, string];
      note({ topic: /\{(A|part)\}/.test(t + b) ? lastTh.topic : usTopic, title: fill(t, v), body: cap(fill(b, v)), kind: "self", about: d.one(["me", "us"] as const), saidBy: "self" }, undefined);
    }
    if (d.p(0.3)) turn(d.one(W.CLOSE), null);
    flush(true);
    return { folder, events };
  };

  // ----- the calendar -----
  const days: Day[] = [];
  const away: [number, number][] = [];
  for (let x = d.i(20, 90); x < total; x += d.i(50, 130)) away.push([x, x + d.i(4, 14)]);
  const bias = DOW.map((_, i) => ((i === 0 || i === 6) !== weekendish ? d.r(0.45, 0.85) : d.r(0.9, 1.2)));
  const norm = bias.reduce((a, b) => a + b, 0);
  let mood = 1;
  for (today = 0; today < total; today++) {
    if (dow(today) === 1) mood = d.r(0.75, 1.25);
    if (away.some(([a, b]) => a <= today && today < b)) { if (!d.p(0.05)) continue; }
    else if (!d.p(Math.min(0.99, (daysAWeek * (bias[dow(today)] as number) * mood) / norm)) && !(today === 0)) continue;
    const m = Math.floor(perDay) + (d.p(perDay % 1) ? 1 : 0);
    const k = Math.max(1, m + (d.p(0.2) ? 1 : 0) - (d.p(0.2) ? 1 : 0));
    days.push({ date: iso(today), sessions: Array.from({ length: k }, session) });
  }
  return { id: tag.toLowerCase(), facts, days };
};
