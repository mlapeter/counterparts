/** Checks the second generator's promises over 30 lives, plus the edges. Pass a life number to read some of it. */
import type { Fact, Life } from "../types.js";
import { generate } from "./index.js";

const fail = (m: string): never => { throw new Error(m); };
const sum = { turns: 0, saves: 0, wants: 0, replaced: 0, sessions: 0, days: 0, facts: 0 };

function check(life: Life): void {
  const at = (m: string): never => fail(`${life.id}: ${m}`);
  const facts = new Map<string, Fact>(life.facts.map((f) => [f.key, f]));
  if (facts.size !== life.facts.length) at("a key is used twice");
  if (new Set(life.facts.map((f) => f.title)).size !== life.facts.length) at("a title is used twice");
  const hidden = new Set([...life.facts.flatMap((f) => [f.key, f.topic]), ...life.days.flatMap((d) => d.sessions.flatMap((s) => s.events.flatMap((e) => (e.t === "turn" && e.topic ? [e.topic] : []))))]);
  const clean = (text: string): void => {
    if (/(?<!of |be )undefined|NaN|\[object|[{}[\]]| ~ |@people/.test(text)) at(`unfilled text: ${text}`);
    if (!text.trim()) at("empty text");
    for (const w of text.match(/(misc:)?G\d+[A-Z]\d+/gi) ?? []) if (hidden.has(w) || hidden.has(w.toUpperCase())) at(`hidden key shown: ${text}`);
  };
  const savedIn = new Map<string, number>(), stale = new Set<string>();
  let prev = "", n = 0;
  for (const day of life.days) {
    if (day.date <= prev) at("dates do not ascend");
    if (!day.sessions.length) at("a day without sessions");
    prev = day.date; sum.days++;
    for (const s of day.sessions) {
      n++; sum.sessions++; clean(s.folder);
      if (!s.events.some((e) => e.t === "turn")) at("a session without a turn");
      for (const e of s.events) {
        if (e.t === "turn") {
          sum.turns++; if (e.wants.length) sum.wants++;
          clean(e.text);
          for (const k of e.wants) {
            const f = facts.get(k) ?? at(`wants unknown ${k}`), when = savedIn.get(k);
            if (when === undefined || when >= n) at(`wants ${k} before it was saved in an earlier session`);
            if (stale.has(k)) at(`wants ${k}, already replaced`);
            if (f.deadAfter && f.deadAfter < day.date) at(`wants ${k}, already dead`);
          }
        } else {
          sum.saves++;
          const f = facts.get(e.fact) ?? at(`saves unknown ${e.fact}`);
          if (savedIn.has(f.key)) at(`${f.key} saved twice`);
          for (const m of f.body.matchAll(/\{\{(\w+)\}\}/g)) if (!savedIn.has(m[1] as string)) at(`${f.key} names ${m[1]}, not saved yet`);
          if (f.replaces) { if (!savedIn.has(f.replaces) || stale.has(f.replaces)) at(`${f.key} replaces a fact that is not current`); stale.add(f.replaces); }
          if (f.deadAfter && f.deadAfter < day.date) at(`${f.key} is dead on arrival`);
          clean(f.title); clean(f.body.replace(/\{\{\w+\}\}/g, "it")); f.tags?.forEach(clean);
          savedIn.set(f.key, n);
        }
      }
    }
  }
  if (savedIn.size !== facts.size) at("a fact is never saved");
  sum.facts += facts.size; sum.replaced += stale.size;
}

const show = process.argv[2];
if (show !== undefined) {
  const life = generate(Number(show), 13), by = new Map(life.facts.map((f) => [f.key, f]));
  for (const d of life.days.slice(Number(process.argv[3] ?? 0), Number(process.argv[4] ?? 6))) for (const s of d.sessions) {
    console.log(`\n== ${d.date} ${s.folder}`);
    for (const e of s.events) {
      if (e.t === "turn") console.log(`> ${e.text}${e.wants.map((k) => `\n      WANTS ${by.get(k)?.title}: ${by.get(k)?.body}`).join("")}`);
      else { const f = by.get(e.fact) as Fact; console.log(`   [${f.title}] ${f.body}${f.deadAfter ? ` (dead ${f.deadAfter})` : ""}`); }
    }
  }
} else {
  const LIVES = 30;
  let slow = 0;
  for (let i = 0; i < LIVES; i++) {
    const a = performance.now(), life = generate(i, 13);
    slow = Math.max(slow, performance.now() - a);
    if (JSON.stringify(life) !== JSON.stringify(generate(i, 13))) fail(`${life.id}: not the same twice`);
    check(life);
  }
  const f = (x: number): string => x.toFixed(1), pc = (x: number): string => `${(100 * x).toFixed(1)}%`;
  console.log(`lives ${LIVES}, 13 weeks. Per life: days ${f(sum.days / LIVES)}, sessions ${f(sum.sessions / LIVES)}, turns ${f(sum.turns / LIVES)}, saves ${f(sum.saves / LIVES)}`);
  console.log(`turns with wants ${pc(sum.wants / sum.turns)}, facts replaced ${pc(sum.replaced / sum.facts)}, slowest life ${f(slow)} ms`);
  // The edges, outside the averages: every life for one week, the last ones for a year.
  for (let i = 0; i < 1000; i++) { check(generate(i, 1)); if (i % 10 === 9) check(generate(i, 13)); }
  for (const i of [0, 7, 14, 500, 998, 999]) { const a = performance.now(), life = generate(i, 52); slow = Math.max(slow, performance.now() - a); check(life); }
  console.log(`edges ok, slowest life of all ${f(slow)} ms\nPASS`);
}
