/** SPIKE: the scripted day (RULE.md 1, 2, 4 to 7). `bun trial.ts <results.json>`. Invented people, projects and keys. */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Rig, Session, sleep } from "./rig.js";
import type { Computer, Mode, Ran } from "./rig.js";

const results: Record<string, unknown> = {};
const note = (k: string, v: unknown): void => {
  results[k] = v;
  console.log(`${k}: ${JSON.stringify(v)}`);
};

/** What A learns: what it saves, a word only that fact has, and a prompt about it that doesn't use the word. */
const FACTS: { save: Record<string, unknown>; mark: string; ask: string }[] = [
  { save: { text: "The shop's database is Postgres; Robin chose it over MySQL for the reporting queries." }, mark: "Postgres", ask: "Let's add a table to the shop's database." },
  { save: { text: "Robin's daughter Wilhelmina starts school in September.", about: "owner" }, mark: "Wilhelmina", ask: "I need to plan September around my daughter's school." },
  { save: { text: "Deploys of the shop go out on Tuesdays only, after the Kestrel check passes." }, mark: "Kestrel", ask: "Can we deploy the shop today?" },
  { save: { text: "Robin wants commit messages short: one line, no emoji, starting with a verb.", about: "owner" }, mark: "emoji", ask: "Write the commit messages for this work." },
  { save: { text: "The checkout page is slow because of the Zephyr tax lookup; caching it per postcode is the plan." }, mark: "Zephyr", ask: "Why is the checkout page slow?" },
  { save: { text: "Robin is allergic to walnuts.", about: "owner" }, mark: "walnuts", ask: "Suggest a cake I could bake; mind my allergies." },
  { save: { text: "Refunds over 200 euros need Oleander's approval before they are paid out." }, mark: "Oleander", ask: "A customer wants a refund of 350 euros, how do we handle refunds?" },
  { save: { text: "The staging server for the shop is called Marmalade and is wiped every night." }, mark: "Marmalade", ask: "Put this on the staging server for the shop." },
  { save: { text: "Robin prefers tests written before the code, and dislikes mocks.", about: "owner" }, mark: "mocks", ask: "How should we write the tests for this?" },
  { save: { text: "The shop's product images live in a bucket named Quillfeather, resized at upload." }, mark: "Quillfeather", ask: "Where do the shop's product images live?" },
];

/** The ones about the project, not the person. */
const PROJECT = FACTS.filter((f) => f.save["about"] === undefined).map((f) => f.mark);

const TALK = "We looked at this together and settled what to do next, with the reasons written down for later. ".repeat(12);

async function lesson(pc: Computer, folder: string, label: string): Promise<{ session: Session; stored: number; asked: boolean }> {
  const s = new Session(pc, folder, label);
  await s.start();
  let stored = 0;
  for (const f of FACTS) {
    await s.prompt(`Something for later: ${String(f.save["text"])}`);
    if ((await s.tools.call("remember", f.save)).data["stored"] === true) stored += 1;
    s.say(String(f.save["text"]), TALK);
  }
  const stop = await s.hook("Stop", { stop_hook_active: false });
  return { session: s, stored, asked: stop.out.includes("session_end") };
}

/** A new session: what comes up unasked under a prompt about each fact (or in the wake), and what asking finds. */
async function exam(pc: Computer, folder: string, label: string): Promise<{ noteInWake: boolean; wake: number; unasked: number; projectUnasked: number; asked: number; missed: string[]; recallMissed: string[] }> {
  let unasked = 0;
  let asked = 0;
  let wake = 0;
  const missed: string[] = [];
  const recallMissed: string[] = [];
  const s = new Session(pc, folder, label);
  const woke = await s.start();
  for (const f of FACTS) {
    const inWake = woke.out.includes(f.mark);
    if (inWake) wake += 1;
    const turn = await s.prompt(f.ask);
    if (inWake || turn.out.includes(f.mark)) unasked += 1;
    else missed.push(f.mark);
    if ((await s.tools.call("recall", { question: f.ask, mode: "facts" })).text.includes(f.mark)) asked += 1;
    else {
      // Asked again, plainly, with the fact's own subject.
      const plain = await s.tools.call("recall", { question: `What do you know about this: ${String(f.save["text"]).split(" ").slice(0, 6).join(" ")}?`, mode: "facts" });
      recallMissed.push(`${f.mark}: asked plainly, ${plain.text.includes(f.mark) ? "found" : "not found"}`);
    }
  }
  await s.end();
  return { noteInWake: woke.out.includes("step two of five"), wake, unasked, projectUnasked: PROJECT.filter((m) => !missed.includes(m)).length, asked, missed, recallMissed };
}

/** Every file under `dir` whose bytes hold `needle`. */
function holding(dir: string, needle: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...holding(p, needle));
    else if (readFileSync(p).includes(needle)) out.push(p);
  }
  return out;
}

const breakerOf = (pc: Computer): string => join(pc.home, ".counterparts-thin", "state", "breaker.json");
const forgive = (pc: Computer): void => {
  if (existsSync(breakerOf(pc))) unlinkSync(breakerOf(pc));
};
const brief = (r: Ran): Record<string, unknown> => ({ ms: Math.round(r.ms), code: r.code, bytes: r.out.length });

const REMOTE = "git@github.com:invented-shop-co/shopfront.git";
const SAME_REPO = "https://github.com/Invented-Shop-Co/shopfront";
const AT_A = "Users/robin/code/shop";
const AT_B = "home/rsmith/work/shop-app";

/** A whole first day in a folder, closed properly: ten facts, the save at the end, a note for the next session. */
async function day(pc: Computer, folder: string, label: string): Promise<{ stored: number; asked: boolean; sessionEnd: boolean }> {
  const l = await lesson(pc, folder, label);
  const end = await l.session.tools.call("session_end", { session: l.session.id, memories: [{ content: "Robin and I agreed to move the shop's checkout to the new Tamarind payment form." }], handoff: "next: finish the Tamarind payment form, step two of five" });
  await l.session.hook("Stop", { stop_hook_active: true });
  await l.session.end();
  await sleep(4_000);
  return { stored: l.stored, asked: l.asked, sessionEnd: !end.error };
}

// ── 6 first, then 1: B's very first session, at another path. A clean account for each way. ─────────────────
const lone = new Rig();
const lc = lone.local("lesson");
const shopL = lone.repo(lc, AT_A, REMOTE);
note("local: the day", await day(lc, shopL, "local"));
note("6/1 local, same computer, same folder", await exam(lc, shopL, "local-next"));
for (const [way, remoteA, remoteB, sendProject] of [
  ["project sent", REMOTE, SAME_REPO, true],
  ["folders only", REMOTE, SAME_REPO, false],
  ["project sent, no git remote", null, null, true],
  ["project sent, B's folder is another project", REMOTE, "git@github.com:invented-other/garden.git", true],
] as [string, string | null, string | null, boolean][]) {
  const r = new Rig();
  try {
    await r.up();
    const [ca, cb] = [r.computer("a", { sendProject }), r.computer("b", { sendProject })];
    note(`6/1 ${way}: A's day`, await day(ca, r.repo(ca, AT_A, remoteA), "a"));
    note(`6/1 ${way}: B's first session`, await exam(cb, r.repo(cb, AT_B, remoteB), "b"));
  } finally {
    await r.down();
    r.proxy.stop();
  }
}

const rig = new Rig();
console.log(`root ${rig.root}`);
try {
  await rig.up();
  const a = rig.computer("a");
  const b = rig.computer("b");
  const shopA = rig.repo(a, AT_A, REMOTE);
  const shopB = rig.repo(b, AT_B, SAME_REPO);
  const learned = await lesson(a, shopA, "a");

  // ── 2. B changes a fact; A, still open, sees it ───────────────────────────────────────────────────────
  const sa = learned.session;
  const sb = new Session(b, shopB, "b2");
  await sb.start();
  const idOf = async (s: Session, q: string, mark: string): Promise<string | null> => {
    const text = (await s.tools.call("recall", { question: q, mode: "facts" })).text;
    const at = text.indexOf(mark);
    const near = at < 0 ? [] : [...text.matchAll(/mem_[a-z0-9]+/g)].sort((x, y) => Math.abs(x.index - at) - Math.abs(y.index - at));
    return near[0]?.[0] ?? null;
  };
  const deployId = await idOf(sb, "When do deploys of the shop go out?", "Kestrel");
  const changed = await sb.tools.call("remember", { text: "Deploys of the shop now go out on Thursdays, no longer Tuesdays; the Kestrel check still comes first. Ref Juniper.", ...(deployId === null ? {} : { updates: deployId }), how: "changed" });
  const aTurn = await sa.prompt("Can we deploy the shop today?");
  const aRecall = await sa.tools.call("recall", { question: "Which day do deploys of the shop go out?", mode: "facts" });
  note("2 B changed it", { id: deployId !== null, answer: changed.text.slice(0, 300) });
  note("2 A's next prompt shows the new one", aTurn.out.includes("Juniper"));
  note("2 A's recall", aRecall.text.slice(0, 1500));
  // 9: and the day after, on A.
  const next = new Session(a, shopA, "a-next");
  const nextWake = await next.start();
  const nextTurn = await next.prompt("Can we deploy the shop today?");
  note("9 A's next session, unasked: new decision, old one as if it stood", [(nextWake.out + nextTurn.out).includes("Juniper"), /Tuesdays only/.test(nextWake.out + nextTurn.out)]);
  note("9 what it read", nextTurn.out.split("\n").filter((l) => /eploys/.test(l)));
  // 10: true of A only.
  await next.tools.call("remember", { text: "ImageMagick is installed on this computer at /opt/tools/magick; use it to resize the shop's pictures." });
  await next.end();
  const far = new Session(b, shopB, "b-far");
  const farWake = await far.start();
  const farTurn = await far.prompt("Resize the shop's pictures with ImageMagick.");
  note("10 what B is told about A's installed tool", (farWake.out + "\n" + farTurn.out).split("\n").filter((l) => l.includes("magick")));
  note("10 what B's recall says", (await far.tools.call("recall", { question: "Is ImageMagick installed?", mode: "facts" })).text.slice(0, 900));
  await far.end();

  // ── both at once ──────────────────────────────────────────────────────────────────────────────────────
  const both = await Promise.all([sa.prompt("How do we handle refunds?"), sb.prompt("How do we handle refunds?"), sa.tools.call("remember", { text: "The shop's newsletter goes out on the first Monday, written by Pim." }), sb.tools.call("remember", { text: "The shop's phone line closes at five, says Aurelio." })]);
  note("both at once", { a: brief(both[0]), b: brief(both[1]), saved: [both[2].data["stored"], both[3].data["stored"]] });

  // ── 7. both change one fact, opposite ways, at the same moment ────────────────────────────────────────
  const stagingId = await idOf(sa, "What is the staging server for the shop called?", "Marmalade");
  const clash = await Promise.all([
    sa.tools.call("remember", { text: "The shop's staging server Marmalade is now wiped weekly, not nightly. Said on computer A (Saffron).", updates: stagingId, how: "changed" }),
    sb.tools.call("remember", { text: "The shop's staging server Marmalade is never wiped any more. Said on computer B (Indigo).", updates: stagingId, how: "changed" }),
  ]);
  note("7 revisions: what each was told", clash.map((c) => c.text.slice(0, 1200)));
  const seen = async (q: string): Promise<unknown> => {
    const [ta, tb] = [await sa.prompt(q), await sb.prompt(q)];
    const r = (await sa.tools.call("recall", { question: q, mode: "facts" })).text;
    return { nextPromptA: ["Saffron", "Indigo"].filter((w) => ta.out.includes(w)), nextPromptB: ["Saffron", "Indigo"].filter((w) => tb.out.includes(w)), recall: r.slice(0, 1600) };
  };
  note("7 revisions: after", await seen("How often is the staging server Marmalade wiped?"));
  for (const [pc, folder, label] of [[a, shopA, "a-after"], [b, shopB, "b-after"]] as const) {
    const s = new Session(pc, folder, label);
    const all = (await s.start()).out + (await s.prompt("How often is the shop's staging server wiped?")).out;
    note(`7 revisions: a new session (${label}) is given`, all.split("\n").filter((l) => l.includes("Marmalade")));
    await s.end();
  }
  const plain = await Promise.all([
    sa.tools.call("remember", { text: "Robin says the shop's free shipping starts at 40 euros. Said on computer A (Cobalt)." }),
    sb.tools.call("remember", { text: "Robin says the shop's free shipping starts at 75 euros. Said on computer B (Vermilion)." }),
  ]);
  note("7 plain saves: what each was told", plain.map((c) => c.text.slice(0, 900)));
  const ship = (await sb.tools.call("recall", { question: "From what amount is the shop's shipping free?", mode: "facts" })).text;
  note("7 plain saves: recall finds", { both: ship.includes("Cobalt") && ship.includes("Vermilion"), text: ship.slice(0, 1200) });

  // ── 5. secrets ────────────────────────────────────────────────────────────────────────────────────────
  const core = randomBytes(18).toString("hex");
  const known = `ghp_${core}`;
  const odd = `plum-${randomBytes(4).toString("hex")}-quay`;
  await sa.prompt(`Use this token for the release: ${known} and tell me when it's done.`);
  await sa.tools.call("remember", { text: `The release token for the shop is ${known}, kept by Robin.` });
  await sa.prompt(`The back door opens if you type ${odd} on the pad.`);
  const tokened = rig.repo(a, "code/tokened", `https://robin:ghp_${core}@github.com/invented-shop-co/shopfront.git`);
  const st = new Session(a, tokened, "a-tokened");
  await st.start();
  await st.end();
  const arrived = (needle: string): unknown => ({
    onTheWire: Buffer.concat(rig.proxy.sent).includes(needle),
    serverLog: readFileSync(rig.logFile).includes(needle),
    serverFiles: holding(rig.dataRoot, needle).map((p) => p.slice(rig.dataRoot.length).replace(/[0-9a-f]{32}/, "<store>")),
    clientFiles: [a, b].flatMap((pc) => holding(join(pc.home, ".counterparts-thin"), needle)).length,
  });
  note("5 known shape (prompt, save, git remote)", arrived(core));
  note("5 shape the stripper doesn't know", arrived(odd));
  note("5 the repo's name on the wire", Buffer.concat(rig.proxy.sent).toString("latin1").toLowerCase().includes("invented-shop-co"));

  // ── 4. failures ───────────────────────────────────────────────────────────────────────────────────────
  const failures: Record<string, unknown> = {};
  const DEADLINE: Record<string, number> = { SessionStart: 3_000, UserPromptSubmit: 1_500, Stop: 1_500, SessionEnd: 1_000 };
  const tryAll = async (label: string, pc: Computer = a): Promise<void> => {
    const row: Record<string, unknown> = {};
    const s = new Session(pc, shopA, "a-fail");
    for (const event of ["SessionStart", "UserPromptSubmit", "Stop", "SessionEnd"]) {
      forgive(pc);
      const r = await s.hook(event, event === "UserPromptSubmit" ? { prompt: "How do we handle refunds?" } : { source: "startup" });
      const sound = r.out === "" || (event === "SessionStart" && (JSON.parse(r.out) as { hookSpecificOutput?: unknown }).hookSpecificOutput !== undefined);
      row[event] = { ...brief(r), pass: r.code === 0 && sound && r.ms <= DEADLINE[event]! + 250 };
    }
    s.tools.close();
    failures[label] = row;
  };
  for (const mode of ["black-hole", "drip", "html", "cut", "swallow"] as Mode[]) {
    rig.proxy.mode = mode;
    await tryAll(mode);
  }
  rig.proxy.mode = "ok";
  const goodKey = readFileSync(join(a.home, ".counterparts-thin", "config.json"), "utf8");
  const confA = join(a.home, ".counterparts-thin", "config.json");
  writeFileSync(confA, goodKey.replace(/cph_[A-Za-z0-9_-]{43}/, `cph_${"x".repeat(43)}`));
  await tryAll("refused key");
  writeFileSync(confA, goodKey.replace(/127\.0\.0\.1:\d+/, "127.0.0.1:9"));
  await tryAll("nothing listening");
  writeFileSync(confA, goodKey);

  // The answer that never arrived: the same memory is offered again on the next prompt.
  forgive(a);
  const fresh = new Session(a, shopA, "a-lost");
  await fresh.start();
  rig.proxy.mode = "swallow";
  const lost = await fresh.prompt("A customer wants a refund of 350 euros, how do we handle refunds?");
  rig.proxy.mode = "ok";
  forgive(a);
  const again = await fresh.prompt("A customer wants a refund of 350 euros, how do we handle refunds?");
  const third = await fresh.prompt("A customer wants a refund of 350 euros, how do we handle refunds?");
  note("4 lost answer: shown then / next prompt / the one after", [lost, again, third].map((r) => r.out.includes("Oleander")));

  // The server dies mid-session, both keep typing, it comes back.
  await rig.down("SIGKILL");
  forgive(a);
  const dead = [];
  for (let i = 0; i < 5; i++) dead.push(brief(await sa.prompt("What about the shop's product images?")));
  const deadSave = await sa.tools.call("remember", { text: "The shop's summer sale starts on the 9th of June, says Bartholomew." });
  await tryAll("server stopped");
  const backAt = performance.now();
  await rig.up();
  const upAt = performance.now();
  let back: number | null = null;
  while (performance.now() - upAt < 45_000) {
    // A new session each time: one that has already been shown a memory isn't shown it again.
    const s = new Session(a, shopA, "a-back");
    s.tools.close();
    if ((await s.prompt("Where do the shop's product images live?")).out.includes("Quillfeather")) {
      back = Math.round(performance.now() - upAt);
      break;
    }
    await sleep(1_000);
  }
  const retry = await sa.tools.call("remember", { text: "The shop's summer sale starts on the 9th of June, says Bartholomew." });
  note("4 server down mid-session", { prompts: dead, saveSaid: deadSave.text, saveWasError: deadSave.error, restartMs: Math.round(upAt - backAt), memoriesBackMs: back, retryStored: retry.data["stored"] ?? retry.text.slice(0, 200) });
  note("4 failures", failures);
  const all = Object.values(failures).flatMap((r) => Object.values(r as Record<string, { pass: boolean }>));
  note("4 all within the deadline", [all.filter((r) => r.pass).length, all.length]);
  await sa.end();
  await sb.end();
} finally {
  await rig.down();
  rig.proxy.stop();
  writeFileSync(process.argv[2] ?? join(rig.root, "results.json"), JSON.stringify(results, null, 2));
}
process.exit(0);
