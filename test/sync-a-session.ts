/**
 * A FEW INVENTED DAYS, through the memory server's own tools: one of everything
 * a session writes. For builder A's sync tests, which ask what it leaves with
 * sync off, on, and in a file from before format 16. Every clock read is later
 * than the last, so an instant taken twice shows.
 */
export interface Served {
  call(tool: string, args: Record<string, unknown>): Promise<{ structuredContent: Record<string, unknown> }>;
  readonly counterpart: {
    readonly store: { livedDay(): number; today(): string; advanceClock(date: string): number; reinforce(id: string, day: number, tier: "referenced", opts: { session: string }): unknown };
    joinProject(input: { folder: string; project: string; by: "owner" }): { ok: boolean };
    markAbout(input: { id: string; mark: string; by: "owner"; why: string }): { ok: boolean };
  };
}

export const START = Date.UTC(2026, 11, 1, 15);
const DAY = 86_400_000;

export class Ticking {
  private at = START;
  /** `step` 0 is a clock that stands still within a day: two runs that read it a different number of times still agree. */
  private readonly step: number;
  constructor(step = 7) {
    this.step = step;
  }
  readonly now = (): number => (this.at += this.step);
  day(n: number): void {
    this.at = Math.max(this.at, START + n * DAY);
  }
}

/** Runs it; each call's answer, for a caller that compares two runs. */
export async function someDays(s: Served, clock: Ticking): Promise<Record<string, unknown>[]> {
  const said: Record<string, unknown>[] = [];
  const call = async (tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const out = (await s.call(tool, args)).structuredContent;
    said.push({ tool, ...out });
    return out;
  };
  const remember = async (text: string, more: Record<string, unknown> = {}): Promise<string> => {
    const out = await call("remember", { text, ...more });
    if (out["stored"] !== true) throw new Error(`not stored: ${JSON.stringify(out)}`);
    return String(out["id"]);
  };
  const { store } = s.counterpart;
  const live = (n: number): void => {
    clock.day(n);
    store.advanceClock(store.today());
  };

  live(0);
  const kiln = await remember("The glaze kiln needs a new flue; the landlord said yes in writing on Tuesday.", {
    title: "The kiln's flue", tags: ["pottery", "landlord"], about: "owner", people: ["Ottoline", "Bram"],
    feelings: [{ whose: "self", core: "happy", emotion: "relieved", strength: 0.9, carried_by: "a yes after three weeks", beneath: 1 }, { whose: "owner", core: "uneasy", emotion: "worried", strength: 0.4, carried_by: "the cost of it" }],
    traits: [{ axis: "warmth", toward: "warm", strength: 0.4, carried_by: "how she was thanked" }],
  });
  const pier = await remember("The boat is moored at the north pier.", { title: "Boat", tags: ["boat"] });
  const berth = await remember("Call the harbour office about the winter berth.", { title: "Harbour office", eventDate: "2026-12-04", remind: "plain" });
  const choir = await remember("Choir practice is every Thursday evening at the chapel.", { title: "Choir", eventDate: "2026-12-03", recurring: "weekly", remind: "quiet" });
  const open = await remember("Whether to fire the big bowls before the move is still undecided.", { title: "The big bowls", unresolved: true });
  await call("session_end", { handoff: "Next: refit the flue collar, then test the draught." });
  await call("chapter", { text: "We spent the morning on the flue, and I liked how patient the work was.", title: "The flue", summary: "A patient morning fitting the kiln's flue." });
  await call("self_page", { action: "write", body: "## Core\n\nI like slow work with good people.", reason: "first page" });

  live(1);
  store.reinforce(kiln, store.livedDay(), "referenced", { session: "another" });
  const south = await remember("The boat is moored at the south pier, and always was.", { title: "Boat", updates: pier, how: "corrected" });
  await remember("Call the harbour office about the winter berth; they asked for a week more.", { title: "Harbour office", updates: berth, how: "changed", eventDate: "2026-12-11", remind: "plain" });
  await remember("The big bowls are fired: all nine came out whole.", { title: "The big bowls", updates: open, how: "changed", unresolved: false });
  await call("chapter", { text: "Later the draught was wrong and we took the collar apart again." });
  await call("session_end", { handoff: "Next: test the draught; the collar is on.", memories: [{ text: "Ottoline lent us her pyrometer until the new year.", title: "Pyrometer", people: ["Ottoline"] }] });
  await call("self_page", { action: "write", body: "## Core\n\nI like slow work with good people, and boats.", reason: "boats too" });

  live(3);
  await call("recall", { question: "where is the boat moored?" });
  await call("recall", { ids: [south, kiln, choir] });
  const spare = await remember("The spare key is under the blue pot by the kiln door.", { title: "Spare key" });
  await call("recall", { ids: [spare] });
  await call("remember", { remove: { id: spare } });
  await call("remember", { remove: { id: spare, undo: true } });
  const gone = await remember("The alarm code was changed last spring, says the landlord's letter.", { title: "Alarm" });
  await call("recall", { ids: [gone] });
  await call("remember", { remove: { id: gone } });
  s.counterpart.joinProject({ folder: "/work/one", project: "The pottery", by: "owner" });
  s.counterpart.markAbout({ id: south, mark: "world", by: "owner", why: "a plain fact" });
  await call("session_end", { handoff: "" });
  return said;
}
