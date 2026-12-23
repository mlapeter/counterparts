#!/usr/bin/env bun
/** Rolled back for real, no model: a store the change has served for seven days, opened by today's code (7a32c4d67) on day 8, then by the change again. bun rollback.ts */
import { cpSync } from "node:fs";
import { join } from "node:path";
import { ROOT, T0 } from "./run.js";
import { openPerson } from "./store.js";
import type { Version } from "./store.js";
const lineOf = (t: string): string => (t.includes("decided yet: may you sort") ? "standing question" : t.includes("ask once, in one plain sentence") ? "daily question" : t.includes("Run it now, before you reply") ? "runs" : "nothing");
const KEPT = [["they glued a teapot handle", "a robin nested in the gutter", "they lent out a drill"], ["the lift was out of order", "they tasted a quince", "they lost at dominoes"], ["they found a brass button", "the ferry ran late", "they oiled the bicycle chain"]];
for (const p of ["i1", "y1", "n1"]) {
  const dir = join(ROOT, "rollback", `${p}-${String(Date.now())}`);
  cpSync(join(ROOT, "people", `${p}-change`, "day-7"), dir, { recursive: true });
  const said: string[] = [];
  for (const [n, v] of [[8, "today"], [9, "today"], [10, "change"]] as [number, Version][]) {
    const e = await openPerson(dir, v, T0 + (n - 1) * 86_400_000 + 8 * 3_600_000 - Date.now());
    const s = (await e.call("wake", { night: true })).out.session;
    for (const what of KEPT[n - 8]!) if ((await e.call("remember", { session: s, text: `This week ${what}.`, about: "owner", saidBy: "owner" })).out.stored !== true) throw new Error("not kept");
    await e.settle(); e.close();
    const d = await openPerson(dir, v, T0 + n * 86_400_000 - Date.now());
    said.push(`day ${String(n)} ${v}: ${lineOf((await d.call("wake")).text)}`);
    await d.settle(); d.close();
  }
  console.log(p, said.join(", "));
}
