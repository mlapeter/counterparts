/** The background worker of an invented computer, in a process of its own that dies at a chosen request (`Machine#workerKilled`). Not a test. */
import { runOnce } from "../../src/adapters/claude-code/bin/runner.js";
import { time } from "./sync-end-to-end-kit.js";

const a = JSON.parse(process.env["KID"] as string);
time.set(a.now);
let seen = 0;
await runOnce({
  config: a.settings,
  embedder: null,
  build: null,
  configPath: a.config,
  scope: a.scope,
  session: "sess_killed",
  sync: {
    fetch: async (url, init) => {
      const at = new URL(url);
      if (at.hostname !== "127.0.0.1") throw new Error("not here");
      const mine = at.pathname === a.path && ++seen === a.nth;
      if (mine && a.when === "before") process.kill(process.pid, "SIGKILL");
      const res = await fetch(url, init);
      if (!mine) return res;
      await res.arrayBuffer();
      process.kill(process.pid, "SIGKILL");
      return await new Promise(() => undefined);
    },
  },
});
