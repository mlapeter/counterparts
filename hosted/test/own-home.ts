/** A computer of its own for a test that signs in: this user's own place (`adapters/sync/this-computer.ts`) goes by these. */
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const NAMES = ["HOME", "USERPROFILE", "LOCALAPPDATA", "XDG_STATE_HOME", "COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] as const;

/** From here on this is the computer whose user has this home. Answers the way back. */
export function useHome(home: string): () => void {
  const was = NAMES.map((n) => [n, process.env[n]] as const);
  mkdirSync(home, { recursive: true });
  Object.assign(process.env, { HOME: home, USERPROFILE: home, LOCALAPPDATA: join(home, "AppData", "Local"), COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" });
  delete process.env["XDG_STATE_HOME"];
  return () => {
    for (const [n, v] of was)
      if (v === undefined) delete process.env[n];
      else process.env[n] = v;
  };
}
