/** An invented computer's background worker, or its nightly run, in a process of its own that dies by SIGKILL at a chosen moment (`Machine#workerKilled`, `#nightKilled`). Not a test. */
import { Machine, dreamOf, time } from "./sync-end-to-end-kit.js";
import type { Person } from "./sync-end-to-end-kit.js";

const a = JSON.parse(process.env["KID"] as string);
time.set(a.now);
const die = (): Promise<never> => {
  process.kill(process.pid, "SIGKILL");
  return new Promise(() => undefined);
};
const m = new Machine({ world: { root: a.root, sent: [], heard: (_args: unknown, out: unknown) => out } } as unknown as Person, a.name);
let seen = 0;
m.wire = async (path, go) => {
  const mine = path === a.path && ++seen === a.nth;
  if (mine && a.when === "before") await die();
  const res = await go();
  if (mine) {
    await res.arrayBuffer();
    await die();
  }
  return res;
};
if (a.night === undefined) await m.worker();
else await m.night(dreamOf(a.night.ids, a.night.text, "what never was", die));
