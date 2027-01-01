/** Invented computers over one in-memory log, for builder D's sync tests. Hermetic: each in its own folder under `root`. */
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { applyIncoming } from "../src/core/sync/apply.js";
import type { ApplyReport } from "../src/core/sync/apply.js";
import { asWritten } from "../src/core/sync/as-written.js";
import { noteSent } from "../src/core/sync/handlers/order.js";
import type { AccountLog } from "../src/core/sync/log.js";
import type { ActionDraft, AnyAction, MemoryAsWritten } from "../src/core/sync/types.js";
import type { Store } from "../src/core/store/index.js";
import { findable } from "./store-fixture.js";

export interface Computer {
  readonly name: string;
  readonly dir: string;
  readonly server: McpServer;
  readonly store: Store;
  now: number;
  /** One `remember` through the memory server's own tool; its answer. */
  remember(args: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** A write in a door of its own, told by `tell` or read off the write itself. */
  did<T>(write: () => T, tell?: (out: T) => readonly ActionDraft[]): T;
  /** Send everything queued. */
  send(): Promise<void>;
  /** Read the log to its end, `limit` at a time. */
  receive(limit?: number): Promise<ApplyReport[]>;
}

export async function computer(root: string, name: string, log: AccountLog, now: number, opts: { readonly keep?: boolean } = {}): Promise<Computer> {
  const dir = join(root, name);
  const self = { now } as { now: number };
  const server = openServer({ dir, session: `sess_${name}`, scope: `/work/${name}`, storeNow: () => self.now, timeZone: "UTC" });
  const store = server.counterpart.store;
  findable(store);
  const { log: id } = await log.identity();
  // `keep`: a store that was here before, as it is.
  if (opts.keep !== true) {
    store.syncStep((t) => {
      t.turnOn();
      t.follow(id);
    });
  }
  return Object.assign(self, {
    name,
    dir,
    server,
    store,
    remember: async (args: Record<string, unknown>) => {
      self.now += 1_000;
      const r = (await server.call("remember", args)).structuredContent;
      if (r["stored"] !== true) throw new Error(JSON.stringify(r));
      return r;
    },
    did: <T>(write: () => T, tell?: (out: T) => readonly ActionDraft[]): T => {
      self.now += 1_000;
      return (store as { withAction(w: () => T, d?: (o: T) => readonly ActionDraft[]): T }).withAction(write, tell);
    },
    send: async () => {
      const queued = store.syncRead((t) => t.unsent(10_000)) ?? [];
      const r = await log.append((await log.identity()).log, queued.map((q) => JSON.parse(q.action) as AnyAction));
      if (!r.ok) throw new Error(r.reason);
      store.syncStep((t) => {
        r.receipts.forEach((x, i) => {
          if (x.state === "refused") t.markRefused(x.id, x.reason, self.now);
          else {
            noteSent(t, JSON.parse(queued[i]!.action) as AnyAction, x.seq);
            t.markSent(x.id, queued[i]!.rev, x.seq, self.now);
          }
        });
      });
    },
    receive: async (limit = 50) => {
      const out: ApplyReport[] = [];
      for (;;) {
        const page = await log.read((await log.identity()).log, store.syncRead((t) => t.cursor()) ?? 0, limit);
        if (!page.ok) throw new Error(page.reason);
        const r = applyIncoming(store, page);
        if (!r.ok) throw new Error(r.reason);
        out.push(r);
        if (!page.more) return out;
      }
    },
  });
}

/** A memory with what each computer keeps for itself taken out: which one wrote it, and the build. */
export function plain(m: MemoryAsWritten | null): unknown {
  if (m === null) return null;
  const { fromComputer: _f, build: _b, projectAddress: _p, origin: _o, ...meta } = m.meta;
  return {
    ...m,
    project: null,
    meta: Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== null).sort(([a], [b]) => (a < b ? -1 : 1))),
    tags: m.tags.map((t) => `${t.tag}:${t.via}`).sort(),
    feelings: [...m.feelings].sort((a, b) => (a.id < b.id ? -1 : 1)),
    traits: [...m.traits].sort((a, b) => (a.id < b.id ? -1 : 1)),
    subjects: [...m.subjects].sort(),
  };
}

/** Everything a person could read in a store, in recall and out of it: what has to be equal at the end. */
export function picture(c: Computer): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const id of [...c.store.list({ type: "memory" }), ...c.store.list({ type: "schema" }), ...c.store.list({ type: "episode" })].sort()) {
    const row = c.store.row(id);
    // The self page, and me as a subject, are each store's own.
    if (row === undefined || (row.type === "schema" && /"role":"(?:self|self-page|identity)"/.test(row.meta))) continue;
    out[id] = { ...(plain(asWritten(c.store, id)) as object), out: row.archived === 1, by: row.superseded_by };
  }
  return out;
}
