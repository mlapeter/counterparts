/**
 * MY PAGE WRITTEN WHILE A DELETE CAN STILL BE UNDONE (2027-01-02, `src/core/self/index.ts#revisePage`). A night read a
 * memory, the memory is deleted, and then the night's page is written, or kept after it was held as too long. What says
 * the memory stays off the page, so nothing of it is left after the erase, and an undo puts it there word for word.
 * Invented words only.
 */
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";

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
  const remove = async (id: string, more: Out = {}): Promise<unknown> => {
    await call("recall", { ids: [id] });
    return ((await call("remember", { remove: { id, ...more } }))["remove"] as Out | undefined)?.["ok"];
  };
  /** What my page says, in the tool and in the wake. */
  const shown = async (): Promise<string> => JSON.stringify([await call("self_page", {}), c.refreshWake({ at: "2026-12-01", budget: 9_500 } as never), c.store.getMeta("briefing")]);
  const night = (body: string, more: Out = {}) => c.self.revisePage(body, { by: "writer", reason: "the day", session: "night", ...more } as never);
  return { dir, c, call, put, remove, shown, night, body: () => c.self.page()?.body ?? null, later: (ms: number) => void (clock += ms), now: () => clock };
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

test("a page held as too long, its memory deleted, and then kept: without the sentence, which is gone with the erase", async () => {
  const w = open();
  const id = w.put(SAID);
  standing(w);
  expect(w.night(`${PAGE}\n\n${LONG}`).reason).toBe("past-room");
  expect(await w.remove(id)).toBe(true);
  w.later(HOUR);
  expect(w.c.self.keepHeldPage({ settledMs: HOUR / 2 })?.written).toBe(true);
  expect(w.body()).toBe(`${WITHOUT}\n\n${LONG}`);
  expect((await w.shown()).toLowerCase()).not.toContain(WORD);
  await erased(w, [id]);
});

test("a page a night writes from a memory it read before the delete", async () => {
  const w = open();
  const id = w.put(SAID);
  standing(w);
  expect(await w.remove(id)).toBe(true);
  expect(w.night(PAGE).written).toBe(true);
  expect(w.body()).toBe(WITHOUT);
  await erased(w, [id]);
});

test("undone, the page is whole again word for word, and the short version with it", async () => {
  const w = open();
  const id = w.put(SAID, "A sale in the square");
  standing(w);
  const more = { short: `I keep the harbour book for the whole town. ${SAID}`, trace: { cites: [id], claims: [{ text: "The tide was low.", cites: [id] }] } };
  const whole = `${PAGE}\n\n${LONG}`;
  expect(w.night(whole, more).reason).toBe("past-room");
  expect(await w.remove(id)).toBe(true);
  w.later(HOUR);
  expect(w.c.self.keepHeldPage({ settledMs: HOUR / 2 })?.leftOut).toBe(1);
  expect(w.c.self.page()?.short?.body).toBe("I keep the harbour book for the whole town.");
  // What only rests on it is hidden, as at a delete.
  expect(await w.shown()).not.toContain("The tide was low.");
  const at = w.c.self.page()?.version;
  expect(w.c.self.keepHeldPage({ settledMs: 0 })).toBeNull();
  expect(w.c.self.page()?.version).toBe(at as number);
  expect(await w.remove(id, { undo: true })).toBe(true);
  expect([w.body(), w.c.self.page()?.short?.body]).toEqual([whole, more.short]);
  expect(await w.shown()).toContain("The tide was low.");
  expect(w.c.self.keepHeldPage({ settledMs: 0 })).toBeNull();
  w.c.close();
});

test("of two deletes one is undone: its sentence comes back and the other's stays away", async () => {
  const w = open();
  const other = "Philippa buried the marzipan under the quince tree in March.";
  const [id, two] = [w.put(SAID), w.put(other)];
  standing(w);
  expect([await w.remove(id), await w.remove(two)]).toEqual([true, true]);
  const page = `# Who I am\n\nI keep the harbour book. ${SAID} ${other}`;
  expect(w.night(page).leftOut).toBe(2);
  expect(await w.remove(two, { undo: true })).toBe(true);
  expect(w.body()).toBe(page.replace(`${SAID} `, ""));
  await erased(w, [id]);
});

test("what stood on the page before the delete is the delete's own to find; a night that drops it makes no memory of the words", async () => {
  const w = open();
  const id = w.put(SAID);
  const page = (lately: string): string => `## Core\n\nI keep the harbour book.\n\n## Lately\n\nThe mill opens on Sunday.${lately}`;
  w.c.revisePage(page(` ${SAID}`), { reason: "first", by: "owner" });
  expect(await w.remove(id)).toBe(true);
  const fresh = `I wrote it down: ${SAID}`;
  expect(w.night(page(` ${SAID} The fair is in May. ${fresh}`)).leftOut).toBe(1);
  expect(w.body()).toBe(page(` ${SAID} The fair is in May.`));
  expect(await w.remove(id, { undo: true })).toBe(true);
  expect(w.body()).toBe(page(` ${SAID} The fair is in May. ${fresh}`));
  expect(await w.remove(id)).toBe(true);
  expect(w.night("## Lately\n\nThe mill opens on Sunday.").written).toBe(true);
  expect(w.c.store.list({ type: "memory" }).map((x) => w.c.store.row(x)?.body).filter((b) => b?.includes(WORD))).toEqual([SAID]);
  w.c.close();
});

test("sent again after the delete a long page lands; one that says nothing else isn't written; the owner's own hand is free", async () => {
  const w = open();
  const id = w.put(SAID, "A sale in the square");
  standing(w);
  expect(w.night(`${PAGE}\n\n${LONG}`).reason).toBe("past-room");
  expect(await w.remove(id)).toBe(true);
  expect(w.night(`## A sale in the square\n\n${PAGE}\n\n${LONG}`).leftOut).toBe(2);
  expect(w.body()).toBe(`${WITHOUT}\n\n${LONG}`);
  const only = w.night(`# Who I am\n\n${SAID}`);
  expect([only.written, only.reason]).toEqual([false, "says-a-deleted-memory"]);
  const told = await w.call("self_page", { body: PAGE, reason: "told" });
  expect([told["stored"], told["leftOut"]]).toEqual([true, "1 sentence left out: it says a memory that was deleted. Don't write it again; if the delete is undone, it comes back."]);
  w.c.revisePage(PAGE, { reason: "mine", by: "owner" });
  expect(w.body()).toBe(PAGE);
  w.c.close();
});

test("a phrase three others say, and a page with no delete waiting, lose nothing", async () => {
  const w = open();
  const common = "We will see how it goes.";
  const ids = ["the roof", "the boat", "the fair", "the mill"].map((x) => w.put(`About ${x}: ${common}`));
  standing(w);
  expect(w.night(PAGE).leftOut).toBeUndefined();
  expect(await w.remove(ids[0] as string)).toBe(true);
  expect(w.night(`${PAGE} ${common}`).leftOut).toBeUndefined();
  expect(w.body()).toBe(`${PAGE} ${common}`);
  w.c.close();
});
