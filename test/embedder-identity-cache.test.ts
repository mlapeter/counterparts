/**
 * The embedder's identity check, remembered (L1 step 1) — WHERE it is written
 * (review of #884). Only a composition root whose `config.dataDir` IS the store
 * it opens (the hook's adapter, the worker) keeps the file, beside that store's
 * box 3, and never under observer: config, environment or a folder's setting.
 * Every other caller — `ask --dir`, the MCP servers — hashes as before and
 * writes nothing anywhere.
 *
 * Hermetic: a synthetic table, temp stores, a temp HOME; all removed after.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { EMBEDDER_IDENTITY_FILE, identityCacheFor, openEmbedder } from "../src/adapters/claude-code/embed-client.js";
import { openAdapter } from "../src/adapters/claude-code/index.js";
import { run } from "../src/adapters/cli/commands.js";
import { STATIC_WEIGHTS_ENV } from "../src/core/embed/static.js";
import { Store } from "../src/core/store/index.js";

const HOOK_SCRIPT = resolve(import.meta.dir, "../src/adapters/claude-code/bin/hook.ts");
const VOCAB = ["[PAD]", "[UNK]", "[CLS]", "[SEP]", "[MASK]", "otter", "river", "holt", "survey", "rota", "ward", "shift"];

function writeTable(dir: string): void {
  const width = 4;
  const rows = VOCAB.map((_, i) => [Math.cos(i), Math.sin(i), (i % 3) - 1, 1]);
  const bytes = new Uint8Array(new Float32Array(rows.flat()).buffer);
  let header = JSON.stringify({ embeddings: { dtype: "F32", shape: [VOCAB.length, width], data_offsets: [0, bytes.byteLength] } });
  while ((8 + header.length) % 8 !== 0) header += " ";
  const h = new TextEncoder().encode(header);
  const out = new Uint8Array(8 + h.byteLength + bytes.byteLength);
  new DataView(out.buffer).setBigUint64(0, BigInt(h.byteLength), true);
  out.set(h, 8);
  out.set(bytes, 8 + h.byteLength);
  writeFileSync(join(dir, "model.safetensors"), out);
  writeFileSync(join(dir, "vocab.txt"), `${VOCAB.join("\n")}\n`);
}

let work: string;
let weights: string;
const cacheIn = (store: string): string => join(store, "cache", EMBEDDER_IDENTITY_FILE);
/** A store this build has opened once, so its `cache/` exists — the only place the file may be made. */
function storeAt(name: string): string {
  const d = join(work, name);
  Store.open({ dir: d }).close();
  expect(existsSync(join(d, "cache"))).toBe(true);
  return d;
}

beforeEach(() => {
  work = realpathSync(mkdtempSync(join(tmpdir(), "cp-identity-cache-")));
  weights = join(work, "weights");
  mkdirSync(weights);
  writeTable(weights);
});
afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

describe("identityCacheFor: the one place a path is decided", () => {
  test("beside the configured store; none under an observer config, an observer environment, or no dataDir", () => {
    const d = join(work, "s");
    expect(identityCacheFor({ dataDir: d }, {})).toBe(cacheIn(d));
    expect(identityCacheFor({ dataDir: d, observer: true }, {})).toBeUndefined();
    expect(identityCacheFor({ dataDir: d }, { COUNTERPARTS_OBSERVER: "1" })).toBeUndefined();
    expect(identityCacheFor({ dataDir: d }, { COUNTERPARTS_OBSERVER: "junk" })).toBeUndefined(); // junk stands down
    expect(identityCacheFor({}, {})).toBeUndefined();
  });

  test("openEmbedder alone never writes it, whatever dataDir the configuration names (the MCP servers, ask)", () => {
    const d = storeAt("named");
    const e = openEmbedder({ dataDir: d, embedder: { enabled: true } }, { weightsDir: weights });
    expect(e?.unavailable).toBeUndefined();
    expect(existsSync(cacheIn(d))).toBe(false);
  });
});

describe("the adapter writes it beside the store it opens, and only there", () => {
  test("a writer: once; an observer config: never", () => {
    const d = storeAt("hooked");
    const prior = process.env[STATIC_WEIGHTS_ENV];
    process.env[STATIC_WEIGHTS_ENV] = weights;
    try {
      openAdapter({ dataDir: d, observer: true, embedder: { enabled: true } }).counterpart.close();
      expect(existsSync(cacheIn(d))).toBe(false);
      openAdapter({ dataDir: d, embedder: { enabled: true } }).counterpart.close();
      expect(existsSync(cacheIn(d))).toBe(true);
    } finally {
      if (prior === undefined) delete process.env[STATIC_WEIGHTS_ENV];
      else process.env[STATIC_WEIGHTS_ENV] = prior;
    }
  });
});

describe("ask --dir another store writes nothing into the configuration's store (review of #884)", () => {
  test("the configured dataDir and the --dir copy both stay without the file", async () => {
    const configured = storeAt("configured");
    const copy = storeAt("copy");
    const cfg = join(work, "cfg.json");
    writeFileSync(cfg, JSON.stringify({ dataDir: configured }));
    const out: string[] = [];
    const code = await run(["ask", "otter river", "--dir", copy, "--config", cfg], {
      io: { out: (l) => out.push(l), err: (l) => out.push(l) },
      env: { COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", [STATIC_WEIGHTS_ENV]: weights },
      home: join(work, "home"),
    });
    expect(code).toBe(0);
    expect(existsSync(cacheIn(configured))).toBe(false);
    expect(existsSync(cacheIn(copy))).toBe(false);
  });
});

describe("the real hook: a folder set to observer or off writes no identity file; one set on does", () => {
  const hook = (mode: "on" | "observer" | "off", extraEnv: Record<string, string> = {}): string => {
    const store = storeAt(`store-${mode}-${String(Object.keys(extraEnv).length)}`);
    const home = join(work, `home-${mode}-${String(Object.keys(extraEnv).length)}`);
    const folder = join(work, `folder-${mode}-${String(Object.keys(extraEnv).length)}`);
    const cfgDir = join(home, ".counterparts");
    mkdirSync(cfgDir, { recursive: true });
    mkdirSync(folder, { recursive: true });
    const cfg = join(cfgDir, "claude-code.json");
    writeFileSync(cfg, JSON.stringify({ dataDir: store }));
    writeFileSync(join(cfgDir, "scopes.json"), JSON.stringify({ version: 1, scopes: { [folder]: { mode, since: "2026-12-01T00:00:00.000Z" } } }));
    const payload = JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: `s-${mode}`, cwd: folder, prompt: "otter river" });
    const r = spawnSync(process.execPath, ["run", HOOK_SCRIPT, "--config", cfg], {
      input: payload,
      encoding: "utf8",
      env: { PATH: "/usr/bin:/bin", HOME: home, USERPROFILE: home, [STATIC_WEIGHTS_ENV]: weights, COUNTERPARTS_UPDATE_CHECK: "off", ...extraEnv },
      timeout: 60_000,
    });
    expect(r.status).toBe(0);
    return store;
  };

  test("on: written beside the store (the control)", () => {
    expect(existsSync(cacheIn(hook("on")))).toBe(true);
  });
  test("observer: none", () => {
    expect(existsSync(cacheIn(hook("observer")))).toBe(false);
  });
  test("off: none", () => {
    expect(existsSync(cacheIn(hook("off")))).toBe(false);
  });
  test("on, but COUNTERPARTS_OBSERVER=1 in the environment: none", () => {
    expect(existsSync(cacheIn(hook("on", { COUNTERPARTS_OBSERVER: "1" })))).toBe(false);
  });
});
