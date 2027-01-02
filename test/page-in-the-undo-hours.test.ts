/**
 * MY PAGE AND A DELETED MEMORY (2027-01-02, `src/core/store/page-words.ts`). The page quotes it: since before the delete,
 * or written by a night that had read it, or kept after it was held as too long. For the 24 hours it is stored whole and
 * read without those sentences; the erase takes them from the page and from every earlier version; an undo needs nothing.
 * Invented words only.
 */
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { run } from "../src/adapters/cli/index.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { readSelfPage, readStoredPage } from "../src/core/self/page.js";

const WORD = "quaggarine";
const SAID = `Zebulon sold the ${WORD} saddle to pay the vet.`;
const HOUR = 3_600_000;
const LONG = Array.from({ length: 400 }, (_, i) => `Boat ${String(i)} came in.`).join(" ");
const PAGE = `# Who I am\n\nI keep the harbour book. ${SAID} The tide was low.\n\n## Lately\n\n- ${SAID}\n- The mill opens on Sunday.`;
const WITHOUT = "# Who I am\n\nI keep the harbour book. The tide was low.\n\n## Lately\n\n- The mill opens on Sunday.";

const roots: string[] = [];
afterAll(() => {
  for (const d of roots) rmSync(d, { recursive: true, force: true });
});

type Out = Record<string, unknown>;
function open() {
  const dir = mkdtempSync(join(tmpdir(), "counterparts-page-hours-"));
  roots.push(dir);
  let clock = Date.UTC(2026, 11, 1, 12);
  const c = Counterpart.open({ dir, now: () => clock, timeZone: "UTC", identity: { name: "Mike" } });
  c.store.advanceClock("2026-12-01");
  const server = new McpServer({ counterpart: c, session: "chat", scope: dir, registryDir: dir, env: {}, lifecycle: { spawner: () => ({ pid: 1 }) } });
  const call = async (name: string, args: Out): Promise<Out> => (clock += 60_000, (await server.call(name as Parameters<McpServer["call"]>[0], args)).structuredContent);
  const put = (body: string, title?: string): string => c.store.put({ type: "memory", kind: "fact", body, ...(title === undefined ? {} : { title }) });
  /** Deleted in a chat, or that undone; what the answer says. */
  const remove = async (id: string, more: Out = {}): Promise<string> => {
    await call("recall", { ids: [id] });
    const out = (await call("remember", { remove: { id, ...more } }))["remove"] as Out;
    expect(out["ok"]).toBe(true);
    return String(out["note"]);
  };
  /** The page as the store has it. */
  const stored = (): string => readStoredPage(c.store)?.body ?? "";
  /** What my page says, in the tool and in the wake. */
  const shown = async (): Promise<string> => JSON.stringify([await call("self_page", {}), c.refreshWake({ at: "2026-12-01", budget: 9_500 } as never), c.store.getMeta("briefing"), c.selfPageVersions(), readSelfPage(c.store), c.store.asShown().read(c.self.page()?.id ?? "")]);
  const night = (body: string, more: Out = {}) => c.self.revisePage(body, { by: "writer", reason: "the day", session: "night", ...more } as never);
  return { dir, c, call, put, remove, shown, stored, night, body: () => c.self.page()?.body ?? null, later: (ms: number) => void (clock += ms), now: () => clock };
}
type World = ReturnType<typeof open>;

/** Every file of the store that has the word in its bytes. */
function files(dir: string, word = WORD): string[] {
  return readdirSync(dir, { recursive: true }).map(String).filter((f) => statSync(join(dir, f)).isFile() && readFileSync(join(dir, f)).toString("latin1").toLowerCase().includes(word));
}
/** The 24 hours pass and the sweep erases it: then no file has the word. */
async function erased(w: World, ids: string[]): Promise<void> {
  w.later(25 * HOUR);
  expect(sweepHeldRemovals(w.c.store, { now: w.now() })?.erased.map((e) => e.id).sort()).toEqual([...ids].sort());
  expect((await w.shown()).toLowerCase()).not.toContain(WORD);
  w.c.close();
  expect(files(w.dir)).toEqual([]);
}
const standing = (w: World): void => void w.c.revisePage("# Who I am\n\nI keep the harbour book.", { reason: "first", by: "owner" });

test("a page held as too long, its memory deleted, and then kept: read without the sentence, which goes with the erase", async () => {
  const w = open();
  const id = w.put(SAID);
  standing(w);
  const whole = `${PAGE}\n\n${LONG}`;
  expect(w.night(whole).reason).toBe("past-room");
  await w.remove(id);
  w.later(HOUR);
  expect(w.c.self.keepHeldPage({ settledMs: HOUR / 2 })?.written).toBe(true);
  expect([w.stored(), w.body()]).toEqual([whole, `${WITHOUT}\n\n${LONG}`]);
  expect((await w.shown()).toLowerCase()).not.toContain(WORD);
  await erased(w, [id]);
});

test("a page a night writes from a memory it read before the delete; undone, it is there word for word", async () => {
  const w = open();
  const id = w.put(SAID);
  standing(w);
  await w.remove(id);
  const short = `I keep the harbour book for the whole town. ${SAID}`;
  expect(w.night(`${PAGE}\n\n${LONG}`).reason).toBe("past-room");
  expect(w.night(`${PAGE}\n\n${LONG}`, { short, trace: { cites: [], claims: [{ text: "The tide was low.", cites: ["mem_0"] }] } }).written).toBe(true);
  const seen = w.c.self.page();
  expect([seen?.body, seen?.short?.body]).toEqual([`${WITHOUT}\n\n${LONG}`, "I keep the harbour book for the whole town."]);
  // What its claims rest on is still told of the page as it is shown.
  expect(seen?.trace?.claims?.find((x) => x.text === "The tide was low.")?.cites).toEqual(["mem_0"]);
  expect((await w.shown()).toLowerCase()).not.toContain(WORD);
  expect(await w.remove(id, { undo: true })).not.toContain("written anew");
  expect([w.body(), w.c.self.page()?.short?.body]).toEqual([`${PAGE}\n\n${LONG}`, short]);
  await w.remove(id);
  await erased(w, [id]);
});

test("a page that quoted it before the delete: told, hidden, and gone from every version, in a small store too", async () => {
  const w = open();
  const id = w.put(SAID);
  for (const body of [`# Who I am\n\n${SAID} I keep the book.`, PAGE]) w.c.revisePage(body, { reason: "first", by: "owner" });
  expect(await w.remove(id)).toContain("my page (one sentence)");
  expect(w.body()).toBe(WITHOUT);
  expect((await w.shown()).toLowerCase()).not.toContain(WORD);
  expect(w.stored()).toBe(PAGE);
  // Every sentence of it, and the page says so instead of standing empty.
  await erased(w, [id]);
});

test("what the night is shown to write from is the page without it, and what it leaves alone is whole after an undo", async () => {
  const w = open();
  const id = w.put(SAID);
  const page = (more: string): string => `## Core\n\n${SAID} I keep the harbour book. I like the rain.\n\n## Lately\n\n- The mill opens on Sunday.\n- ${SAID}\n- The fair is in May.${more}`;
  w.c.revisePage(page(""), { reason: "first", by: "owner" });
  await w.remove(id);
  const given = JSON.stringify(w.c.self.pageWriterInput({ about: "2026-12-01" }));
  expect(given).toContain("I like the rain.");
  expect(given.toLowerCase()).not.toContain(WORD);
  const shown = w.body() as string;
  expect(w.night(`${shown}\n- The boats are in.`).written).toBe(true);
  expect(w.stored()).toBe(page("\n- The boats are in."));
  // The reflection writes the core alone, anew, and a memory of the words is never made of what it couldn't see.
  const core = shown.split("\n\n## Lately")[0] as string;
  expect(w.night(core.replace("I like the rain.", "I like the snow."), { by: "reflection", session: "r" }).written).toBe(true);
  expect(w.stored()).toBe(page("\n- The boats are in.").replace(`${SAID} I keep the harbour book. I like the rain.`, "I keep the harbour book. I like the snow."));
  expect(w.c.store.list({ type: "memory" }).map((x) => w.c.store.row(x)?.body).filter((b) => b?.includes(WORD))).toEqual([SAID]);
  const said = await w.remove(id, { undo: true });
  expect(w.body()).toContain(`- ${SAID}`);
  expect(said).not.toContain("written anew");
  // Every sentence of it rewritten: the undo says so, and an earlier version has it.
  await w.remove(id);
  expect(w.night("## Lately\n\nA quiet week.").written).toBe(true);
  expect(await w.remove(id, { undo: true })).toContain("My page was written anew meanwhile, without one sentence that said it: an earlier version has it.");
  expect(w.body()).not.toContain(WORD);
  w.c.close();
});

test("two deletes: the one undone comes back, also after the other was erased", async () => {
  const w = open();
  const other = "Philippa buried the marzipan under the quince tree in March.";
  const [id, two] = [w.put(SAID), w.put(other)];
  standing(w);
  await w.remove(id);
  w.later(5 * HOUR);
  await w.remove(two);
  const page = `# Who I am\n\nI keep the harbour book. ${SAID} ${other}`;
  w.night(page);
  expect(w.body()).toBe("# Who I am\n\nI keep the harbour book.");
  w.later(20 * HOUR);
  expect(sweepHeldRemovals(w.c.store, { now: w.now() })?.erased.map((e) => e.id)).toEqual([id]);
  await w.remove(two, { undo: true });
  expect(w.body()).toBe(page.replace(`${SAID} `, ""));
  w.c.close();
  expect(files(w.dir)).toEqual([]);
});

test("a heading with its sentence, two sentences together, a page that says nothing else", async () => {
  for (const [said, page, left] of [
    ["Lately the mill opens on Sunday.", "# Who I am\n\nI keep the book.\n\n## Lately\n\n- The mill opens on Sunday.\n- The fair is in May.", "# Who I am\n\nI keep the book.\n\n## Lately\n\n- The fair is in May."],
    ["under the quince tree Zebulon buried it", "I sat under the quince tree. Zebulon buried it. The tide was low.", "The tide was low."],
    [SAID, `# Who I am\n\n${SAID}`, "(Cut: it told only of a memory since deleted.)"],
  ] as const) {
    const w = open();
    const id = w.put(said);
    standing(w);
    await w.remove(id);
    w.night(page);
    expect(w.body()).toBe(left);
    await erased(w, [id]);
  }
});

test("everyday words, a short title, and a sentence after it that says he", async () => {
  const w = open();
  const common = "We will see how it goes.";
  const ids = ["the roof", "the boat", "the fair", "the mill"].map((x) => w.put(`About ${x}: ${common}`));
  const title = w.put("The ticket was lost again on Tuesday.", "Smith River");
  const sale = w.put(SAID);
  const page = `# Who I am\n\n${common} Mike walks along the Smith River every morning. ${SAID} He was glad of it.`;
  w.c.revisePage(page, { reason: "first", by: "owner" });
  for (const id of [ids[0] as string, title, sale]) await w.remove(id);
  expect(w.body()).toBe(page.replace(`${SAID} `, ""));
  w.c.close();
});

/** Every row a page write can make: memories' words, and the log's. */
const kept = (w: World): string => JSON.stringify([w.c.store.list({ type: "memory" }).map((x) => w.c.store.row(x)?.body), w.c.store.eventLog({ limit: 500 })]).toLowerCase();

test("a hidden sentence the reflection writes its core without is not set down as a memory of its own", async () => {
  const w = open();
  const id = w.put(SAID);
  w.c.revisePage(`## Core\n\n${SAID} I keep the harbour book. I like the rain.\n\n## Lately\n\nA quiet week.`, { reason: "first", by: "owner" });
  await w.remove(id);
  const out = w.night("## Core\n\nI sit by the quay and count gulls.", { by: "reflection", session: "r" });
  expect(out.written).toBe(true);
  // What it saw and wrote without is set down as ever.
  expect(kept(w)).toContain("i like the rain");
  expect(w.c.store.list({ type: "memory" }).map((x) => w.c.store.row(x)?.body).filter((b) => b?.includes(WORD))).toEqual([SAID]);
  await erased(w, [id]);
});

test("a line set down by name, its why or its skill, that says the deleted memory makes no memory of it", async () => {
  const w = open();
  const id = w.put(SAID);
  w.c.revisePage("## Core\n\nI keep the harbour book.\n\n## Lately\n\nThe tide was low on Monday. The fair was loud on Tuesday. The mill was shut on Friday.", { reason: "first", by: "owner" });
  await w.remove(id);
  const setDown = [
    { line: "The tide was low on Monday.", why: `I only kept it as ${SAID}` },
    { line: "The fair was loud on Tuesday.", why: "a practice", skill: `Remember: ${SAID}` },
    { line: SAID, why: "gone by" },
    { line: "The mill was shut on Friday.", why: "it is over" },
  ];
  expect(w.night("## Lately\n\nA quiet week.", { setDown }).written).toBe(true);
  expect(w.c.store.list({ type: "memory" }).map((x) => w.c.store.row(x)?.body).filter((b) => b?.includes(WORD))).toEqual([SAID]);
  expect(kept(w)).toContain("it is over");
  await erased(w, [id]);
});

test("others who said an everyday phrase were put away since: what a night then writes without it is not set down", async () => {
  const w = open();
  const common = "We will see how it goes with the quaggarine mill on Sunday.";
  const ids = ["the roof", "the boat", "the fair", "the mill"].map((x) => w.put(`${common} That was about ${x}.`));
  w.c.revisePage(`## Core\n\nI keep the book.\n\n## Lately\n\n${common} The tide was low.`, { reason: "first", by: "owner" });
  await w.remove(ids[0] as string);
  expect(w.body()).toContain(WORD);
  for (const x of ids.slice(1)) w.c.store.archive(x, "put away");
  w.night("## Lately\n\nA quiet week.");
  expect(w.c.store.list({ type: "memory" }).map((x) => w.c.store.row(x)?.body).filter((b) => b?.includes("Set down") === true && b.includes(WORD))).toEqual([]);
  // The rest of what it wrote without is.
  expect(kept(w)).toContain("the tide was low. set down".replace(" set", "\\n\\nset"));
  w.c.close();
});

/** `counterparts remove <id> --confirm`, in a terminal: erased at once. `now`: what mentions it is cut at once too. */
const inTerminal = async (w: World, id: string, now: boolean): Promise<void> => {
  const out: string[] = [];
  const say = (x: string): void => void out.push(x);
  const code = await run(["remove", "--dir", w.dir, "--confirm", ...(now ? ["--now"] : []), "--", id], { io: { out: say, err: say, prompt: async () => id }, env: { COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" } } as never);
  expect([code, out.join("\n")]).toEqual([0, expect.any(String)]);
};

test("erased in the terminal while a session has the page it read: what it writes then is refused, and without a version it is hidden and cut", async () => {
  for (const [many, now] of [[0, true], [130, true], [0, false], [130, false]] as const) {
    const w = open();
    for (let i = 0; i < many; i += 1) w.put(`Boat number ${String(i)} came in with ${["salt", "rope", "tar"][i % 3] as string}.`);
    const id = w.put(SAID);
    w.c.revisePage(PAGE, { reason: "first", by: "owner" });
    const read = await w.call("self_page", {});
    expect(read["body"]).toBe(PAGE);
    await inTerminal(w, id, now);
    const again = { body: `${PAGE}\n- The boats are in.`, reason: "more" };
    expect(await w.call("self_page", { ...again, ifVersion: read["version"] })).toMatchObject({ reason: "version-moved" });
    expect(files(w.dir)).toEqual([]);
    if (now) {
      w.c.close();
      continue;
    }
    // The second net, until the night has cut it: a write that names no version.
    expect(await w.call("self_page", again)).toMatchObject({ stored: true });
    w.c.rebrief({ budgetBytes: 12_000, at: "2026-12-01" });
    const wake = w.c.wake(12_000, { date: "2026-12-01" }, { scope: w.dir }).text;
    expect([wake.includes("The boats are in."), wake.includes(WORD)]).toEqual([true, false]);
    w.c.cutMentions({ by: "session", night: true });
    expect(w.stored()).toBe(`${WITHOUT}\n- The boats are in.`);
    w.c.close();
  }
});

test("a page held as too long is kept after another memory's erase moved the page's version", async () => {
  const w = open();
  const id = w.put(SAID);
  w.c.revisePage(PAGE, { reason: "first", by: "owner" });
  await w.remove(id);
  const long = `${WITHOUT}\n\n${LONG}`;
  expect(w.night(long).reason).toBe("past-room");
  w.later(25 * HOUR);
  expect(sweepHeldRemovals(w.c.store, { now: w.now() })?.erased).toHaveLength(1);
  expect(w.c.self.keepHeldPage()?.written).toBe(true);
  expect(w.stored()).toBe(long);
  w.c.close();
  expect(files(w.dir)).toEqual([]);
});

test("an erase by another process waits for a page being written, and takes the words from it", async () => {
  const w = open();
  const id = w.put(SAID);
  w.c.revisePage(PAGE, { reason: "first", by: "owner" });
  await w.remove(id);
  w.later(25 * HOUR);
  const other = Counterpart.open({ dir: w.dir, now: w.now, timeZone: "UTC", identity: { name: "Mike" } });
  other.store["ops"].exec("PRAGMA busy_timeout = 1");
  const revise = w.c.store.revise.bind(w.c.store);
  let inBetween: unknown = "not tried";
  w.c.store.revise = (...args) => {
    // Between what the write read and what it stores.
    if (inBetween === "not tried") {
      try {
        inBetween = sweepHeldRemovals(other.store, { now: w.now() })?.erased.length ?? 0;
      } catch {
        inBetween = "waits";
      }
    }
    return revise(...args);
  };
  expect(w.night(`${w.body() as string}\n- The boats are in.`).written).toBe(true);
  expect(inBetween === "waits" || inBetween === 0).toBe(true);
  expect(sweepHeldRemovals(other.store, { now: w.now() + 2 * HOUR })?.erased.map((e) => e.id)).toEqual([id]);
  expect(w.stored()).toBe(`${WITHOUT}\n- The boats are in.`);
  other.close();
  w.c.close();
  expect(files(w.dir)).toEqual([]);
});

test("sent back word for word as it was shown, where two paragraphs are left alike: an undo finds it whole", async () => {
  const w = open();
  const id = w.put(SAID);
  const page = `# Who I am\n\nI keep the book. ${SAID}\n\n## Lately\n\n${SAID} I keep the book.\n\nThe mill.`;
  w.c.revisePage(page, { reason: "first", by: "owner" });
  await w.remove(id);
  expect(w.night(w.body() as string).written).toBe(true);
  expect(w.stored()).toBe(page);
  await w.remove(id, { undo: true });
  expect(w.body()).toBe(page);
  w.c.close();
});

test("a young store: a chapter and a handoff that quote it word for word are named, and stay", async () => {
  const w = open();
  const id = w.put(SAID);
  const chapter = await w.call("chapter", { title: "A day at the yard", text: `We walked out early. ${SAID} Then we had tea.`, summary: `We spoke of the yard. ${SAID}` });
  expect(chapter["stored"] ?? chapter["episode"] ?? chapter["id"]).toBeTruthy();
  expect(w.c.writeHandoff(`Call the smith first. ${SAID}`, { scope: "/proj/yard", session: "s5" }).written).toBe(true);
  const said = await w.remove(id);
  expect(said).toContain("It's also quoted in");
  expect(said).toContain("one handoff");
  expect(said).toContain("one journal chapter");
  expect(said).toContain("That stays as written: delete it too");
  // Its title is in the answer's first words, and its words nowhere after them.
  expect(said.slice(said.indexOf("It's also quoted in")).toLowerCase()).not.toContain(WORD);
  w.c.cutMentions({ by: "session", night: true });
  expect(w.c.store.list({ type: "episode" }).map((x) => w.c.store.row(x)?.body).join("")).toContain(SAID);
  w.c.close();
});

test("the page's history still says who wrote each version, and why, after an erase moved its number", async () => {
  const w = open();
  const id = w.put(SAID);
  w.c.revisePage(PAGE, { reason: "the first", by: "owner" });
  await w.remove(id);
  w.later(25 * HOUR);
  expect(sweepHeldRemovals(w.c.store, { now: w.now() })?.erased).toHaveLength(1);
  w.night(`${WITHOUT}\n- The boats are in.`, { reason: "the second" });
  w.c.revisePage("# Who I am\n\nI keep the book.", { reason: "the third", by: "owner" });
  expect(w.c.selfPageVersions().map((v) => [v.seq, v.reason, v.by])).toEqual([[3, "the second", "writer"], [2, "the first", "owner"]]);
  w.c.close();
});

/** A page of seven lines and a night that sets six of them down; each line has a word of its own. */
const LINES = ["walrusine", "lanternfish", "okapiton", "marzipane", "plumiron", "bluedrawer"].map((x) => `I learned that the ${x} ropes need tar before every winter storm.`);
function settingDown(w: World): readonly string[] {
  w.c.revisePage(`## Core\n\nI stay.\n\n## Lately\n\n${LINES.map((x) => `- ${x}`).join("\n")}`, { reason: "first", by: "owner" });
  const out = w.night("## Core\n\nI stay.\n\n## Lately\n\n- New words.", { setDown: LINES.map((line) => ({ line, why: "done" })) });
  expect(out.setDown?.ids).toHaveLength(6);
  return out.setDown?.ids ?? [];
}
const found = (c: Counterpart): number => ["walrusine", "lanternfish", "okapiton", "marzipane", "plumiron", "bluedrawer"].filter((x) => c.store.search(x, 5).length > 0).length;

test("a page is written while the index is busy: nobody else waits for that, and the index follows", () => {
  const w = open();
  const other = Counterpart.open({ dir: w.dir, now: w.now, timeZone: "UTC", identity: { name: "Mike" } });
  other.store["ops"].exec("PRAGMA busy_timeout = 1");
  // Another process holds the index for long, as an erase does.
  other.store["cache"].exec("BEGIN IMMEDIATE");
  const reindex = w.c.store["reindexThese"].bind(w.c.store);
  const saved: string[] = [];
  let tries = 0;
  w.c.store["reindexThese"] = (ids) => {
    tries += 1;
    // While this one waits for the index, the other saves.
    other.store.setMeta(`test.saved.${String(tries)}`, "yes");
    saved.push(other.store.getMeta(`test.saved.${String(tries)}`) ?? "");
    return reindex(ids);
  };
  const ids = settingDown(w);
  expect([...new Set(saved)]).toEqual(["yes"]);
  // One wait for the two page writes each, not one for every line.
  expect(tries).toBe(2);
  expect(w.c.store.pendingIndexIds()).toEqual(expect.arrayContaining([...ids]));
  other.store["cache"].exec("ROLLBACK");
  w.c.store["reindexThese"] = reindex;
  // The worker, or this process a little later.
  expect(other.store.reindexPending().failed).toBe(0);
  expect([found(other), found(w.c), other.store.pendingIndexIds()]).toEqual([6, 6, []]);
  other.close();
  w.c.close();
});

test("a page's set-downs reach the index when it is made anew just before the commit, and when the process ends just after it", () => {
  for (const ends of [false, true]) {
    const w = open();
    const other = Counterpart.open({ dir: w.dir, now: w.now, timeZone: "UTC", identity: { name: "Mike" } });
    const store = w.c.store;
    const write = store.inOneWrite.bind(store);
    store.inOneWrite = <T>(fn: () => T): T =>
      write(() => {
        const made = fn();
        if (!ends) other.store.rebuildCache();
        return made;
      });
    // Ended between the commit and the index: nothing after the commit happens.
    if (ends) store["reindexThese"] = () => ({ indexed: 0, deindexed: 0, failed: 1, left: 0 });
    const ids = settingDown(w);
    if (ends) expect(other.store.pendingIndexIds()).toEqual(expect.arrayContaining([...ids]));
    else expect([found(other), store.pendingIndexIds()]).toEqual([6, []]);
    w.c.close();
    other.store.reindexPending();
    expect(found(other)).toBe(6);
    other.close();
  }
});
