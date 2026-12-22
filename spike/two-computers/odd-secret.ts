/** SPIKE: a secret in a shape the stripper doesn't know. Does any piece of it stay on the server? */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Rig, Session } from "./rig.js";

const files = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? files(join(d, n)) : [join(d, n)]));
const rig = new Rig();
try {
  await rig.up();
  const a = rig.computer("a");
  const s = new Session(a, rig.repo(a, "code/shop", null), "a");
  await s.start();
  const middle = randomBytes(4).toString("hex");
  await s.prompt(`The back door opens if you type plum-${middle}-quay on the pad.`);
  await s.prompt("Thanks, and what else is on for today?");
  const kept = files(rig.dataRoot).filter((f) => readFileSync(f).includes(middle)).map((f) => f.replace(/^.*tenants\/[^/]+/, "<memory>"));
  console.log("files on the server holding its distinctive piece:", JSON.stringify(kept));
  await s.end();
} finally {
  await rig.down();
  rig.proxy.stop();
}
process.exit(0);
