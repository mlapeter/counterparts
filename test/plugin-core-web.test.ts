/**
 * CORE'S DASHBOARD PAGE, BUNDLED (2026-12-04, for file room: core was at 508 of
 * the directory's 512). The core flavor carries the dashboard's browser
 * modules bundled for the browser (tools/plugin-bundle/bundle-js.ts, `target:
 * "browser"`) and its stylesheets joined into one; nothing else about the page
 * changes. These check the plan, then the real path: the core bundle written
 * to a temp folder, its own dashboard started from its own files on a temp
 * store, and the page fetched the way a browser loads it — every script,
 * every module it imports (on demand too), the sheet and its fonts.
 *
 * Hermetic: a temp folder holds the bundle, the store and the home; the
 * dashboard binds loopback on a free port and is stopped at the end.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";

import { CHUNK_DIR, EXTERNAL, externalSpecifiers, MARK, resolveExternals } from "../tools/plugin-bundle/bundle-js.js";
import { bundlePaths, DASHBOARD_WEB, isBundled, JOINED_SHEET_URL, planBundle, REPO, WEB_CHUNK_DIR, webBundleProblems, writeBundle } from "../tools/plugin-bundle/build.js";

const core = planBundle(REPO, "core");
const corePaths = bundlePaths(core);
const full = planBundle(REPO, "full");
const fullPaths = bundlePaths(full);
const inWeb = (p: string): boolean => p.startsWith(`${DASHBOARD_WEB}/`);
const isPage = (p: string): boolean => inWeb(p) && /\.(js|css)$/.test(p);
const SHARED_WITH_SERVER = `${DASHBOARD_WEB}/shared/dates.js`;
const THREE = `${DASHBOARD_WEB}/shared/vendor/three.module.min.js`;

describe("the plan", () => {
  test("the page's modules are bundled: what is left is the bundle's output, the server's shared module and three.js", () => {
    const web = core.webBundled!;
    expect(web.entries).toContain(`${DASHBOARD_WEB}/app.js`);
    const sources = fullPaths.filter((p) => inWeb(p) && p.endsWith(".js"));
    expect(sources.length).toBeGreaterThan(90);
    // Every module of the page went in, but the vendored library.
    expect(sources.filter((p) => !web.inputs.includes(p))).toEqual([THREE]);
    const outputs = Object.keys(core.generated).filter((p) => inWeb(p) && p.endsWith(".js")).sort();
    expect(outputs).toContain(`${DASHBOARD_WEB}/app.js`);
    expect(outputs.filter((p) => !p.startsWith(`${WEB_CHUNK_DIR}/`) && !web.entries.includes(p))).toEqual([]);
    expect(corePaths.filter((p) => inWeb(p) && p.endsWith(".js")).sort()).toEqual([...outputs, SHARED_WITH_SERVER, THREE].sort());
    expect(core.copied).toContain(SHARED_WITH_SERVER);
    expect(core.copied).toContain(THREE);
    expect(outputs.length).toBeLessThan(15);
  });

  test("one stylesheet, the page linking it; the fonts and licences ride as they are", () => {
    expect(corePaths.filter((p) => inWeb(p) && p.endsWith(".css"))).toEqual([`${DASHBOARD_WEB}${JOINED_SHEET_URL}`]);
    const page = core.generated[`${DASHBOARD_WEB}/app.html`]!;
    expect([...page.matchAll(/rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1])).toEqual([JOINED_SHEET_URL]);
    expect(page).toContain('<script type="module" src="/app.js"></script>');
    expect(corePaths.filter((p) => p.endsWith(".woff2"))).toHaveLength(3);
    expect(corePaths).toContain(`${DASHBOARD_WEB}/shared/vendor/MIT-three.txt`);
  });

  test("no mark or external placeholder is left, and three.js is imported from where it sits", () => {
    const js = Object.entries(core.generated).filter(([p]) => inWeb(p) && p.endsWith(".js"));
    for (const [p, text] of js) {
      expect(`${p}: ${String(text.includes(MARK))}`).toBe(`${p}: false`);
      expect(`${p}: ${String(text.includes(EXTERNAL))}`).toBe(`${p}: false`);
    }
    const importers = js.filter(([, t]) => t.includes("three.module.min.js"));
    expect(importers).toHaveLength(1);
    const [at, text] = importers[0]!;
    const spec = /from ["']([^"']*three\.module\.min\.js)["']/.exec(text)![1]!;
    expect(posix.normalize(posix.join(posix.dirname(at), spec))).toBe(THREE);
  });

  test("core is otherwise the full flavor less the sidebar and its bundled server side; the full flavor keeps the page's separate files", () => {
    const rest = (paths: readonly string[]): string[] => paths.filter((p) => !isPage(p) && p !== `${DASHBOARD_WEB}/app.html` && !isBundled(p) && !p.startsWith(`${CHUNK_DIR}/`));
    expect(rest(corePaths)).toEqual(rest(fullPaths).filter((p) => !p.startsWith("hooks/sidebar/")));
    expect(full.copied).toContain(`${DASHBOARD_WEB}/app.js`);
    expect(full.copied).toContain(`${DASHBOARD_WEB}/shared/api.js`);
    expect(full.webBundled).toBeUndefined();
  });

  test("a shared/chunks folder already in the page's tree is refused, not overwritten (#952)", () => {
    // A temp copy of what the full flavor carries, so the checkout is never
    // touched: first it plans core as the checkout does (the control), then,
    // with the folder the chunks would land in made, it refuses and names it.
    const copy = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-core-chunks-")));
    try {
      const roots = ["package.json", "bun.lock", "hooks/hooks.json", ...readdirSync(join(REPO, ".claude-plugin")).map((f) => `.claude-plugin/${f}`)];
      const commands = readdirSync(join(REPO, "commands")).map((f) => `commands/${f}`);
      for (const f of new Set([...roots, ...commands, ...full.copied, ...Object.values(full.placed)])) {
        mkdirSync(join(copy, f, ".."), { recursive: true });
        cpSync(join(REPO, f), join(copy, f));
      }
      expect(planBundle(copy, "core").webBundled?.entries).toEqual(core.webBundled!.entries);
      mkdirSync(join(copy, WEB_CHUNK_DIR), { recursive: true });
      expect(() => planBundle(copy, "core")).toThrow(`${WEB_CHUNK_DIR} exists, and the page's chunks would take its place`);
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  });
});

describe("the pieces", () => {
  test("an external import goes out as a placeholder and comes back as a path from the file that holds it", () => {
    const ext = new Set(["w/shared/vendor/lib.js"]);
    const src = 'import * as L from "../../shared/vendor/lib.js";\nimport { x } from "../../shared/x.js";\nconst m = import("../../shared/vendor/lib.js");\n';
    const out = externalSpecifiers("w/pages/home/a.js", src, ext);
    expect(out).toBe(`import * as L from "${EXTERNAL}w/shared/vendor/lib.js";\nimport { x } from "../../shared/x.js";\nconst m = import("${EXTERNAL}w/shared/vendor/lib.js");\n`);
    expect(externalSpecifiers("w/pages/home/a.js", src, new Set())).toBe(src);
    expect(resolveExternals("w/shared/chunks/c.js", `from "${EXTERNAL}w/shared/vendor/lib.js"`)).toBe('from "../vendor/lib.js"');
    expect(resolveExternals("w/app.js", `import('${EXTERNAL}w/shared/vendor/lib.js')`)).toBe("import('./shared/vendor/lib.js')");
  });

  test("the page's bundle check names what breaks it", () => {
    const w = DASHBOARD_WEB;
    const b = { inputs: [`${w}/app.js`, `${w}/shared/a.js`], outputs: { [`${w}/app.js`]: "", [`${WEB_CHUNK_DIR}/chunk-1.js`]: "" } };
    const traced = [`${w}/app.js`, `${w}/shared/a.js`, THREE];
    const page = [`${w}/app.js`, `${w}/shared/a.js`, THREE];
    expect(webBundleProblems(traced, page, [THREE], b, [])).toEqual([]);
    expect(webBundleProblems([`${w}/app.js`], page, [THREE], b, [])).toEqual([`the page's bundle holds ${w}/shared/a.js, which the trace did not reach`]);
    expect(webBundleProblems(traced, [...page, `${w}/shared/b.js`], [THREE], b, [])).toEqual([`${w}/shared/b.js is the page's, and the page's bundle left it out`]);
    expect(webBundleProblems(traced, page, [THREE], b, [`${w}/app.js`])).toEqual([`${w}/app.js is both the page's bundled output and a file carried as it is`]);
    expect(webBundleProblems(traced, page, [THREE], { ...b, outputs: { [`${w}/chunks/c.js`]: "" } }, [])).toEqual([
      `${w}/chunks/c.js is the page's bundled output, which the dashboard does not serve`,
    ]);
  });
});

describe("the real path: core's own dashboard, from the written bundle", () => {
  let work = "";
  let child: ChildProcess | null = null;
  let base = "";
  let err = "";

  beforeAll(async () => {
    work = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-core-web-")));
    const out = join(work, "bundle");
    writeBundle(core, out);
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    // The console as the plugin runs it: no module of the bundle is a file to import.
    const console_ = [join(out, "src/adapters/plugin-run.sh"), "cli"];
    const env = {
      HOME: home,
      PATH: process.env["PATH"] ?? "",
      COUNTERPARTS_RUNTIME: process.execPath,
      COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1",
      COUNTERPARTS_UPDATE_CHECK: "off",
    };
    const store = join(work, "store");
    const made = spawnSync("sh", [...console_, "init", "--dir", store], { cwd: work, env, encoding: "utf8", timeout: 30_000 });
    if (made.status !== 0) throw new Error(`init failed: ${made.stdout}${made.stderr}`);
    child = spawn("sh", [...console_, "dashboard", "--dir", store, "--port", "0", "--no-open"], {
      cwd: work,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    child.stderr!.on("data", (c: Buffer) => {
      err += String(c);
    });
    base = await new Promise<string>((ok, fail) => {
      const timer = setTimeout(() => fail(new Error(`the dashboard did not start in 30s\nstdout: ${stdout}\nstderr: ${err}`)), 30_000);
      child!.stdout!.on("data", (c: Buffer) => {
        stdout += String(c);
        const m = /http:\/\/127\.0\.0\.1:(\d+)/.exec(stdout);
        if (m !== null) {
          clearTimeout(timer);
          ok(`http://127.0.0.1:${m[1]}`);
        }
      });
      child!.on("exit", (code) => {
        clearTimeout(timer);
        fail(new Error(`the dashboard exited ${String(code)} before it started\nstdout: ${stdout}\nstderr: ${err}`));
      });
    });
  }, 60_000);

  afterAll(() => {
    child?.kill();
    if (work !== "") rmSync(work, { recursive: true, force: true });
  });

  test("the page, every script and module it imports (on demand too), the sheet and its fonts: each served, none missing", async () => {
    const home = await fetch(`${base}/`);
    expect(home.status).toBe(200);
    const html = await home.text();
    expect(html).toContain('<section class="tab" id="tab-home">');
    expect(html).toContain('<meta name="counterparts-brain" content="on">');
    const seen = new Map<string, number>();
    const queue: string[] = [];
    const at = (from: string, url: string): void => {
      const abs = new URL(url, from).href;
      if (!seen.has(abs)) {
        seen.set(abs, 0);
        queue.push(abs);
      }
    };
    for (const m of html.matchAll(/\s(?:src|href)=["']([^"'#]+)["']/g)) at(`${base}/`, m[1]!);
    const bad: string[] = [];
    const transpiler = new Bun.Transpiler({ loader: "js" });
    while (queue.length > 0) {
      const url = queue.shift()!;
      const r = await fetch(url);
      seen.set(url, r.status);
      const type = r.headers.get("content-type") ?? "";
      if (r.status !== 200) {
        bad.push(`${url} ${r.status}`);
        continue;
      }
      if (url.endsWith(".js")) {
        if (!type.startsWith("text/javascript")) bad.push(`${url} served as ${type}`);
        const text = await r.text();
        // Every import a browser would follow, static or on demand.
        for (const i of transpiler.scanImports(text)) at(url, i.path);
      } else if (url.endsWith(".css")) {
        if (!type.startsWith("text/css")) bad.push(`${url} served as ${type}`);
        for (const m of (await r.text()).matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) if (!m[1]!.startsWith("data:")) at(url, m[1]!);
      } else {
        await r.arrayBuffer();
      }
    }
    expect(bad).toEqual([]);
    const urls = [...seen.keys()].map((u) => new URL(u).pathname);
    expect(urls).toContain("/app.js");
    expect(urls).toContain(JOINED_SHEET_URL);
    expect(urls).toContain("/shared/vendor/three.module.min.js");
    expect(urls.filter((u) => u.endsWith(".woff2")).length).toBeGreaterThanOrEqual(2);
    expect(urls.filter((u) => u.startsWith("/shared/chunks/")).length).toBeGreaterThan(0);
    // The page's source modules are not files in core: a request for one is a 404.
    expect((await fetch(`${base}/shared/api.js`)).status).toBe(404);
    expect(existsSync(join(work, "bundle", DASHBOARD_WEB, "shared/api.js"))).toBe(false);
    // The views the page reads answer from this bundle's server.
    const api = await fetch(`${base}/api/whoami`);
    expect(api.status).toBe(200);
    expect(err).toBe("");
  }, 60_000);

  test("the shared module the server imports is still there, as it is", () => {
    expect(readFileSync(join(work, "bundle", SHARED_WITH_SERVER), "utf8")).toBe(readFileSync(join(REPO, SHARED_WITH_SERVER), "utf8"));
  });
});
