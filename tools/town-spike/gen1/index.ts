/**
 * GENERATOR ONE. Assumptions: a life is a handful of threads (work and home) that
 * come in bursts with gaps; each thread has settled details that sometimes change;
 * most talk needs no memory; most of what gets written down is routine progress
 * that is dead within a week or two; the same colleagues, words and tools run
 * through several threads, which is where noise comes from.
 */
import type { About, Day, Fact, Life, SaveEvent, Session, TurnEvent } from "../types.js";
import { rng } from "../rng.js";
import type { Rng } from "../rng.js";
import { DOMAINS, FILLER, ONEOFF, PREFS, WORDS } from "./domains.js";
import type { Domain } from "./domains.js";

const A = "Bra|Tel|Mor|Quin|Ves|Hal|Jor|Lin|Sab|Ker|Od|Fen|Ril|Dav|Ny|Pel|Us|Gar|Ith|Zan".split("|");
const B = "a|en|is|o|eth|ick|ora|una|el|by|and|ette|ov|in|ryn|as".split("|");
const C = "Hol|Mar|Tren|Wick|Ast|Bel|Dun|Pol|Raf|Stro|Yar|Cor".split("|");
const D = "by|den|low|ner|sett|vane|mond|ick|ham|try|ley|zic".split("|");
const name = (r: Rng): string => r.pick(A) + r.pick(B);
const surname = (r: Rng): string => r.pick(C) + r.pick(D);

interface Topic {
  id: string; dom: Domain; thing: string; ref: string; folder: string; bursts: [number, number][]; end: number;
  people: string[]; values: Map<number, { key: string; value: string }>; lastNote: string | null; share: number;
  /** Words only this thread uses: a street, a product, a nickname. */
  own: string[];
}
const START = Date.UTC(2031, 0, 6);
const iso = (day: number): string => new Date(START + day * 86_400_000).toISOString().slice(0, 10);

export function generate(index: number, weeks: number): Life {
  const r = rng(`gen1:${String(index)}`);
  const id = `a${String(index).padStart(3, "0")}`;
  const days = weeks * 7;
  // How this person differs from the next.
  const p = {
    perWeek: r.int(2, 7), sessions: 1 + r.next() * 1.6, turns: r.int(4, 13), saves: 0.7 + r.next() * 2.3,
    change: 0.03 + r.next() * 0.2, filler: 0.12 + r.next() * 0.3, vague: r.next() * 0.5, oneoff: 0.03 + r.next() * 0.15,
    ask: 0.08 + r.next() * 0.2, cite: r.next() * 0.25, tidy: r.next(), topics: r.int(4, 11),
  };
  const cast = Array.from({ length: r.int(4, 9) }, () => name(r));
  const root = `/town/${id}`;
  const facts: Fact[] = [];
  let n = 0;
  const add = (f: Omit<Fact, "key">): string => { const key = `K${String(n++)}`; facts.push({ key, ...f }); return key; };

  const workDoms = r.sample(DOMAINS.filter((x) => x.work), r.int(1, 2));
  const homeDoms = r.sample(DOMAINS.filter((x) => !x.work), r.int(2, 4));
  const topics: Topic[] = [];
  for (let i = 0; i < p.topics; i++) {
    const dom = r.chance(0.58) ? r.pick(workDoms) : r.pick(homeDoms);
    const thing = r.pick(dom.things);
    const owner = dom.work ? surname(r) : "";
    const bursts: [number, number][] = [];
    let at = r.chance(0.5) ? r.int(0, 10) : r.int(0, Math.max(1, days - 20));
    const lives = r.chance(0.35) ? r.int(1, 1) : r.int(2, 6);
    for (let b = 0; b < lives && at < days; b++) {
      const len = r.int(3, 20);
      bursts.push([at, at + len]);
      at += len + Math.round(Math.exp(1.6 + r.next() * 2.2)); // gaps of about 5 to 45 days
    }
    topics.push({
      id: `t${String(i)}`, dom, thing, ref: dom.work ? `${owner} ${thing}` : thing, bursts, end: (bursts[bursts.length - 1] as [number, number])[1],
      folder: dom.work ? (p.tidy > 0.5 ? `${root}/${dom.id}-${owner.toLowerCase()}` : `${root}/work`) : `${root}/home`,
      people: r.sample(cast, r.int(1, 3)), values: new Map(), lastNote: null, share: 0.3 + r.next(),
      own: Array.from({ length: r.int(3, 7) }, () => r.pick([`${surname(r)} Street`, `the ${surname(r)} ${r.pick(["sheet", "folder", "unit", "list", "form", "kit"])}`, `${name(r)}${r.pick(["tek", "co", "ware", "son"])}`])),
    });
  }
  const prefs = r.sample(PREFS, r.int(1, 4)).map((x) => ({ x, key: "", from: r.int(0, Math.max(3, Math.floor(days / 3))) }));

  const out: Day[] = [];
  for (let day = 0; day < days; day++) {
    if (!r.chance(p.perWeek / 7)) continue;
    const live = topics.filter((t) => t.bursts.some(([a, b]) => day >= a && day <= b));
    if (live.length === 0 && !r.chance(0.3)) continue;
    const sessions: Session[] = [];
    const count = Math.max(1, Math.round(p.sessions + r.next() - 0.5));
    for (let s = 0; s < count; s++) {
      const events: (TurnEvent | SaveEvent)[] = [];
      const born = new Set<string>();
      let topic = live.length === 0 ? null : weighted(r, live);
      const folder = topic?.folder ?? `${root}/home`;
      const turns = Math.max(2, p.turns + r.int(-3, 4));
      let toSave = Math.round(p.saves + r.next() - 0.5);
      for (let i = 0; i < turns; i++) {
        if (topic !== null && i > 2 && r.chance(0.08)) topic = weighted(r, live);
        const x = r.next();
        if (topic === null || x < p.oneoff) {
          const [q, note] = r.pick(ONEOFF);
          const w = r.pick(WORDS), k = String(r.int(2, 9)), who = r.pick(cast);
          const fill = (y: string): string => y.replaceAll("{w}", w).replaceAll("{k}", k).replaceAll("{P}", who);
          events.push({ t: "turn", text: fill(q), topic: `misc:${String(day)}:${String(s)}:${String(i)}`, wants: [] });
          if (r.chance(0.35)) {
            const key = add({ topic: `misc:${String(day)}:${String(s)}:${String(i)}`, title: fill(note), body: `${fill(note)}. Quick question, nothing to follow up.`, kind: "fact", about: r.chance(0.5) ? "world" : "owner", saidBy: "self", deadAfter: iso(day + 1) });
            events.push({ t: "save", fact: key }); born.add(key);
          }
          continue;
        }
        if (x < p.oneoff + p.filler) { events.push({ t: "turn", text: r.pick(FILLER), topic: null, wants: [] }); continue; }
        const T = topic;
        const who = r.pick(T.people), noun = r.pick(T.dom.nouns), noun2 = r.pick(T.dom.nouns);
        const ref = r.chance(p.vague) ? "it" : r.chance(0.5) ? T.ref : T.thing;
        // A question whose answer was written down on another day.
        const known = [...T.values.entries()].filter(([, v]) => !born.has(v.key));
        if (known.length > 0 && r.chance(p.ask)) {
          const [slot, v] = r.pick(known);
          const [sname, asks] = T.dom.slots[slot] as Domain["slots"][number];
          const text = r.pick([
            `${r.pick(asks)}${ref === "it" ? "" : ` on the ${ref}`}?`,
            `${who} is asking about the ${ref === "it" ? T.thing : ref}, ${r.pick(asks)}?`,
            `need to put the ${sname} in this ${noun}${ref === "it" ? "" : ` for the ${ref}`}`,
            `finishing the ${noun} for ${who}, ${r.pick(asks)}?`,
          ]);
          events.push({ t: "turn", text, topic: T.id, wants: [v.key] });
          continue;
        }
        const pref = prefs.filter((q) => q.key !== "" && !born.has(q.key));
        if (pref.length > 0 && r.chance(0.06)) {
          const q = r.pick(pref);
          events.push({ t: "turn", text: r.pick(q.x[2]).replaceAll("{P}", who).replaceAll("{n}", noun).replaceAll("{T}", T.ref), topic: T.id, wants: [q.key] });
          continue;
        }
        const own = r.pick(T.own);
        const tail = r.chance(0.45) ? r.pick([`. ${own} came up again`, `, it's the ${own.replace(/^the /, "")} one`, `. this is for the ${T.ref}`, `, and check it against ${own}`, `. ${who} is waiting on ${own}`]) : "";
        events.push({ t: "turn", topic: T.id, wants: [], text: `${r.pick([
          `can you look at the ${noun} for the ${ref === "it" ? T.thing : ref}`, `${who} sent the ${noun} back, says the ${noun2} is wrong`,
          `what should go in the ${noun}`, `the ${noun} is late again and ${who} wants an answer today`, `let's do the ${noun} next, then the ${noun2}`,
          `here's the ${noun}, tidy it up`, `I spoke to ${who} about the ${noun}`, `is the ${noun} better before or after the ${noun2}`,
          `start a ${noun} for the ${ref === "it" ? T.thing : ref}`, `not sure about the ${noun2}, ${who} thinks we should drop it`,
          `make the ${noun} half as long`, `list what's still open on the ${ref === "it" ? T.thing : ref}`,
        ])}${tail}` });
        // What gets written down.
        const due = prefs.find((q) => q.key === "" && q.from <= day);
        if (due !== undefined && r.chance(0.2)) {
          due.key = add({ topic: "pref", title: due.x[0], body: `They said they ${due.x[1].replace(/^wants/, "want").replace(/^would/, "would").replace(/^never books/, "never book").replace(/^measurements/, "want measurements")}. Holds for everything, not only the ${T.thing}.`, kind: "fact", about: "owner", saidBy: "owner", tags: ["preference"], ...(r.chance(0.5) ? { claimed: 0.6 } : {}) });
          events.push({ t: "save", fact: due.key }); born.add(due.key);
          continue;
        }
        if (toSave <= 0 || !r.chance(Math.min(0.9, (toSave + 0.5) / (turns - i)))) continue;
        toSave--;
        const about: About = T.dom.work ? "work" : r.chance(0.6) ? "owner" : "world";
        const base = { topic: T.id, kind: "fact" as const, about };
        const unset = T.dom.slots.map((_, k) => k).filter((k) => !T.values.has(k));
        const changing = T.values.size > 0 && r.chance(p.change * 2.2);
        if (changing || (unset.length > 0 && r.chance(0.4))) {
          const slot = changing ? r.pick([...T.values.keys()]) : r.pick(unset);
          const [sname, , vals] = T.dom.slots[slot] as Domain["slots"][number];
          const old = T.values.get(slot);
          if (old !== undefined && born.has(old.key)) continue;
          const value = r.pick(vals.filter((v) => v !== old?.value));
          const title = r.pick([`${T.ref}: ${sname} is ${value}`, `${cap(sname)} for the ${T.ref}`, `${cap(T.thing)} ${sname} settled`]);
          const body = old === undefined
            ? r.pick([`The ${sname} for the ${T.ref} is ${value}. ${who} agreed it.`, `${who} and I settled the ${sname} on the ${T.ref}: ${value}. It affects the ${noun}.`, `Went with ${value} for the ${sname} (${T.ref}), mostly because of the ${noun}.`])
            : r.pick([`The ${sname} for the ${T.ref} is now ${value}, not ${old.value}. ${who} changed it.`, `${who} asked for a change on the ${T.ref}: ${sname} goes to ${value}. The ${noun} needs redoing.`, `Moved the ${T.ref} ${sname} to ${value} after the ${noun} came back.`]);
          const key = add({ ...base, title: old === undefined || !r.chance(0.4) ? title : `${title} (changed)`, body, saidBy: r.chance(0.6) ? "owner" : "self", ...(old === undefined ? {} : { replaces: old.key }), ...(r.chance(0.2) ? { claimed: 0.5 } : {}), ...(r.chance(p.tidy) ? { tags: [T.dom.id, T.thing] } : {}) });
          T.values.set(slot, { key, value });
          events.push({ t: "save", fact: key }); born.add(key); T.lastNote = key;
        } else {
          const cite = T.lastNote !== null && !born.has(T.lastNote) && r.chance(p.cite) ? ` Follows {{${T.lastNote}}}.` : "";
          const doing = r.pick([`Finished the ${noun}`, `${cap(noun)} sent to ${who}`, `Started on the ${noun}`, `${who} unhappy with the ${noun}`, `${cap(noun)} and ${noun2} sorted`, `Waiting on ${who} for the ${noun}`, `Reworked the ${noun}`, `Chased ${who} about the ${noun}`]);
          const key = add({ ...base, title: `${doing}, ${r.chance(0.6) ? T.ref : T.thing}`, body: `${doing} for the ${T.ref}. ${r.pick([`${cap(noun2)} is next.`, `${who} will look at the ${noun2} this week.`, `Took longer than it should have.`, `The ${noun2} still needs a decision.`, `Nothing blocking.`])}${r.chance(0.6) ? ` ${cap(own)} is part of it.` : ""}${cite}`, saidBy: "self", deadAfter: iso(day + r.int(3, 14)), ...(r.chance(p.tidy) ? { tags: [T.dom.id, T.thing] } : {}) });
          events.push({ t: "save", fact: key }); born.add(key); if (r.chance(0.5)) T.lastNote = key;
        }
      }
      sessions.push({ folder, events });
    }
    out.push({ date: iso(day), sessions });
  }
  return { id, facts, days: out };
}
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
function weighted(r: Rng, ts: readonly Topic[]): Topic {
  let x = r.next() * ts.reduce((a, t) => a + t.share, 0);
  for (const t of ts) { x -= t.share; if (x <= 0) return t; }
  return ts[ts.length - 1] as Topic;
}
