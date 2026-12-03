/**
 * `counterparts status --json` (ST1, 2026-12-02): one object of COUNTS for a
 * site script that shows the counterpart's numbers on a public page.
 *
 * Through the real bin as a child process, on a temp store named with `--dir`
 * and a fake HOME — never the owner's store. Three promises: the fields are
 * there, the numbers are the text census's numbers, and nothing a memory says
 * (its words, its title, its id) or where the store lives reaches the output.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/core/store/index.js";

const BIN = join(import.meta.dir, "..", "src", "adapters", "cli", "bin", "counterparts.ts");

let root: string;
let dir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "cp-status-json-"));
  dir = join(root, "store");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function cli(args: string[]): { code: number; out: string; err: string } {
  const r = Bun.spawnSync([process.execPath, "run", BIN, ...args], {
    env: {
      PATH: "/usr/bin:/bin",
      HOME: join(root, "home"),
      COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1",
      BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: r.exitCode ?? -1, out: r.stdout.toString(), err: r.stderr.toString() };
}

const TITLE = "Zanzibar Quokka Ledger";
const BODY = "The quokka ledger is kept under the blue lamp in Zanzibar.";

/** A store with something in every column the JSON reports. */
function plant(): { secret: string } {
  const s = Store.open({ dir });
  try {
    const secret = s.put({ type: "memory", kind: "person", title: TITLE, body: BODY });
    s.updatePhysics(secret, { protected: true });
    s.put({ type: "memory", kind: "fact", title: "A second fact", body: "Plain words." });
    s.put({ type: "memory", kind: "skill", body: "Read the logs first." });
    s.archive(s.put({ type: "memory", kind: "fact", body: "A fact that faded." }), "decayed");
    s.put({ type: "schema", kind: "entity", title: "An entity", body: "A thing the store believes in." });
    return { secret };
  } finally {
    s.close();
  }
}

/** `<label> <n>` pairs out of one of the text census's breakdown lines. */
function pairs(line: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of line.matchAll(/([a-z]+) (\d+)/g)) out[m[1]!] = Number(m[2]);
  return out;
}

describe("counterparts status --json", () => {
  test("one object, every field, the text census's numbers, and no memory text, title, id or path", () => {
    const { secret } = plant();

    // The text census names the planted memory — so the check below can see a leak.
    const plain = cli(["status", "--dir", dir]);
    expect(plain.code).toBe(0);
    expect(plain.out).toContain(TITLE);
    expect(plain.out).toContain(secret);

    const r = cli(["status", "--json", "--dir", dir]);
    expect(r.code).toBe(0);
    const j = JSON.parse(r.out) as Record<string, unknown>;

    for (const key of ["schema", "today", "firstDay", "day", "live", "archived", "byKind", "byBand", "dreams", "reflections", "asOf"]) {
      expect(j).toHaveProperty(key);
    }
    expect(j["schema"]).toBe(1);
    expect(j["today"]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(j["firstDay"]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(Date.parse(String(j["asOf"])))).toBe(false);
    expect(j["dreams"]).toBe(0);
    expect(j["reflections"]).toBe(0);

    // The same numbers the text prints, read off its lines rather than restated.
    const memories = /Memories: (\d+)/.exec(plain.out)?.[1];
    const archived = /Archived: (\d+)/.exec(plain.out)?.[1];
    const lived = /Lived day (\d+)/.exec(plain.out)?.[1];
    const today = /Today \((\d{4}-\d{2}-\d{2})\)/.exec(plain.out)?.[1];
    const byKind = pairs(/by kind: (.*?)\s{3}/.exec(plain.out)?.[1] ?? "");
    const byBand = pairs(/by band: (.*?)\s{3}/.exec(plain.out)?.[1] ?? "");
    expect(j["live"]).toBe(Number(memories));
    expect(j["archived"]).toBe(Number(archived));
    expect(j["day"]).toBe(Number(lived));
    expect(j["today"]).toBe(today);
    expect(j["byKind"]).toEqual(byKind);
    expect(j["byBand"]).toEqual(byBand);
    // And they are the store as planted, so the comparison above is not 0 = 0.
    expect(j["live"]).toBe(3);
    expect(j["archived"]).toBe(1);
    expect(j["beliefsAndEntities"]).toBe(1);
    expect(byKind).toEqual({ self: 0, person: 1, entity: 1, skill: 1, place: 0, fact: 1 });

    // Nothing a memory says, nor where the store lives.
    for (const said of [r.out, r.err]) {
      expect(said).not.toContain(TITLE);
      expect(said).not.toContain("Zanzibar");
      expect(said).not.toContain("quokka");
      expect(said).not.toContain(secret);
      expect(said).not.toContain(root);
    }
    // Exactly one line of stdout: the object.
    expect(r.out.trim().split("\n")).toHaveLength(1);
  });

  test("a missing store exits 1 with a JSON error object", () => {
    const r = cli(["status", "--json", "--dir", join(root, "nowhere")]);
    expect(r.code).toBe(1);
    const j = JSON.parse(r.out) as Record<string, unknown>;
    expect(j["schema"]).toBe(1);
    expect(j["error"]).toBe("no-store");
    expect(typeof j["message"]).toBe("string");
    expect(r.out).not.toContain(root);
  });

  test("--help lists --json with a sentence", () => {
    const r = cli(["status", "--help"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("--json");
    expect(r.out).not.toContain("(undocumented)");
  });
});
