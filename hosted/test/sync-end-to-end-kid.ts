/** An invented computer's background worker, or its nightly run, in a process of its own that dies by SIGKILL at a chosen moment (`Machine#workerKilled`, `#nightKilled`), or its `sync --on` (`#syncOnKilled`). Not a test. */
import { Machine, dreamOf, time } from "./sync-end-to-end-kit.js";
import type { Person } from "./sync-end-to-end-kit.js";

const a = JSON.parse(process.env["KID"] as string);
time.set(a.now);
const die = (): Promise<never> => {
  process.kill(process.pid, "SIGKILL");
  return new Promise(() => undefined);
};
const press = async (url: string): Promise<void> => void process.stdout.write(`OPEN ${url}\n`);
const m = new Machine({ press, world: { root: a.root, r: { origin: a.on }, sent: [], heard: (_args: unknown, out: unknown) => out } } as unknown as Person, a.name);
m.skew = a.skew;
m.offline = a.offline;
let seen = 0;
m.wire = async (path, go) => {
  const mine = (a.on !== undefined || path === a.path) && ++seen === a.nth;
  if (mine && a.when === "before") await die();
  const res = await go();
  if (process.env["KID_TOLD"]) process.stderr.write(`${String(seen)} ${path}\n`);
  if (mine) {
    await res.arrayBuffer();
    await die();
  }
  return res;
};
if (a.on !== undefined) await m.cli(["sync", "--on", "--server", a.on], { mine: async () => (a.at === "asked" ? await die() : "yes") });
else if (a.night === undefined) {
  process.stdout.write("BEGUN\n");
  await m.worker();
} else await m.night(dreamOf(a.night.ids, a.night.text, "what never was", die));
