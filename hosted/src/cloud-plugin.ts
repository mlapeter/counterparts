/**
 * THE CLOUD PLUGIN'S PER-PERSON DOWNLOAD (PLG1, 2026-12-03): `hosted/plugin/counterparts-cloud/` zipped with a
 * new hooks key and this server's address inside, for the person to upload to claude.ai (Customize > Plugins).
 *
 * BEHIND ITS OWN SWITCH, OFF, and not to be turned on without Mike's word (the brief, "not in phase 1"): an
 * uploaded plugin syncs to every device on that claude.ai account, so the key travels with it. Two gates:
 * `AppOptions.hooksPluginDownload` (and the hooks door's own `hooksDoor`), and the image, which copies
 * `hosted/src` but not `hosted/plugin` (`Dockerfile`), so the switch alone can't serve it from production: a
 * deliberate second step.
 *
 * Each download makes a NEW key (labelled "plugin download"), counted against the five; the key is in the zip
 * and nowhere else (the hash in `hooks_keys`). The zip is made in the data root's scratch folder and removed
 * before the answer is sent.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { zipDirectory } from "./zip.js";

/** The plugin's files, beside this package's `src/`. */
export const CLOUD_PLUGIN_DIR = fileURLToPath(new URL("../plugin/counterparts-cloud/", import.meta.url));
export const CLOUD_PLUGIN_NAME = "counterparts-cloud";

/** Is the plugin here to zip (a checkout yes; the production image no)? */
export function cloudPluginPresent(): boolean {
  return existsSync(join(CLOUD_PLUGIN_DIR, ".claude-plugin", "plugin.json"));
}

/** The plugin, zipped with `key` and `url` inside (each a one-line file the hook reads). */
export function cloudPluginZip(opts: { key: string; url: string; scratchRoot: string }): Buffer {
  mkdirSync(opts.scratchRoot, { recursive: true, mode: 0o700 });
  const scratch = mkdtempSync(join(opts.scratchRoot, "plugin-"));
  try {
    const dir = join(scratch, CLOUD_PLUGIN_NAME);
    cpSync(CLOUD_PLUGIN_DIR, dir, { recursive: true });
    writeFileSync(join(dir, "key"), `${opts.key}\n`, { mode: 0o600 });
    writeFileSync(join(dir, "url"), `${opts.url}\n`, { mode: 0o600 });
    const out = join(scratch, `${CLOUD_PLUGIN_NAME}.zip`);
    zipDirectory(dir, out, CLOUD_PLUGIN_NAME);
    return readFileSync(out);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
