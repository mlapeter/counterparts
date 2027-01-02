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
