/**
 * THE STEPS AND THEIR ORDERS (`sync-orders.test.ts`). M is saved on A, and then any of these, each as often as it says.
 *
 *   tB        the same words saved on B (a second id where B hasn't heard of M)
 *   qA qB qO  Q quotes M there, where M can be read
 *   rA rB rO  Q is told again without the word, where Q is
 *   hA hB     something is felt about M there, its words with the word (carriers `update` and `feeling`)
 *   dA dB dO  M is deleted there, by whichever id it has there        uA uB uO  and that is taken back
 *   A B       that computer's turn: a round with the account if sync is on, erases that are due, its worker
 *   -A -B     sync is turned off there      +A +B  and on again, which is a turn too
 *   day       25 hours go by, the server's own timer with them
 *   nA nB     a second memory, N, saved there: Q quotes both, also where N is saved only after Q was told, or is on a delete by then
 *   xA xB xO  N is deleted there      vA vB vO  and that is taken back
 *   eA eB     N is erased there at once, by the command, on a delete already or not
 *   C         a third computer joins, and has a turn                   c  another turn of it
 *
 * LEFT OUT, as the same order or no order:
 *   - what can't be done there and then (asked of the store: `Orders.seen`, `held`, `rewordable`)
 *   - a turn at which that computer can have nothing to hear, to send or to erase
 *   - two steps side by side on two places that don't touch what the other does: only one way round is run
 *   - turns, and sync turned on, at the very end: `Orders.finish` begins with them, A before B
 *   - a day that goes by before anything is deleted
 *   - N, unless it is asked for (`SYNC_ORDERS_TWO=1`, or an order that begins with it)
 *   - orders with no delete (run only to see what can follow)
 */
import type { Name, Orders } from "./sync-orders-kit.js";

export const STEPS = ["tB", "qA", "qB", "qO", "rA", "rB", "rO", "hA", "hB", "dA", "dB", "dO", "uA", "uB", "uO", "nA", "nB", "xA", "xB", "xO", "vA", "vB", "vO", "eA", "eB", "-A", "-B", "+A", "+B", "A", "B", "day", "C", "c"] as const;
export type Step = (typeof STEPS)[number];
const MOST: Partial<Record<string, number>> = { t: 1, q: 1, r: 1, h: 1, d: 2, u: 1, n: 1, x: 1, v: 1, e: 1, "-": 1, "+": 1, day: 2, C: 1, c: 1 };

const kind = (s: Step): string => (s === "day" ? "day" : s === "A" || s === "B" ? "turn" : s[0]!);
const place = (s: Step): string => (s === "day" ? "*" : s === "C" || s === "c" ? "C" : s.length === 1 ? s : s[1]!);
/** Touches only its own computer. */
const local = (s: Step): boolean => s !== "day" && place(s) !== "O" && !["turn", "+", "C", "c"].includes(kind(s));

/** Can this follow, going by the order alone? */
export function mayFollow(order: readonly Step[], s: Step, online: boolean, felt = false, two = false): boolean {
  if (kind(s) === "n" && !two) return false;
  if (["x", "v", "e"].includes(kind(s)) && !order.some((x) => kind(x) === "n")) return false;
  if (kind(s) === "v" && !order.some((x) => kind(x) === "x")) return false;
  if (kind(s) === "h" && !felt) return false;
  if (!online && place(s) === "O") return false;
  const n = order.filter((x) => kind(x) === kind(s) && (kind(s) !== "-" && kind(s) !== "+" ? true : place(x) === place(s))).length;
  // Undone and deleted again, where two memories are asked for: those orders go on from a given beginning.
  if (n >= (two && ["u", "x", "v"].includes(kind(s)) ? 2 : (MOST[kind(s)] ?? 99))) return false;
  if (s === "day" && !deletes(order)) return false;
  const last = order.at(-1);
  // A computer that is off or on.
  const off = (p: string): boolean => order.filter((x) => x === `-${p}`).length > order.filter((x) => x === `+${p}`).length;
  if (kind(s) === "-" && off(place(s))) return false;
  if (kind(s) === "+" && !off(place(s))) return false;
  if (s === "c" && !order.includes("C")) return false;
  if (kind(s) === "r" && !order.some((x) => kind(x) === "q")) return false;
  if (kind(s) === "u" && !order.some((x) => kind(x) === "d")) return false;
  if (kind(s) === "turn" || s === "c") {
    // Since its own last turn: something done there, time gone by, or something that reached the account.
    const mine = place(s);
    const at = order.reduce((n, x, i) => (x === s || (s === "c" && x === "C") || x === `+${mine}` ? i : n), -1);
    const since = order.slice(at + 1);
    const news = (x: Step): boolean => x === "day" || (place(x) === mine && x !== `-${mine}`) || (!off(mine) && !local(x));
    if (!since.some(news)) return at === -1 && !off(mine) && mine === "A";
    // With sync off a turn only erases what is due.
    if (off(mine) && (!since.includes("day") || !order.some((x) => ["d", "x"].includes(kind(x))))) return false;
  }
  if (last !== undefined) {
    // Side by side on two computers, and neither hears of the other: A's first, then B's, then the online memory's.
    const own = (x: Step): boolean => local(x) || (place(x) === "O" && kind(x) !== "turn");
    if (own(last) && own(s) && place(last) > place(s)) return false;
    // A turn and something on another computer that isn't the account.
    if (local(last) && !local(s) && s !== "day" && place(s) !== "O" && place(s) !== place(last) && !local(s) && place(last) > place(s)) return false;
    if (!local(last) && last !== "day" && place(last) !== "O" && local(s) && place(s) !== place(last) && place(last) > place(s)) return false;
    // Two days on end are one, but for the one that ends the 24 hours of nothing.
    if (last === "day" && s === "day") return false;
  }
  return true;
}
/** Is the end of it already the beginning of `finish`? */
export function endsIdle(order: readonly Step[]): boolean {
  const last = order.at(-1);
  // A turn with sync off erases by its own clock, and the one `finish` begins with is a round.
  const off = (p: string): boolean => order.filter((x) => x === `-${p}`).length > order.filter((x) => x === `+${p}`).length;
  return last !== undefined && ((kind(last) === "turn" && !off(place(last))) || kind(last) === "+" || last === "c");
}
export const deletes = (order: readonly Step[]): boolean => order.some((x) => ["d", "x", "e"].includes(kind(x)));

/** Can it be done there and then? */
export function possible(w: Orders, s: Step): boolean {
  const p = place(s) as Name;
  switch (kind(s)) {
    case "t":
      // Once M is there, by any id, the same words again are a repeat.
      return w.stands(w.at(p)) === "gone" && ![...w.m.values()].some((id) => w.at(p).store.isErased(id));
    case "q":
      return w.seen(p) !== null && (w.n.size === 0 || w.seen(p, "N") !== null || w.held(p, "N") !== null);
    case "h":
    case "d":
      return w.seen(p) !== null;
    case "n":
      return w.n.size === 0;
    case "x":
      return w.seen(p, "N") !== null;
    case "v":
      return w.held(p, "N") !== null;
    case "e":
      return w.seen(p, "N") !== null || w.held(p, "N") !== null;
    case "r":
      return w.rewordable(p);
    case "u":
      return w.held(p) !== null;
    default:
      return true;
  }
}
/** Do it. False: a tool said no (one reflection a day, say). */
export async function take(w: Orders, s: Step): Promise<boolean> {
  const p = place(s) as Name;
  if (!possible(w, s)) return false;
  switch (kind(s)) {
    case "t":
      await w.saveM(p);
      return true;
    case "q":
      return await w.quote(p);
    case "r":
      return await w.reword(p);
    case "h":
      await w.feel(p);
      return true;
    case "d":
      await w.remove(p);
      return true;
    case "u":
      await w.undo(p);
      return true;
    case "n":
      await w.saveN(p);
      return true;
    case "x":
      await w.remove(p, "N");
      return true;
    case "v":
      await w.undo(p, "N");
      return true;
    case "e":
      await w.erase(p, "N");
      return true;
    case "-":
      w.off(p);
      return true;
    case "+":
    case "C":
      await w.join(p);
      return true;
    case "turn":
      await w.turn(p);
      return true;
    case "c":
      await w.turn("C");
      return true;
    default:
      await w.pass(25 * 3_600_000);
      return true;
  }
}
